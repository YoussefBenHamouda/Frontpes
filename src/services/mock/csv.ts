/**
 * CSV template, parser and validator for whole-house meter readings.
 * Every data row ends up either accepted or rejected with explicit issues;
 * nothing is silently discarded.
 */
import type { CsvColumn, CsvIssue, CsvValidationReport, MeterReadingRow, RejectedCsvRow } from '@/types';
import { CSV_COLUMNS, CSV_MAX_DATA_ROWS, CSV_REQUIRED_COLUMNS } from '@/types';
import { HOUSE_BY_METER, HOUSES } from './topology';

interface ColumnRule {
  readonly min: number;
  readonly max: number;
}

const NUMERIC_RULES: Readonly<Record<Exclude<CsvColumn, 'meter_id' | 'timestamp'>, ColumnRule>> = {
  active_power_kw: { min: 0, max: 60 },
  energy_kwh: { min: 0, max: 100 },
  voltage_v: { min: 0, max: 300 },
  export_kw: { min: 0, max: 30 },
};

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})?$/;
const FUTURE_TOLERANCE_MS = 5 * 60_000;

export function buildCsvTemplate(nowMs: number): string {
  const base = Math.floor(nowMs / 3_600_000) * 3_600_000 - 3 * 3_600_000;
  const sample = HOUSES.slice(0, 3);
  const rows = sample.flatMap((house, houseIndex) =>
    [0, 1].map((step) => {
      const ts = new Date(base + step * 3_600_000).toISOString();
      const power = (0.9 + houseIndex * 0.35 + step * 0.2).toFixed(2);
      const energy = (0.85 + houseIndex * 0.3 + step * 0.15).toFixed(2);
      const voltage = (229.5 + houseIndex + step * 0.6).toFixed(1);
      const exportKw = house.isProsumer ? '0.40' : '';
      return [house.meterId, ts, power, energy, voltage, exportKw].join(',');
    }),
  );
  return `${CSV_COLUMNS.join(',')}\n${rows.join('\n')}\n`;
}

/** Splits one CSV line, honouring double-quoted fields. */
function splitLine(line: string, delimiter: string): string[] {
  const fields: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === delimiter && !quoted) {
      fields.push(current);
      current = '';
    } else {
      current += char ?? '';
    }
  }
  fields.push(current);
  return fields.map((field) => field.trim());
}

function detectDelimiter(headerLine: string): string {
  const commas = (headerLine.match(/,/g) ?? []).length;
  const semicolons = (headerLine.match(/;/g) ?? []).length;
  return semicolons > commas ? ';' : ',';
}

function isCsvColumn(value: string): value is CsvColumn {
  return (CSV_COLUMNS as readonly string[]).includes(value);
}

export function validateCsvContent(
  fileName: string,
  fileSizeBytes: number,
  content: string,
  nowMs: number,
): CsvValidationReport {
  const validatedAt = new Date(nowMs).toISOString();
  const lines = content.replace(/^﻿/, '').split(/\r\n|\n|\r/);
  while (lines.length > 0 && (lines[lines.length - 1] ?? '').trim() === '') lines.pop();

  const fileIssues: CsvIssue[] = [];
  const headerLine = lines[0];
  if (headerLine === undefined || headerLine.trim() === '') {
    fileIssues.push({ line: null, column: null, code: 'empty_file', rawValue: null });
    return {
      fileName,
      fileSizeBytes,
      detectedColumns: [],
      fileIssues,
      isImportable: false,
      totalDataRows: 0,
      accepted: [],
      rejected: [],
      validatedAt,
    };
  }

  const delimiter = detectDelimiter(headerLine);
  const header = splitLine(headerLine, delimiter).map((name) => name.toLowerCase());
  const columnIndex = new Map<CsvColumn, number>();
  const seen = new Set<string>();
  header.forEach((name, index) => {
    if (seen.has(name)) {
      fileIssues.push({ line: 1, column: name, code: 'duplicate_column', rawValue: name });
      return;
    }
    seen.add(name);
    if (isCsvColumn(name)) {
      columnIndex.set(name, index);
    } else {
      fileIssues.push({ line: 1, column: name, code: 'unknown_column', rawValue: name });
    }
  });
  for (const required of CSV_REQUIRED_COLUMNS) {
    if (!columnIndex.has(required)) {
      fileIssues.push({ line: 1, column: required, code: 'missing_required_column', rawValue: null });
    }
  }

  const dataLines = lines.slice(1);
  const nonEmptyCount = dataLines.filter((line) => line.trim() !== '').length;
  if (nonEmptyCount === 0) {
    fileIssues.push({ line: null, column: null, code: 'empty_file', rawValue: null });
  }
  if (nonEmptyCount > CSV_MAX_DATA_ROWS) {
    fileIssues.push({ line: null, column: null, code: 'too_many_rows', rawValue: nonEmptyCount.toString() });
  }

  const blocking = fileIssues.some(
    (issue) =>
      issue.code === 'missing_required_column' ||
      issue.code === 'duplicate_column' ||
      issue.code === 'empty_file' ||
      issue.code === 'too_many_rows',
  );
  if (blocking) {
    return {
      fileName,
      fileSizeBytes,
      detectedColumns: header,
      fileIssues,
      isImportable: false,
      totalDataRows: nonEmptyCount,
      accepted: [],
      rejected: [],
      validatedAt,
    };
  }

  const accepted: MeterReadingRow[] = [];
  const rejected: RejectedCsvRow[] = [];
  const seenKeys = new Set<string>();

  dataLines.forEach((rawLine, offset) => {
    const lineNumber = offset + 2;
    if (rawLine.trim() === '') return;
    const fields = splitLine(rawLine, delimiter);
    const issues: CsvIssue[] = [];

    if (fields.length !== header.length) {
      rejected.push({
        line: lineNumber,
        rawLine,
        issues: [{ line: lineNumber, column: null, code: 'wrong_field_count', rawValue: fields.length.toString() }],
      });
      return;
    }

    const read = (column: CsvColumn): string => {
      const index = columnIndex.get(column);
      return index === undefined ? '' : (fields[index] ?? '');
    };

    const meterId = read('meter_id');
    const house = HOUSE_BY_METER.get(meterId);
    if (meterId === '') {
      issues.push({ line: lineNumber, column: 'meter_id', code: 'empty_value', rawValue: null });
    } else if (house === undefined) {
      issues.push({ line: lineNumber, column: 'meter_id', code: 'unknown_meter', rawValue: meterId });
    }

    const rawTimestamp = read('timestamp');
    let timestampMs = Number.NaN;
    if (rawTimestamp === '') {
      issues.push({ line: lineNumber, column: 'timestamp', code: 'empty_value', rawValue: null });
    } else {
      timestampMs = ISO_TIMESTAMP.test(rawTimestamp) ? Date.parse(rawTimestamp.replace(' ', 'T')) : Number.NaN;
      if (Number.isNaN(timestampMs)) {
        issues.push({ line: lineNumber, column: 'timestamp', code: 'invalid_timestamp', rawValue: rawTimestamp });
      } else if (timestampMs > nowMs + FUTURE_TOLERANCE_MS) {
        issues.push({ line: lineNumber, column: 'timestamp', code: 'future_timestamp', rawValue: rawTimestamp });
      }
    }

    const numbers: Partial<Record<keyof typeof NUMERIC_RULES, number | null>> = {};
    (Object.keys(NUMERIC_RULES) as (keyof typeof NUMERIC_RULES)[]).forEach((column) => {
      const raw = read(column);
      const optional = column === 'export_kw';
      if (raw === '') {
        if (optional) {
          numbers[column] = null;
        } else {
          issues.push({ line: lineNumber, column, code: 'empty_value', rawValue: null });
        }
        return;
      }
      if (!/^-?\d+(\.\d+)?$/.test(raw)) {
        issues.push({ line: lineNumber, column, code: 'invalid_number', rawValue: raw });
        return;
      }
      const value = Number(raw);
      const rule = NUMERIC_RULES[column];
      if (value < 0) {
        issues.push({ line: lineNumber, column, code: 'negative_value', rawValue: raw });
      } else if (value < rule.min || value > rule.max) {
        issues.push({ line: lineNumber, column, code: 'out_of_range', rawValue: raw });
      } else {
        numbers[column] = value;
      }
    });

    if (house !== undefined && !Number.isNaN(timestampMs)) {
      const key = `${house.meterId}|${timestampMs.toString()}`;
      if (seenKeys.has(key)) {
        issues.push({ line: lineNumber, column: null, code: 'duplicate_row', rawValue: null });
      } else {
        seenKeys.add(key);
      }
    }

    const activePowerKw = numbers.active_power_kw;
    const energyKwh = numbers.energy_kwh;
    const voltageV = numbers.voltage_v;
    if (
      issues.length > 0 ||
      house === undefined ||
      activePowerKw === undefined ||
      activePowerKw === null ||
      energyKwh === undefined ||
      energyKwh === null ||
      voltageV === undefined ||
      voltageV === null
    ) {
      rejected.push({ line: lineNumber, rawLine, issues });
      return;
    }

    accepted.push({
      line: lineNumber,
      meterId,
      houseId: house.id,
      timestamp: new Date(timestampMs).toISOString(),
      activePowerKw,
      energyKwh,
      voltageV,
      exportKw: numbers.export_kw ?? null,
    });
  });

  return {
    fileName,
    fileSizeBytes,
    detectedColumns: header,
    fileIssues,
    isImportable: accepted.length > 0,
    totalDataRows: accepted.length + rejected.length,
    accepted,
    rejected,
    validatedAt,
  };
}
