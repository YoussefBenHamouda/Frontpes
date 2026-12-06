import { ArrowRight, FlaskConical, Gauge, Sun } from 'lucide-react';
import type { GridSnapshot, HouseNode, NodeId } from '@/types';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { NodeStateBadge, ProvenanceBadge } from '@/components/ui/Badges';
import { Button } from '@/components/ui/Button';
import { InlineAlert } from '@/components/ui/Feedback';
import { Drawer } from '@/components/ui/Overlays';

interface HouseDrawerProps {
  readonly snapshot: GridSnapshot;
  readonly houseId: NodeId | null;
  readonly onClose: () => void;
  readonly onOpenIncident: (incidentId: string) => void;
}

function Row({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <dt className="text-sm text-ink-muted">{label}</dt>
      <dd className="text-sm font-semibold numeric text-ink">{value}</dd>
    </div>
  );
}

export function HouseDrawer({ snapshot, houseId, onClose, onOpenIncident }: HouseDrawerProps) {
  const { t, fmt, place } = useT();
  const node = houseId === null ? undefined : snapshot.nodes[houseId];
  const house: HouseNode | undefined = node?.level === 'house' ? node : undefined;
  const datasets = useDataQuery('imported-datasets', (s) => s.listImportedDatasets(), { enabled: house !== undefined });

  const neighborhood = house?.parentId === null || house === undefined ? undefined : snapshot.nodes[house.parentId];
  const region = neighborhood?.parentId === null || neighborhood === undefined ? undefined : snapshot.nodes[neighborhood.parentId];
  const latestImported =
    house === undefined
      ? undefined
      : (datasets.data ?? [])
          .flatMap((dataset) => dataset.rows)
          .filter((row) => row.houseId === house.id)
          .sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
  const tel = house?.telemetry;
  const value = (v: number | null | undefined, key: 'unit.kwValue' | 'unit.voltValue' | 'unit.kwhValue', digits: number): string =>
    v === null || v === undefined ? t('common.noData') : t(key, { value: fmt.number(v, digits) });

  return (
    <Drawer
      open={house !== undefined}
      onClose={onClose}
      title={house === undefined ? '' : place(house.name)}
      subtitle={[neighborhood?.name, region?.name].filter((part): part is string => part !== undefined).join(', ')}
      footer={
        house?.activeIncidentId !== null && house?.activeIncidentId !== undefined ? (
          <Button variant="primary" icon={ArrowRight} className="w-full" onClick={() => onOpenIncident(house.activeIncidentId ?? '')}>
            {t('grid.openIncident', { id: house.activeIncidentId })}
          </Button>
        ) : undefined
      }
    >
      {house !== undefined && tel !== undefined && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <NodeStateBadge state={house.state} />
            {house.isProsumer && (
              <span data-tone="prosumer_exporting" className="tone-badge">
                <Sun aria-hidden="true" className="size-3.5" />
                {t('grid.prosumerKwp', { value: house.installedPvKwp ?? 0 })}
              </span>
            )}
          </div>

          <section>
            <div className="mb-1 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                <Gauge aria-hidden="true" className="size-4 text-ink-muted" />
                {t('grid.meterTelemetry')}
              </h3>
              <ProvenanceBadge provenance={tel.provenance} />
            </div>
            {tel.activePowerKw === null ? (
              <InlineAlert tone="ai_anomaly" className="my-2">
                {t('grid.meterSilent', {
                  time: tel.lastReadingAt === null ? t('common.noData') : fmt.relative(tel.lastReadingAt, Date.now()),
                })}
              </InlineAlert>
            ) : null}
            <dl className="divide-y divide-line-subtle">
              <Row label={t('grid.meterId')} value={tel.meterId} />
              <Row label={t('grid.activePower')} value={value(tel.activePowerKw, 'unit.kwValue', 2)} />
              <Row label={t('grid.voltage')} value={value(tel.voltageV, 'unit.voltValue', 1)} />
              <Row label={t('grid.todayEnergy')} value={value(tel.todayEnergyKwh, 'unit.kwhValue', 1)} />
              {house.isProsumer && <Row label={t('grid.exportNow')} value={value(tel.exportPowerKw, 'unit.kwValue', 2)} />}
              {house.isProsumer && <Row label={t('grid.exported24h')} value={value(tel.exportedLast24hKwh, 'unit.kwhValue', 1)} />}
              <Row
                label={t('grid.lastReading')}
                value={tel.lastReadingAt === null ? t('common.noData') : fmt.dateTime(tel.lastReadingAt)}
              />
            </dl>
          </section>

          {latestImported !== undefined && (
            <section className="rounded-xl border border-dashed border-line-strong p-3">
              <div className="mb-1 flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                  <FlaskConical aria-hidden="true" className="size-4 text-ink-muted" />
                  {t('grid.importedReading')}
                </h3>
                <ProvenanceBadge provenance="simulated" />
              </div>
              <dl className="divide-y divide-line-subtle">
                <Row label={t('grid.timestamp')} value={fmt.dateTime(latestImported.timestamp)} />
                <Row label={t('grid.activePower')} value={value(latestImported.activePowerKw, 'unit.kwValue', 2)} />
                <Row label={t('grid.voltage')} value={value(latestImported.voltageV, 'unit.voltValue', 1)} />
              </dl>
            </section>
          )}

          <p className="text-xs text-ink-subtle">{t('grid.drawerHonesty')}</p>
        </div>
      )}
    </Drawer>
  );
}
