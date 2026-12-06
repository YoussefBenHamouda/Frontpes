import { lazy, Suspense, useEffect } from 'react';
import type { DemoUser, DemoUserId } from '@/types';
import { DEFAULT_SECTION, isSectionAllowed, type AppSection } from '@/app/navigation';
import { useDataQuery } from '@/hooks/useDataQuery';
import { isRtl, translate } from '@/i18n/useT';
import { useHashRoute } from '@/lib/router';
import { selectPreferences, selectSession, useDemoStore } from '@/store/useDemoStore';
import { AppShell } from '@/components/shell/AppShell';
import { LoginScreen } from '@/components/shell/LoginScreen';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { LoadingBlock, PageSkeleton, QueryBoundary } from '@/components/ui/Feedback';

/* Pages are loaded on demand so each portal only downloads its own code. */
const ClientHome = lazy(() => import('@/features/client/ClientHome').then((m) => ({ default: m.ClientHome })));
const ConsumptionPage = lazy(() => import('@/features/client/ConsumptionPage').then((m) => ({ default: m.ConsumptionPage })));
const GreenAdvisorPage = lazy(() => import('@/features/client/GreenAdvisorPage').then((m) => ({ default: m.GreenAdvisorPage })));
const AssistancePage = lazy(() => import('@/features/client/AssistancePage').then((m) => ({ default: m.AssistancePage })));
const EnergyReportPage = lazy(() => import('@/features/client/EnergyReportPage').then((m) => ({ default: m.EnergyReportPage })));
const GridPage = lazy(() => import('@/features/supervisor/grid/GridPage').then((m) => ({ default: m.GridPage })));
const CapacityPage = lazy(() => import('@/features/supervisor/CapacityPage').then((m) => ({ default: m.CapacityPage })));
const IncidentsPage = lazy(() => import('@/features/supervisor/IncidentsPage').then((m) => ({ default: m.IncidentsPage })));
const IncidentDetailPage = lazy(() => import('@/features/supervisor/IncidentDetailPage').then((m) => ({ default: m.IncidentDetailPage })));
const PipelinePage = lazy(() => import('@/features/admin/PipelinePage').then((m) => ({ default: m.PipelinePage })));
const MonitoringPage = lazy(() => import('@/features/admin/MonitoringPage').then((m) => ({ default: m.MonitoringPage })));
const AuditPage = lazy(() => import('@/features/admin/AuditPage').then((m) => ({ default: m.AuditPage })));
const SimulationPage = lazy(() => import('@/features/simulation/SimulationPage').then((m) => ({ default: m.SimulationPage })));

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
            <ErrorBoundary key={`${user.id}:${scrollKey}`}>
              <Suspense fallback={<PageSkeleton fullBleed={section === 'grid'} />}>
                <Page user={user} navigate={navigate} section={section} param={route.param} />
              </Suspense>
            </ErrorBoundary>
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
    root.dir = isRtl(preferences.language) ? 'rtl' : 'ltr';
    document.title = translate(preferences.language, 'app.documentTitle');
  }, [preferences.theme, preferences.language]);

  if (session === null) return <LoginScreen />;
  return <AuthenticatedApp key={session.userId} userId={session.userId} />;
}
