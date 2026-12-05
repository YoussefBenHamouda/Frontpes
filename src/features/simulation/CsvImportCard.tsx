import { useId, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { CircleCheck, CircleX, Download, FileUp, Upload } from 'lucide-react';
import type { CsvIssue, CsvValidationReport, DemoUserId } from '@/types';
import { CSV_MAX_DATA_ROWS } from '@/types';
import { getDataService } from '@/services/dataService';
import { useDataQuery, useMutation } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { selectPushToast, useToastStore } from '@/store/useToastStore';
import { ProvenanceBadge, ToneBadge } from '@/components/ui/Badges';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { InlineAlert } from '@/components/ui/Feedback';

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const PREVIEW_ROWS = 8;

function IssueText({ issue }: { readonly issue: CsvIssue }) {
  const { t } = useT();
  return (
    <>
      {t(`csvIssue.${issue.code}`, {
        column: issue.column ?? '—',
        value: issue.rawValue ?? '—',
        max: CSV_MAX_DATA_ROWS,
      })}
    </>
  );
}

export function CsvImportCard({ actor }: { readonly actor: DemoUserId }) {
  const { t, fmt } = useT();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const pushToast = useToastStore(selectPushToast);
  const [report, setReport] = useState<CsvValidationReport | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const validate = useMutation((service, name: string, size: number, content: string) => service.validateCsv(name, size, content));
  const importCsv = useMutation((service, value: CsvValidationReport) => service.importCsv(actor, value));
  const datasets = useDataQuery('imported-datasets', (s) => s.listImportedDatasets());
  const users = useDataQuery('demo-users', (s) => s.listDemoUsers());

  const downloadTemplate = async () => {
    const csv = await getDataService().getCsvTemplate();
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'steg-meter-readings-template.csv';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleFile = async (file: File | undefined) => {
    setReport(null);
    setLocalError(null);
    if (file === undefined) return;
    if (!/\.csv$/i.test(file.name)) {
      setLocalError(t('csv.notCsv'));
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setLocalError(t('csv.tooLarge', { size: fmt.number(MAX_FILE_BYTES / 1024 / 1024, 0) }));
      return;
    }
    const content = await file.text();
    const result = await validate.run(file.name, file.size, content);
    if (result !== undefined) setReport(result);
  };

  const onDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragging(false);
    void handleFile(event.dataTransfer.files[0]);
  };

  const confirmImport = async () => {
    if (report === null) return;
    const dataset = await importCsv.run(report);
    if (dataset !== undefined) {
      pushToast(t('csv.imported', { count: dataset.rows.length, id: dataset.id }));
      setReport(null);
      if (inputRef.current !== null) inputRef.current.value = '';
    }
  };

  const nameOf = (id: string): string => users.data?.find((u) => u.id === id)?.fullName ?? id;

  return (
    <Card
      title={t('csv.title')}
      icon={FileUp}
      description={t('csv.description')}
      actions={
        <Button size="sm" icon={Download} onClick={() => void downloadTemplate()}>
          {t('csv.downloadTemplate')}
        </Button>
      }
    >
      <div className="space-y-5">
        <label
          htmlFor={inputId}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors',
            dragging ? 'border-primary bg-primary-soft' : 'border-line-strong hover:border-primary hover:bg-surface-muted',
          )}
        >
          <Upload aria-hidden="true" className="size-6 text-ink-muted" />
          <span className="font-semibold text-ink">{t('csv.dropTitle')}</span>
          <span className="text-sm text-ink-muted">{t('csv.dropHint', { rows: fmt.number(CSV_MAX_DATA_ROWS, 0) })}</span>
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(event: ChangeEvent<HTMLInputElement>) => void handleFile(event.target.files?.[0])}
          />
        </label>

        {localError !== null && <InlineAlert tone="confirmed_fault">{localError}</InlineAlert>}
        {validate.pending && <p className="text-sm text-ink-muted">{t('csv.validating')}</p>}
        {validate.error !== null && <InlineAlert tone="confirmed_fault">{t('csv.validationFailed')}</InlineAlert>}

        {report !== null && (
          <section aria-label={t('csv.previewAria')} className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-ink">{report.fileName}</span>
              <ToneBadge tone="neutral">{t('csv.totalRows', { count: report.totalDataRows })}</ToneBadge>
              <ToneBadge tone="normal" icon={CircleCheck}>
                {t('csv.acceptedCount', { count: report.accepted.length })}
              </ToneBadge>
              <ToneBadge tone="confirmed_fault" icon={CircleX}>
                {t('csv.rejectedCount', { count: report.rejected.length })}
              </ToneBadge>
            </div>

            {report.fileIssues.length > 0 && (
              <InlineAlert tone={report.isImportable ? 'ai_anomaly' : 'confirmed_fault'}>
                <p className="font-semibold">{report.isImportable ? t('csv.fileWarnings') : t('csv.fileBlocked')}</p>
                <ul className="mt-1 list-disc pl-5">
                  {report.fileIssues.map((issue, index) => (
                    <li key={`${issue.code}-${index.toString()}`}>
                      <IssueText issue={issue} />
                    </li>
                  ))}
                </ul>
              </InlineAlert>
            )}

            {report.accepted.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-ink">
                  {t('csv.acceptedPreview', { shown: Math.min(PREVIEW_ROWS, report.accepted.length), total: report.accepted.length })}
                </h3>
                <div className="overflow-x-auto rounded-lg border border-line">
                  <table className="w-full min-w-[40rem] text-left text-sm">
                    <thead className="bg-surface-muted text-xs text-ink-muted">
                      <tr>
                        <th scope="col" className="px-3 py-2 font-semibold">{t('csv.col.line')}</th>
                        <th scope="col" className="px-3 py-2 font-semibold">{t('csv.col.meter')}</th>
                        <th scope="col" className="px-3 py-2 font-semibold">{t('csv.col.house')}</th>
                        <th scope="col" className="px-3 py-2 font-semibold">{t('csv.col.timestamp')}</th>
                        <th scope="col" className="px-3 py-2 text-right font-semibold">{t('csv.col.power')}</th>
                        <th scope="col" className="px-3 py-2 text-right font-semibold">{t('csv.col.energy')}</th>
                        <th scope="col" className="px-3 py-2 text-right font-semibold">{t('csv.col.voltage')}</th>
                        <th scope="col" className="px-3 py-2 text-right font-semibold">{t('csv.col.export')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {report.accepted.slice(0, PREVIEW_ROWS).map((row) => (
                        <tr key={row.line}>
                          <td className="px-3 py-2 tabular-nums text-ink-muted">{row.line}</td>
                          <td className="px-3 py-2 font-mono text-xs text-ink">{row.meterId}</td>
                          <td className="px-3 py-2 text-ink">{row.houseId}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-ink">{fmt.dateTime(row.timestamp)}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-ink">{fmt.number(row.activePowerKw, 2)}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-ink">{fmt.number(row.energyKwh, 2)}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-ink">{fmt.number(row.voltageV, 1)}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-ink">{row.exportKw === null ? '—' : fmt.number(row.exportKw, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {report.rejected.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-ink">{t('csv.rejectedTitle', { count: report.rejected.length })}</h3>
                <ul className="max-h-72 space-y-2 overflow-y-auto">
                  {report.rejected.map((row) => (
                    <li key={row.line} data-tone="confirmed_fault" className="tone-border rounded-lg border bg-surface p-3">
                      <p className="text-xs font-semibold text-ink">{t('csv.lineNumber', { line: row.line })}</p>
                      <p className="mt-1 truncate font-mono text-xs text-ink-muted" title={row.rawLine}>
                        {row.rawLine}
                      </p>
                      <ul className="mt-1.5 space-y-0.5 text-sm text-danger-ink">
                        {row.issues.map((issue, index) => (
                          <li key={`${issue.code}-${index.toString()}`}>
                            <IssueText issue={issue} />
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-ink-muted">{t('csv.importNote')}</p>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setReport(null)}>
                  {t('common.cancel')}
                </Button>
                <Button variant="primary" icon={Upload} disabled={!report.isImportable} loading={importCsv.pending} onClick={() => void confirmImport()}>
                  {t('csv.importButton', { count: report.accepted.length })}
                </Button>
              </div>
            </div>
            {importCsv.error !== null && <InlineAlert tone="confirmed_fault">{t('csv.importFailed')}</InlineAlert>}
          </section>
        )}

        <div>
          <h3 className="mb-2 text-sm font-semibold text-ink">{t('csv.datasetsTitle')}</h3>
          {(datasets.data ?? []).length === 0 ? (
            <p className="text-sm text-ink-muted">{t('csv.noDatasets')}</p>
          ) : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {(datasets.data ?? []).map((dataset) => (
                <li key={dataset.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">
                      {dataset.id} · {dataset.fileName}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {t('csv.datasetMeta', {
                        accepted: dataset.rows.length,
                        rejected: dataset.rejectedCount,
                        who: nameOf(dataset.importedBy),
                        time: fmt.dateTime(dataset.importedAt),
                      })}
                    </p>
                  </div>
                  <ProvenanceBadge provenance={dataset.provenance} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}
