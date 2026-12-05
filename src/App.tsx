import { useEffect } from 'react';
import type { DemoUser, DemoUserId } from '@/types';
import { DEFAULT_SECTION, isSectionAllowed, type AppSection } from '@/app/navigation';
import { useDataQuery } from '@/hooks/useDataQuery';
import { translate } from '@/i18n/useT';
import { useHashRoute } from '@/lib/router';
import { selectPreferences, selectSession, useDemoStore } from '@/store/useDemoStore';
import { AppShell } from '@/components/shell/AppShell';
import { LoginScreen } from '@/components/shell/LoginScreen';
import { LoadingBlock, QueryBoundary } from '@/components/ui/Feedback';
import { ClientHome } from '@/features/client/ClientHome';
import { ConsumptionPage } from '@/features/client/ConsumptionPage';
import { GreenAdvisorPage } from '@/features/client/GreenAdvisorPage';
import { AssistancePage } from '@/features/client/AssistancePage';
import { EnergyReportPage } from '@/features/client/EnergyReportPage';
import { GridPage } from '@/features/supervisor/grid/GridPage';
import { CapacityPage } from '@/features/supervisor/CapacityPage';
import { IncidentsPage } from '@/features/supervisor/IncidentsPage';
import { IncidentDetailPage } from '@/features/supervisor/IncidentDetailPage';
import { PipelinePage } from '@/features/admin/PipelinePage';
import { MonitoringPage } from '@/features/admin/MonitoringPage';
import { AuditPage } from '@/features/admin/AuditPage';
import { SimulationPage } from '@/features/simulation/SimulationPage';

export interface PageProps {
  readonly user: DemoUser;
  readonly navigate: (section: AppSection, param?: string | null) => void;
}

function Page({ section, param, ...props }: PageProps & { readonly section: AppSection; readonly param: string | null }) {
  switch (section) {
    case 'home':
      return <ClientHome {...props} />;
    case 'consumption':
      return <ConsumptionPage {...props} viewParam={param} />;
    case 'advisor':
      return <GreenAdvisorPage {...props} />;
    case 'assistance':
      return <AssistancePage {...props} requestParam={param} />;
    case 'report':
      return <EnergyReportPage {...props} />;
    case 'grid':
      return <GridPage {...props} focusParam={param} />;
    case 'capacity':
      return <CapacityPage {...props} />;
    case 'incidents':
      return param === null ? <IncidentsPage {...props} /> : <IncidentDetailPage {...props} incidentId={param} />;
    case 'simulation':
      return <SimulationPage {...props} />;
    case 'pipeline':
      return <PipelinePage {...props} incidentParam={param} />;
    case 'monitoring':
      return <MonitoringPage {...props} />;
    case 'audit':
      return <AuditPage {...props} />;
  }
}

function AuthenticatedApp({ userId }: { readonly userId: DemoUserId }) {
  const users = useDataQuery('demo-users', (service) => service.listDemoUsers());
  const [route, navigateHash] = useHashRoute();
  const user = users.data?.find((candidate) => candidate.id === userId);
  const allowed = user !== undefined && isSectionAllowed(user.role, route.section);

  useEffect(() => {
    if (user !== undefined && !isSectionAllowed(user.role, route.section)) {
      navigateHash(DEFAULT_SECTION[user.role], null, true);
    }
  }, [user, route.section, navigateHash]);

  // Scroll to top on page changes (the pipeline list selects in place).
  const scrollKey = route.section === 'pipeline' ? route.section : `${route.section}/${route.param ?? ''}`;
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [scrollKey]);

  return (
    <QueryBoundary query={users}>
      {() => {
        if (user === undefined || !allowed) return <LoadingBlock className="p-6" />;
        const section = route.section as AppSection;
        const navigate = (next: AppSection, param: string | null = null) => navigateHash(next, param);
        return (
          <AppShell user={user} section={section} onNavigate={(next, param) => navigate(next, param ?? null)}>
            <Page key={`${user.id}:${scrollKey}`} user={user} navigate={navigate} section={section} param={route.param} />
          </AppShell>
        );
      }}
    </QueryBoundary>
  );
}

export function App() {
  const preferences = useDemoStore(selectPreferences);
  const session = useDemoStore(selectSession);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', preferences.theme === 'dark');
    root.lang = preferences.language;
    document.title = translate(preferences.language, 'app.documentTitle');
  }, [preferences.theme, preferences.language]);

  if (session === null) return <LoginScreen />;
  return <AuthenticatedApp key={session.userId} userId={session.userId} />;
}
