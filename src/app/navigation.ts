import {
  Activity,
  ClipboardList,
  FileText,
  FlaskConical,
  Gauge,
  House,
  LifeBuoy,
  Network,
  ScrollText,
  ServerCog,
  Sun,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '@/types';
import type { TranslationKey } from '@/i18n/translations';

export const CLIENT_SECTIONS = ['home', 'consumption', 'advisor', 'assistance', 'report'] as const;
export const SUPERVISOR_SECTIONS = ['grid', 'capacity', 'incidents', 'simulation'] as const;
export const ADMIN_SECTIONS = ['pipeline', 'monitoring', 'audit', 'simulation'] as const;

export type ClientSection = (typeof CLIENT_SECTIONS)[number];
export type SupervisorSection = (typeof SUPERVISOR_SECTIONS)[number];
export type AdminSection = (typeof ADMIN_SECTIONS)[number];
export type AppSection = ClientSection | SupervisorSection | AdminSection;

export interface NavItem {
  readonly section: AppSection;
  readonly labelKey: TranslationKey;
  readonly icon: LucideIcon;
}

export const NAV_BY_ROLE: Readonly<Record<Role, readonly NavItem[]>> = {
  client: [
    { section: 'home', labelKey: 'nav.home', icon: House },
    { section: 'consumption', labelKey: 'nav.consumption', icon: Activity },
    { section: 'advisor', labelKey: 'nav.advisor', icon: Sun },
    { section: 'assistance', labelKey: 'nav.assistance', icon: LifeBuoy },
    { section: 'report', labelKey: 'nav.report', icon: FileText },
  ],
  supervisor: [
    { section: 'grid', labelKey: 'nav.grid', icon: Network },
    { section: 'capacity', labelKey: 'nav.capacity', icon: Gauge },
    { section: 'incidents', labelKey: 'nav.incidents', icon: ClipboardList },
    { section: 'simulation', labelKey: 'nav.simulation', icon: FlaskConical },
  ],
  admin: [
    { section: 'pipeline', labelKey: 'nav.pipeline', icon: Workflow },
    { section: 'monitoring', labelKey: 'nav.monitoring', icon: ServerCog },
    { section: 'audit', labelKey: 'nav.audit', icon: ScrollText },
    { section: 'simulation', labelKey: 'nav.simulation', icon: FlaskConical },
  ],
};

export const DEFAULT_SECTION: Readonly<Record<Role, AppSection>> = {
  client: 'home',
  supervisor: 'grid',
  admin: 'pipeline',
};

export function isSectionAllowed(role: Role, section: string): section is AppSection {
  return NAV_BY_ROLE[role].some((item) => item.section === section);
}
