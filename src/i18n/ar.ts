/**
 * Arabic (ar) UI strings — Modern Standard Arabic, Tunisian context.
 * DRAFT: machine-assisted translation, NOT yet reviewed by a native speaker.
 * Needs native review for: plural forms of "{count} + noun" (Arabic has dual/few/many forms),
 * greeting wording, prosumer / feeder / poste terminology and the glossary in GLOSSARY_AR.md.
 * Completeness (every TranslationKey present) is enforced by src/__tests__/i18n.test.ts.
 */
import type { TranslationKey } from './translations';
import { arPart1 } from './ar.part1';
import { arPart2 } from './ar.part2';
import { arPart3 } from './ar.part3';
import { arPart4 } from './ar.part4';

export const ar = { ...arPart1, ...arPart2, ...arPart3, ...arPart4 } as Readonly<Record<TranslationKey, string>>;
