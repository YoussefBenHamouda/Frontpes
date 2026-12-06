/**
 * Deterministic bilingual AI narratives, similar-case library, agent-pipeline
 * details and the fault-scenario catalogue. All text here represents what a
 * backend model would return, so it travels as LocalizedText.
 */
import type {
  AgentPipelineRun,
  AiAssessment,
  AnomalyType,
  ContributingFactor,
  FaultScenario,
  FaultScenarioId,
  IncidentId,
  IncidentPriority,
  IsoDateTime,
  LocalizedText,
  NodeId,
  PipelineStepRun,
  ProposedAction,
  SimilarCase,
} from '@/types';
import { noise, noiseBetween, round } from './random';

export const DETECTOR_MODEL_VERSION = 'detector-v4.2.1';

interface FactorTemplate {
  readonly weight: number;
  readonly en: string;
  readonly fr: string;
}

interface NarrativeTemplate {
  readonly headline: LocalizedText;
  readonly explanation: LocalizedText;
  readonly factors: readonly [FactorTemplate, FactorTemplate, FactorTemplate];
  readonly recommendation: LocalizedText;
  readonly proposedAction: ProposedAction;
}

/** `{place}` is replaced with a proper-noun location label. */
const TEMPLATES: Readonly<Record<AnomalyType, NarrativeTemplate>> = {
  overload: {
    headline: { en: 'Sustained overload at {place}', fr: 'Surcharge prolongée à {place}' },
    explanation: {
      en: 'Load on the local supply has stayed above its rated capacity for longer than usual for this time of day. If it continues, protective equipment may trip and cut power to nearby homes.',
      fr: "La charge sur l'alimentation locale reste au-dessus de sa capacité nominale plus longtemps que d'habitude à cette heure. Si cela persiste, les protections peuvent déclencher et couper le courant aux foyers voisins.",
    },
    factors: [
      {
        weight: 0.92,
        en: 'Load has been above 100% of rated capacity for over 40 minutes.',
        fr: 'La charge dépasse 100 % de la capacité nominale depuis plus de 40 minutes.',
      },
      {
        weight: 0.61,
        en: 'Demand is about 2.4× the usual level for this hour on comparable days.',
        fr: 'La demande est environ 2,4 fois supérieure au niveau habituel pour cette heure les jours comparables.',
      },
      {
        weight: 0.38,
        en: 'Neighbouring meters show a matching rise, so this is unlikely to be a single faulty meter.',
        fr: "Les compteurs voisins montrent une hausse similaire : il est peu probable qu'il s'agisse d'un seul compteur défectueux.",
      },
    ],
    recommendation: {
      en: 'Send a field team to check the distribution transformer and consider temporary load balancing.',
      fr: 'Envoyer une équipe terrain vérifier le transformateur de distribution et envisager un délestage temporaire.',
    },
    proposedAction: 'dispatch_inspection',
  },
  outage: {
    headline: { en: 'Loss of supply at {place}', fr: "Perte d'alimentation à {place}" },
    explanation: {
      en: 'Meters in this area stopped reporting any consumption at the same moment, which typically means the supply itself was interrupted rather than individual households switching off.',
      fr: "Les compteurs de cette zone ont cessé d'enregistrer toute consommation au même moment, ce qui indique généralement une interruption de l'alimentation plutôt que des foyers qui coupent leur courant.",
    },
    factors: [
      {
        weight: 0.95,
        en: 'Consumption and voltage dropped to zero on all affected meters within the same minute.',
        fr: 'La consommation et la tension sont tombées à zéro sur tous les compteurs concernés dans la même minute.',
      },
      {
        weight: 0.57,
        en: 'No planned maintenance is scheduled for this feeder today.',
        fr: "Aucune maintenance planifiée n'est prévue sur ce départ aujourd'hui.",
      },
      {
        weight: 0.33,
        en: 'Meters are still communicating, so a network failure is unlikely.',
        fr: 'Les compteurs communiquent toujours : une panne du réseau de communication est peu probable.',
      },
    ],
    recommendation: {
      en: 'Dispatch a crew to the feeder and inform affected customers of an estimated restoration time.',
      fr: 'Dépêcher une équipe sur le départ et informer les clients concernés d’un délai estimé de rétablissement.',
    },
    proposedAction: 'dispatch_inspection',
  },
  voltage_sag: {
    headline: { en: 'Low voltage at {place}', fr: 'Tension basse à {place}' },
    explanation: {
      en: 'Voltage measured at the meter is below the normal operating range. Persistent low voltage can damage equipment and often points to a loose connection or an overloaded line.',
      fr: "La tension mesurée au compteur est en dessous de la plage normale. Une tension basse persistante peut endommager les équipements et signale souvent une mauvaise connexion ou une ligne surchargée.",
    },
    factors: [
      {
        weight: 0.88,
        en: 'Voltage has stayed below 200 V for most of the last hour (normal is about 230 V).',
        fr: "La tension est restée sous 200 V pendant l'essentiel de la dernière heure (la normale est d'environ 230 V).",
      },
      {
        weight: 0.52,
        en: 'The drop started suddenly rather than gradually, which suggests a connection issue.',
        fr: 'La baisse a commencé brusquement et non progressivement, ce qui évoque un problème de connexion.',
      },
      {
        weight: 0.29,
        en: 'Demand on the same line is normal, so overload alone does not explain it.',
        fr: "La demande sur la même ligne est normale : la surcharge seule ne l'explique pas.",
      },
    ],
    recommendation: {
      en: 'Inspect the service connection and the nearest junction box.',
      fr: 'Inspecter le branchement et le coffret de raccordement le plus proche.',
    },
    proposedAction: 'dispatch_inspection',
  },
  voltage_swell: {
    headline: { en: 'High voltage at {place}', fr: 'Surtension à {place}' },
    explanation: {
      en: 'Voltage at the meter is above the normal operating range, which can stress household equipment.',
      fr: 'La tension au compteur dépasse la plage normale, ce qui peut solliciter les équipements du foyer.',
    },
    factors: [
      {
        weight: 0.84,
        en: 'Voltage has been above 250 V for more than 20 minutes.',
        fr: 'La tension dépasse 250 V depuis plus de 20 minutes.',
      },
      {
        weight: 0.47,
        en: 'Local solar export is high at the same time.',
        fr: "L'injection solaire locale est élevée au même moment.",
      },
      {
        weight: 0.25,
        en: 'Similar readings were seen on this line last month.',
        fr: 'Des relevés similaires ont été observés sur cette ligne le mois dernier.',
      },
    ],
    recommendation: {
      en: 'Review transformer tap settings remotely before sending a crew.',
      fr: "Vérifier à distance le réglage des prises du transformateur avant d'envoyer une équipe.",
    },
    proposedAction: 'remote_reconfiguration',
  },
  consumption_spike: {
    headline: { en: 'Unusual consumption spike at {place}', fr: 'Pic de consommation inhabituel à {place}' },
    explanation: {
      en: 'Whole-house consumption is far above this household’s usual pattern for this time. It may be legitimate, but it matches patterns seen before wiring faults.',
      fr: 'La consommation globale du foyer est bien au-dessus de son profil habituel à cette heure. Cela peut être légitime, mais correspond à des schémas observés avant des défauts de câblage.',
    },
    factors: [
      {
        weight: 0.86,
        en: 'Consumption is more than 3× this household’s usual level for this hour.',
        fr: 'La consommation dépasse 3 fois le niveau habituel de ce foyer pour cette heure.',
      },
      {
        weight: 0.49,
        en: 'The high level has continued through the night, when usage normally drops.',
        fr: 'Le niveau élevé se poursuit la nuit, alors que la consommation baisse normalement.',
      },
      {
        weight: 0.31,
        en: 'Weather does not explain the increase (mild temperatures).',
        fr: "La météo n'explique pas la hausse (températures douces).",
      },
    ],
    recommendation: {
      en: 'Contact the customer first; send an inspection only if they cannot explain the increase.',
      fr: "Contacter d'abord le client ; n'envoyer une inspection que s'il ne peut pas expliquer la hausse.",
    },
    proposedAction: 'notify_client',
  },
  reverse_flow: {
    headline: { en: 'Unexpected export pattern at {place}', fr: "Profil d'injection inattendu à {place}" },
    explanation: {
      en: 'This prosumer is exporting more energy than its registered solar capacity normally allows, or at unusual hours.',
      fr: "Ce producteur injecte plus d'énergie que sa capacité solaire déclarée ne le permet normalement, ou à des heures inhabituelles.",
    },
    factors: [
      {
        weight: 0.79,
        en: 'Export peaked above the registered installation size.',
        fr: "L'injection a dépassé la puissance déclarée de l'installation.",
      },
      {
        weight: 0.44,
        en: 'Export continued after sunset for about 30 minutes.',
        fr: "L'injection s'est poursuivie environ 30 minutes après le coucher du soleil.",
      },
      {
        weight: 0.21,
        en: 'Meter clock appears to be offset from the network time.',
        fr: "L'horloge du compteur semble décalée par rapport à l'heure du réseau.",
      },
    ],
    recommendation: {
      en: 'Keep monitoring and schedule a meter configuration check.',
      fr: 'Poursuivre la surveillance et planifier une vérification de la configuration du compteur.',
    },
    proposedAction: 'monitor',
  },
  meter_tamper_suspected: {
    headline: { en: 'Possible meter interference at {place}', fr: 'Possible manipulation du compteur à {place}' },
    explanation: {
      en: 'The meter reported a cover-open event and readings dropped sharply afterwards. This needs a human check before any conclusion is drawn.',
      fr: "Le compteur a signalé une ouverture du capot et les relevés ont fortement baissé ensuite. Une vérification humaine est nécessaire avant toute conclusion.",
    },
    factors: [
      {
        weight: 0.81,
        en: 'A cover-open alarm was raised by the meter.',
        fr: 'Une alarme d’ouverture du capot a été émise par le compteur.',
      },
      {
        weight: 0.55,
        en: 'Recorded consumption fell by about 70% right after the alarm.',
        fr: "La consommation enregistrée a chuté d'environ 70 % juste après l'alarme.",
      },
      {
        weight: 0.27,
        en: 'Neighbouring homes show no similar drop.',
        fr: 'Les foyers voisins ne montrent pas de baisse similaire.',
      },
    ],
    recommendation: {
      en: 'Send an inspector to check the meter seal.',
      fr: 'Envoyer un agent vérifier le scellé du compteur.',
    },
    proposedAction: 'dispatch_inspection',
  },
  communication_loss: {
    headline: { en: 'Meter not reporting at {place}', fr: 'Compteur muet à {place}' },
    explanation: {
      en: 'The meter has stopped sending readings while the supply appears normal. This is usually a communication problem rather than a power problem.',
      fr: "Le compteur n'envoie plus de relevés alors que l'alimentation semble normale. Il s'agit généralement d'un problème de communication plutôt que d'électricité.",
    },
    factors: [
      {
        weight: 0.77,
        en: 'No readings received for more than 6 hours.',
        fr: 'Aucun relevé reçu depuis plus de 6 heures.',
      },
      {
        weight: 0.42,
        en: 'Neighbouring meters on the same line are reporting normally.',
        fr: 'Les compteurs voisins sur la même ligne remontent normalement.',
      },
      {
        weight: 0.18,
        en: 'This meter had brief communication gaps last week.',
        fr: 'Ce compteur a connu de brèves coupures de communication la semaine dernière.',
      },
    ],
    recommendation: {
      en: 'Try a remote reset of the communication module.',
      fr: 'Tenter une réinitialisation à distance du module de communication.',
    },
    proposedAction: 'remote_reconfiguration',
  },
  safety_hazard: {
    headline: { en: 'Customer-reported safety hazard at {place}', fr: 'Danger signalé par le client à {place}' },
    explanation: {
      en: 'The customer described a potential safety hazard. Safety reports are always ranked at the top of the queue until a person has reviewed them.',
      fr: "Le client a décrit un danger potentiel. Les signalements de sécurité sont toujours placés en tête de file jusqu'à leur examen par une personne.",
    },
    factors: [
      {
        weight: 0.9,
        en: 'The report is categorised as a safety hazard.',
        fr: 'Le signalement est classé comme danger pour la sécurité.',
      },
      {
        weight: 0.5,
        en: 'Safety reports have a high rate of confirmed field issues.',
        fr: 'Les signalements de sécurité aboutissent souvent à un problème confirmé sur le terrain.',
      },
      {
        weight: 0.3,
        en: 'The meter readings alone cannot rule out a local fault.',
        fr: "Les relevés du compteur seuls ne permettent pas d'écarter un défaut local.",
      },
    ],
    recommendation: {
      en: 'Dispatch a field inspection as a priority.',
      fr: 'Envoyer une inspection terrain en priorité.',
    },
    proposedAction: 'dispatch_inspection',
  },
  reported_issue: {
    headline: { en: 'Customer-reported issue at {place}', fr: 'Problème signalé par le client à {place}' },
    explanation: {
      en: 'The customer reported a problem. The meter data available for this home was reviewed to estimate how urgent it is.',
      fr: "Le client a signalé un problème. Les données de compteur disponibles pour ce foyer ont été examinées pour estimer son urgence.",
    },
    factors: [
      {
        weight: 0.7,
        en: 'Priority mainly reflects the type of problem reported.',
        fr: 'La priorité reflète surtout le type de problème signalé.',
      },
      {
        weight: 0.45,
        en: 'The urgency stated by the customer was taken into account.',
        fr: "L'urgence indiquée par le client a été prise en compte.",
      },
      {
        weight: 0.2,
        en: 'Recent meter readings for this home look broadly normal.',
        fr: 'Les relevés récents du compteur de ce foyer semblent globalement normaux.',
      },
    ],
    recommendation: {
      en: 'Review the description and contact the customer if more detail is needed.',
      fr: 'Examiner la description et contacter le client si des précisions sont nécessaires.',
    },
    proposedAction: 'notify_client',
  },
};

/** Readable house labels in narrative text; internal IDs stay `house_NN` everywhere else. */
function readablePlace(place: string, label: string): string {
  return place.replace(/\bhouse_(\d+)\b/g, (_match, digits: string) => `${label} ${Number(digits).toString()}`);
}

function fill(text: LocalizedText, place: string): LocalizedText {
  return {
    en: text.en.replaceAll('{place}', readablePlace(place, 'House')),
    fr: text.fr.replaceAll('{place}', readablePlace(place, 'Maison')),
  };
}

export interface AssessmentInput {
  readonly key: string;
  readonly anomalyType: AnomalyType;
  readonly priority: IncidentPriority;
  readonly place: string;
  readonly assessedAt: IsoDateTime;
  /** Optional extra factor that replaces factor #3 (e.g. keyword match in a client report). */
  readonly overrideThirdFactor?: LocalizedText;
}

export function buildAiAssessment(input: AssessmentInput): AiAssessment {
  const template = TEMPLATES[input.anomalyType];
  const factors: ContributingFactor[] = template.factors.map((factor, index) => ({
    rank: (index + 1) as 1 | 2 | 3,
    weight: round(Math.min(1, factor.weight * noiseBetween(0.92, 1.05, 'factor', input.key, index)), 2),
    text: { en: factor.en, fr: factor.fr },
  }));
  const third = factors[2];
  if (input.overrideThirdFactor !== undefined && third !== undefined) {
    factors[2] = { ...third, text: input.overrideThirdFactor };
  }
  return {
    modelVersion: DETECTOR_MODEL_VERSION,
    confidence: round(noiseBetween(0.71, 0.97, 'confidence', input.key), 2),
    priority: input.priority,
    anomalyType: input.anomalyType,
    headline: fill(template.headline, input.place),
    explanation: template.explanation,
    topFactors: factors,
    proposedAction: template.proposedAction,
    recommendation: template.recommendation,
    assessedAt: input.assessedAt,
    provenance: 'ai_generated',
    verification: 'ai_assessment',
  };
}

/* ------------------------------------------------------------------------- */
/* Similar cases (Qdrant cases index, simulated)                             */
/* ------------------------------------------------------------------------- */

interface CaseTemplate {
  readonly id: string;
  readonly types: readonly AnomalyType[];
  readonly title: LocalizedText;
  readonly locationName: string;
  readonly daysAgo: number;
  readonly outcome: LocalizedText;
  readonly resolutionMinutes: number | null;
}

const CASE_LIBRARY: readonly CaseTemplate[] = [
  {
    id: 'CASE-0912',
    types: ['overload', 'consumption_spike'],
    title: { en: 'Transformer overload during heatwave', fr: 'Surcharge de transformateur pendant une canicule' },
    locationName: 'El Menzah 6',
    daysAgo: 131,
    outcome: { en: 'Load rebalanced across two feeders', fr: 'Charge rééquilibrée sur deux départs' },
    resolutionMinutes: 95,
  },
  {
    id: 'CASE-0877',
    types: ['overload'],
    title: { en: 'Evening overload on residential line', fr: 'Surcharge en soirée sur une ligne résidentielle' },
    locationName: 'Ennasr 2',
    daysAgo: 162,
    outcome: { en: 'Transformer upgraded', fr: 'Transformateur remplacé par un modèle plus puissant' },
    resolutionMinutes: 240,
  },
  {
    id: 'CASE-1004',
    types: ['outage'],
    title: { en: 'Feeder trip after cable fault', fr: 'Déclenchement du départ après un défaut de câble' },
    locationName: 'La Soukra',
    daysAgo: 47,
    outcome: { en: 'Damaged cable section replaced', fr: 'Tronçon de câble endommagé remplacé' },
    resolutionMinutes: 180,
  },
  {
    id: 'CASE-0968',
    types: ['outage', 'safety_hazard'],
    title: { en: 'Storm damage to overhead line', fr: 'Ligne aérienne endommagée par une tempête' },
    locationName: 'Hammam Sousse',
    daysAgo: 88,
    outcome: { en: 'Line repaired, supply restored', fr: 'Ligne réparée, alimentation rétablie' },
    resolutionMinutes: 310,
  },
  {
    id: 'CASE-0991',
    types: ['voltage_sag', 'voltage_swell'],
    title: { en: 'Loose neutral at junction box', fr: 'Neutre desserré dans un coffret' },
    locationName: 'Mutuelleville',
    daysAgo: 64,
    outcome: { en: 'Connection tightened on site', fr: 'Connexion resserrée sur place' },
    resolutionMinutes: 70,
  },
  {
    id: 'CASE-0935',
    types: ['voltage_sag'],
    title: { en: 'Low voltage at end of long line', fr: 'Tension basse en bout de ligne longue' },
    locationName: 'Sahloul 4',
    daysAgo: 119,
    outcome: { en: 'Tap setting adjusted', fr: 'Réglage de prise ajusté' },
    resolutionMinutes: 55,
  },
  {
    id: 'CASE-1021',
    types: ['reverse_flow', 'voltage_swell'],
    title: { en: 'Inverter misconfiguration at prosumer', fr: "Onduleur mal configuré chez un producteur" },
    locationName: 'Les Berges du Lac',
    daysAgo: 29,
    outcome: { en: 'Installer corrected export limit', fr: "L'installateur a corrigé la limite d'injection" },
    resolutionMinutes: 1440,
  },
  {
    id: 'CASE-0950',
    types: ['meter_tamper_suspected'],
    title: { en: 'Broken meter seal after renovation', fr: 'Scellé de compteur rompu après des travaux' },
    locationName: 'Kalaa Kebira',
    daysAgo: 102,
    outcome: { en: 'Seal replaced, no fraud found', fr: 'Scellé remplacé, aucune fraude constatée' },
    resolutionMinutes: 120,
  },
  {
    id: 'CASE-0899',
    types: ['meter_tamper_suspected', 'consumption_spike'],
    title: { en: 'Bypass detected on meter', fr: 'Dérivation détectée sur un compteur' },
    locationName: 'Ezzahra',
    daysAgo: 148,
    outcome: { en: 'Meter replaced, case escalated', fr: 'Compteur remplacé, dossier transmis' },
    resolutionMinutes: 200,
  },
  {
    id: 'CASE-1012',
    types: ['communication_loss', 'reported_issue'],
    title: { en: 'Meter modem failure', fr: 'Panne du modem de compteur' },
    locationName: 'Ariana Ville',
    daysAgo: 36,
    outcome: { en: 'Remote reset restored reporting', fr: 'Une réinitialisation à distance a rétabli les relevés' },
    resolutionMinutes: 15,
  },
  {
    id: 'CASE-0943',
    types: ['safety_hazard', 'reported_issue'],
    title: { en: 'Burning smell reported near meter', fr: 'Odeur de brûlé signalée près du compteur' },
    locationName: 'El Manar 2',
    daysAgo: 77,
    outcome: { en: 'Overheated terminal replaced', fr: 'Borne surchauffée remplacée' },
    resolutionMinutes: 85,
  },
];

export function findSimilarCases(anomalyType: AnomalyType, key: string, referenceMs: number): readonly SimilarCase[] {
  const matching = CASE_LIBRARY.filter((c) => c.types.includes(anomalyType));
  const pool = matching.length >= 2 ? matching : [...matching, ...CASE_LIBRARY.filter((c) => !matching.includes(c))];
  return pool.slice(0, 3).map((c, index) => ({
    id: c.id,
    title: c.title,
    occurredAt: new Date(referenceMs - c.daysAgo * 86_400_000).toISOString(),
    locationName: c.locationName,
    similarityPct: Math.round(noiseBetween(index === 0 ? 86 : 70, index === 0 ? 95 : 85, 'similarity', key, c.id)),
    outcome: c.outcome,
    resolutionMinutes: c.resolutionMinutes,
  }));
}

/* ------------------------------------------------------------------------- */
/* Agent pipeline (simulated technical trace)                               */
/* ------------------------------------------------------------------------- */

const STEP_DETAILS: Readonly<Record<PipelineStepRun['step'], LocalizedText>> = {
  detection: {
    en: 'Scored meter and feeder telemetry window against the anomaly detector.',
    fr: "Fenêtre de télémétrie compteur et départ évaluée par le détecteur d'anomalies.",
  },
  confidence_calibration: {
    en: 'Raw score calibrated against historical outcomes for this anomaly type.',
    fr: "Score brut calibré à partir des résultats historiques pour ce type d'anomalie.",
  },
  evidence: {
    en: 'Retrieved similar resolved cases and topology context from the graph.',
    fr: 'Cas similaires résolus et contexte topologique récupérés depuis le graphe.',
  },
  narrator: {
    en: 'Generated plain-language explanation and recommendation (EN/FR).',
    fr: 'Explication et recommandation en langage clair générées (EN/FR).',
  },
};

const STEP_TIMING: Readonly<Record<PipelineStepRun['step'], readonly [number, number, string]>> = {
  detection: [110, 380, 'detector-v4.2.1'],
  confidence_calibration: [35, 120, 'calibrator-1.3.0'],
  evidence: [280, 900, 'qdrant-retriever-2.0.4'],
  narrator: [650, 1700, 'narrator-0.9.2'],
};

export function buildPipelineRun(incidentId: IncidentId, detectedAtIso: IsoDateTime): AgentPipelineRun {
  const steps: PipelineStepRun[] = [];
  let cursor = Date.parse(detectedAtIso);
  let total = 0;
  const order: readonly PipelineStepRun['step'][] = ['detection', 'confidence_calibration', 'evidence', 'narrator'];
  for (const step of order) {
    const [min, max, version] = STEP_TIMING[step];
    const durationMs = Math.round(noiseBetween(min, max, 'pipeline', incidentId, step));
    steps.push({
      step,
      status: 'succeeded',
      startedAt: new Date(cursor).toISOString(),
      durationMs,
      componentVersion: version,
      detail: STEP_DETAILS[step],
    });
    cursor += durationMs;
    total += durationMs;
  }
  return {
    runId: `RUN-${incidentId.replace('INC-', '')}-${Math.floor(noise('run', incidentId) * 900 + 100).toString()}`,
    incidentId,
    startedAt: detectedAtIso,
    totalDurationMs: total,
    steps,
    provenance: 'simulated',
  };
}

/* ------------------------------------------------------------------------- */
/* Fault scenarios                                                           */
/* ------------------------------------------------------------------------- */

export interface ScenarioDefinition extends FaultScenario {
  readonly affectedHouseIds: readonly NodeId[];
}

export const SCENARIOS: readonly ScenarioDefinition[] = [
  {
    id: 'transformer_overload',
    name: { en: 'Transformer overload — Ennasr', fr: 'Surcharge transformateur — Ennasr' },
    description: {
      en: 'Four homes on one transformer exceed rated load during the evening peak.',
      fr: 'Quatre foyers sur un même transformateur dépassent la charge nominale pendant la pointe du soir.',
    },
    targetNodeId: 'nb_ennasr',
    resultingState: 'ai_anomaly',
    anomalyType: 'overload',
    expectedPriority: 'high',
    affectedHouseIds: ['house_09', 'house_10', 'house_13', 'house_14'],
  },
  {
    id: 'feeder_outage',
    name: { en: 'Feeder outage — La Marsa', fr: 'Coupure de départ — La Marsa' },
    description: {
      en: 'A feeder trips and four homes lose supply at once.',
      fr: "Un départ déclenche et quatre foyers perdent l'alimentation en même temps.",
    },
    targetNodeId: 'nb_la_marsa',
    resultingState: 'power_off',
    anomalyType: 'outage',
    expectedPriority: 'critical',
    affectedHouseIds: ['house_33', 'house_34', 'house_35', 'house_37'],
  },
  {
    id: 'voltage_sag',
    name: { en: 'Voltage sag — Sahloul', fr: 'Creux de tension — Sahloul' },
    description: {
      en: 'Three homes report sustained low voltage.',
      fr: 'Trois foyers présentent une tension basse persistante.',
    },
    targetNodeId: 'nb_sahloul',
    resultingState: 'ai_anomaly',
    anomalyType: 'voltage_sag',
    expectedPriority: 'medium',
    affectedHouseIds: ['house_49', 'house_50', 'house_53'],
  },
  {
    id: 'prosumer_reverse_flow',
    name: { en: 'Unexpected export — Les Berges du Lac', fr: 'Injection inattendue — Les Berges du Lac' },
    description: {
      en: 'A prosumer exports above its registered capacity.',
      fr: 'Un producteur injecte au-delà de sa capacité déclarée.',
    },
    targetNodeId: 'house_47',
    resultingState: 'ai_anomaly',
    anomalyType: 'reverse_flow',
    expectedPriority: 'low',
    affectedHouseIds: ['house_47'],
  },
  {
    id: 'meter_tamper_suspected',
    name: { en: 'Meter interference — Khezama', fr: 'Manipulation de compteur — Khezama' },
    description: {
      en: 'A meter raises a cover-open alarm followed by a sharp drop in readings.',
      fr: "Un compteur signale l'ouverture du capot suivie d'une forte baisse des relevés.",
    },
    targetNodeId: 'house_61',
    resultingState: 'ai_anomaly',
    anomalyType: 'meter_tamper_suspected',
    expectedPriority: 'medium',
    affectedHouseIds: ['house_61'],
  },
];

export function findScenario(id: FaultScenarioId): ScenarioDefinition | undefined {
  return SCENARIOS.find((scenario) => scenario.id === id);
}
