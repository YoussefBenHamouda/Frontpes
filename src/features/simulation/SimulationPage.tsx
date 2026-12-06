import { FlaskConical } from 'lucide-react';
import type { PageProps } from '@/App';
import { useT } from '@/i18n/useT';
import { PageHeader } from '@/components/ui/Card';
import { InlineAlert } from '@/components/ui/Feedback';
import { CsvImportCard } from './CsvImportCard';
import { ScenarioCard } from './ScenarioCard';

/** Shared by the Shift Supervisor and the System Administrator. */
export function SimulationPage({ user, navigate }: PageProps) {
  const { t } = useT();
  return (
    <div className="space-y-8">
      <PageHeader title={t('simulation.title')} description={t('simulation.description')} />
      <InlineAlert tone="simulated" icon={FlaskConical}>
        {t('simulation.notice')}
      </InlineAlert>
      <div className="grid grid-cols-1 gap-x-10 gap-y-10 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <CsvImportCard actor={user.id} />
        <ScenarioCard user={user} navigate={navigate} />
      </div>
    </div>
  );
}
