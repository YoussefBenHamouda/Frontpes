// Arabic (ar) text is a draft and needs native review.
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
  readonly ar: string;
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
    headline: { en: 'Sustained overload at {place}', fr: 'Surcharge prolongée à {place}', ar: 'حمل زائد مستمر في {place}' },
    explanation: {
      en: 'Load on the local supply has stayed above its rated capacity for longer than usual for this time of day. If it continues, protective equipment may trip and cut power to nearby homes.',
      fr: "La charge sur l'alimentation locale reste au-dessus de sa capacité nominale plus longtemps que d'habitude à cette heure. Si cela persiste, les protections peuvent déclencher et couper le courant aux foyers voisins.",
      ar: 'ظل الحمل على التغذية المحلية فوق سعته الاسمية لمدة أطول من المعتاد في هذا الوقت من اليوم. وإذا استمر ذلك فقد تفصل أجهزة الحماية وتقطع الكهرباء عن المنازل المجاورة.',
    },
    factors: [
      {
        weight: 0.92,
        en: 'Load has been above 100% of rated capacity for over 40 minutes.',
        fr: 'La charge dépasse 100 % de la capacité nominale depuis plus de 40 minutes.',
        ar: 'يتجاوز الحمل 100% من السعة الاسمية منذ أكثر من 40 دقيقة.',
      },
      {
        weight: 0.61,
        en: 'Demand is about 2.4× the usual level for this hour on comparable days.',
        fr: 'La demande est environ 2,4 fois supérieure au niveau habituel pour cette heure les jours comparables.',
        ar: 'الطلب أعلى بنحو 2.4 مرة من المستوى المعتاد في هذه الساعة في الأيام المماثلة.',
      },
      {
        weight: 0.38,
        en: 'Neighbouring meters show a matching rise, so this is unlikely to be a single faulty meter.',
        fr: "Les compteurs voisins montrent une hausse similaire : il est peu probable qu'il s'agisse d'un seul compteur défectueux.",
        ar: 'تُظهر العدادات المجاورة ارتفاعا مماثلا، لذا يستبعد أن يكون السبب عدّادا واحدا معطلا.',
      },
    ],
    recommendation: {
      en: 'Send a field team to check the distribution transformer and consider temporary load balancing.',
      fr: 'Envoyer une équipe terrain vérifier le transformateur de distribution et envisager un délestage temporaire.',
      ar: 'إيفاد فريق ميداني لفحص محوّل التوزيع والنظر في توزيع الحمل مؤقتا.',
    },
    proposedAction: 'dispatch_inspection',
  },
  outage: {
    headline: { en: 'Loss of supply at {place}', fr: "Perte d'alimentation à {place}", ar: 'انقطاع التغذية في {place}' },
    explanation: {
      en: 'Meters in this area stopped reporting any consumption at the same moment, which typically means the supply itself was interrupted rather than individual households switching off.',
      fr: "Les compteurs de cette zone ont cessé d'enregistrer toute consommation au même moment, ce qui indique généralement une interruption de l'alimentation plutôt que des foyers qui coupent leur courant.",
      ar: 'توقفت عدّادات هذه المنطقة عن تسجيل أي استهلاك في اللحظة نفسها، مما يدل عادة على انقطاع التغذية نفسها وليس على إطفاء المنازل لكهربائها.',
    },
    factors: [
      {
        weight: 0.95,
        en: 'Consumption and voltage dropped to zero on all affected meters within the same minute.',
        fr: 'La consommation et la tension sont tombées à zéro sur tous les compteurs concernés dans la même minute.',
        ar: 'انخفض الاستهلاك والجهد إلى الصفر في جميع العدادات المعنية خلال الدقيقة نفسها.',
      },
      {
        weight: 0.57,
        en: 'No planned maintenance is scheduled for this feeder today.',
        fr: "Aucune maintenance planifiée n'est prévue sur ce départ aujourd'hui.",
        ar: 'لا توجد صيانة مبرمجة على هذا الخط اليوم.',
      },
      {
        weight: 0.33,
        en: 'Meters are still communicating, so a network failure is unlikely.',
        fr: 'Les compteurs communiquent toujours : une panne du réseau de communication est peu probable.',
        ar: 'لا تزال العدادات تتصل بالشبكة، لذا يستبعد حدوث عطل في شبكة الاتصالات.',
      },
    ],
    recommendation: {
      en: 'Dispatch a crew to the feeder and inform affected customers of an estimated restoration time.',
      fr: 'Dépêcher une équipe sur le départ et informer les clients concernés d’un délai estimé de rétablissement.',
      ar: 'إيفاد فريق إلى الخط وإعلام الحرفاء المعنيين بالوقت المقدر لإعادة التغذية.',
    },
    proposedAction: 'dispatch_inspection',
  },
  voltage_sag: {
    headline: { en: 'Low voltage at {place}', fr: 'Tension basse à {place}', ar: 'جهد منخفض في {place}' },
    explanation: {
      en: 'Voltage measured at the meter is below the normal operating range. Persistent low voltage can damage equipment and often points to a loose connection or an overloaded line.',
      fr: "La tension mesurée au compteur est en dessous de la plage normale. Une tension basse persistante peut endommager les équipements et signale souvent une mauvaise connexion ou une ligne surchargée.",
      ar: 'الجهد المقاس عند العدّاد أقل من النطاق التشغيلي العادي. وقد يتسبب الجهد المنخفض المستمر في إتلاف التجهيزات، وغالبا ما يدل على وصلة مرتخية أو خط محمّل بإفراط.',
    },
    factors: [
      {
        weight: 0.88,
        en: 'Voltage has stayed below 200 V for most of the last hour (normal is about 230 V).',
        fr: "La tension est restée sous 200 V pendant l'essentiel de la dernière heure (la normale est d'environ 230 V).",
        ar: 'ظل الجهد أقل من 200 V في معظم الساعة الأخيرة (القيمة العادية نحو 230 V).',
      },
      {
        weight: 0.52,
        en: 'The drop started suddenly rather than gradually, which suggests a connection issue.',
        fr: 'La baisse a commencé brusquement et non progressivement, ce qui évoque un problème de connexion.',
        ar: 'بدأ الانخفاض فجأة وليس تدريجيا، مما يوحي بمشكلة في الوصلة.',
      },
      {
        weight: 0.29,
        en: 'Demand on the same line is normal, so overload alone does not explain it.',
        fr: "La demande sur la même ligne est normale : la surcharge seule ne l'explique pas.",
        ar: 'الطلب على الخط نفسه عادي، لذا لا يفسر الحمل الزائد وحده ما حدث.',
      },
    ],
    recommendation: {
      en: 'Inspect the service connection and the nearest junction box.',
      fr: 'Inspecter le branchement et le coffret de raccordement le plus proche.',
      ar: 'فحص وصلة الاشتراك وأقرب علبة توصيل.',
    },
    proposedAction: 'dispatch_inspection',
  },
  voltage_swell: {
    headline: { en: 'High voltage at {place}', fr: 'Surtension à {place}', ar: 'جهد مرتفع في {place}' },
    explanation: {
      en: 'Voltage at the meter is above the normal operating range, which can stress household equipment.',
      fr: 'La tension au compteur dépasse la plage normale, ce qui peut solliciter les équipements du foyer.',
      ar: 'الجهد عند العدّاد أعلى من النطاق التشغيلي العادي، مما قد يجهد تجهيزات المنزل.',
    },
    factors: [
      {
        weight: 0.84,
        en: 'Voltage has been above 250 V for more than 20 minutes.',
        fr: 'La tension dépasse 250 V depuis plus de 20 minutes.',
        ar: 'يتجاوز الجهد 250 V منذ أكثر من 20 دقيقة.',
      },
      {
        weight: 0.47,
        en: 'Local solar export is high at the same time.',
        fr: "L'injection solaire locale est élevée au même moment.",
        ar: 'حقن الطاقة الشمسية المحلي مرتفع في الوقت نفسه.',
      },
      {
        weight: 0.25,
        en: 'Similar readings were seen on this line last month.',
        fr: 'Des relevés similaires ont été observés sur cette ligne le mois dernier.',
        ar: 'سُجلت قراءات مماثلة على هذا الخط في الشهر الماضي.',
      },
    ],
    recommendation: {
      en: 'Review transformer tap settings remotely before sending a crew.',
      fr: "Vérifier à distance le réglage des prises du transformateur avant d'envoyer une équipe.",
      ar: 'مراجعة إعدادات مآخذ المحوّل عن بعد قبل إيفاد فريق.',
    },
    proposedAction: 'remote_reconfiguration',
  },
  consumption_spike: {
    headline: { en: 'Unusual consumption spike at {place}', fr: 'Pic de consommation inhabituel à {place}', ar: 'ذروة استهلاك غير معتادة في {place}' },
    explanation: {
      en: 'Whole-house consumption is far above this household’s usual pattern for this time. It may be legitimate, but it matches patterns seen before wiring faults.',
      fr: 'La consommation globale du foyer est bien au-dessus de son profil habituel à cette heure. Cela peut être légitime, mais correspond à des schémas observés avant des défauts de câblage.',
      ar: 'استهلاك المنزل الإجمالي أعلى بكثير من نمطه المعتاد في هذا الوقت. قد يكون ذلك مشروعا، لكنه يطابق أنماطا سُجلت قبل أعطال في التمديدات الكهربائية.',
    },
    factors: [
      {
        weight: 0.86,
        en: 'Consumption is more than 3× this household’s usual level for this hour.',
        fr: 'La consommation dépasse 3 fois le niveau habituel de ce foyer pour cette heure.',
        ar: 'يتجاوز الاستهلاك 3 أضعاف المستوى المعتاد لهذا المنزل في هذه الساعة.',
      },
      {
        weight: 0.49,
        en: 'The high level has continued through the night, when usage normally drops.',
        fr: 'Le niveau élevé se poursuit la nuit, alors que la consommation baisse normalement.',
        ar: 'يستمر المستوى المرتفع طوال الليل، في حين ينخفض الاستهلاك عادة.',
      },
      {
        weight: 0.31,
        en: 'Weather does not explain the increase (mild temperatures).',
        fr: "La météo n'explique pas la hausse (températures douces).",
        ar: 'لا تفسر الأحوال الجوية هذه الزيادة (درجات حرارة معتدلة).',
      },
    ],
    recommendation: {
      en: 'Contact the customer first; send an inspection only if they cannot explain the increase.',
      fr: "Contacter d'abord le client ; n'envoyer une inspection que s'il ne peut pas expliquer la hausse.",
      ar: 'الاتصال بالحريف أولا، وعدم إيفاد معاينة إلا إذا تعذر عليه تفسير الزيادة.',
    },
    proposedAction: 'notify_client',
  },
  reverse_flow: {
    headline: { en: 'Unexpected export pattern at {place}', fr: "Profil d'injection inattendu à {place}", ar: 'نمط حقن غير متوقع في {place}' },
    explanation: {
      en: 'This prosumer is exporting more energy than its registered solar capacity normally allows, or at unusual hours.',
      fr: "Ce producteur injecte plus d'énergie que sa capacité solaire déclarée ne le permet normalement, ou à des heures inhabituelles.",
      ar: 'يحقن هذا المنتج في الشبكة طاقة أكبر مما تسمح به عادة قدرته الشمسية المصرح بها، أو في أوقات غير معتادة.',
    },
    factors: [
      {
        weight: 0.79,
        en: 'Export peaked above the registered installation size.',
        fr: "L'injection a dépassé la puissance déclarée de l'installation.",
        ar: 'بلغ الحقن ذروة تتجاوز قدرة التركيب المصرح بها.',
      },
      {
        weight: 0.44,
        en: 'Export continued after sunset for about 30 minutes.',
        fr: "L'injection s'est poursuivie environ 30 minutes après le coucher du soleil.",
        ar: 'استمر الحقن نحو 30 دقيقة بعد غروب الشمس.',
      },
      {
        weight: 0.21,
        en: 'Meter clock appears to be offset from the network time.',
        fr: "L'horloge du compteur semble décalée par rapport à l'heure du réseau.",
        ar: 'يبدو أن ساعة العدّاد غير متزامنة مع توقيت الشبكة.',
      },
    ],
    recommendation: {
      en: 'Keep monitoring and schedule a meter configuration check.',
      fr: 'Poursuivre la surveillance et planifier une vérification de la configuration du compteur.',
      ar: 'مواصلة المراقبة وبرمجة فحص لإعدادات العدّاد.',
    },
    proposedAction: 'monitor',
  },
  meter_tamper_suspected: {
    headline: { en: 'Possible meter interference at {place}', fr: 'Possible manipulation du compteur à {place}', ar: 'تدخل محتمل في العدّاد في {place}' },
    explanation: {
      en: 'The meter reported a cover-open event and readings dropped sharply afterwards. This needs a human check before any conclusion is drawn.',
      fr: "Le compteur a signalé une ouverture du capot et les relevés ont fortement baissé ensuite. Une vérification humaine est nécessaire avant toute conclusion.",
      ar: 'أبلغ العدّاد عن فتح الغطاء وانخفضت القراءات بشدة بعد ذلك. ويلزم تدقيق بشري قبل استخلاص أي استنتاج.',
    },
    factors: [
      {
        weight: 0.81,
        en: 'A cover-open alarm was raised by the meter.',
        fr: 'Une alarme d’ouverture du capot a été émise par le compteur.',
        ar: 'أطلق العدّاد إنذارا بفتح الغطاء.',
      },
      {
        weight: 0.55,
        en: 'Recorded consumption fell by about 70% right after the alarm.',
        fr: "La consommation enregistrée a chuté d'environ 70 % juste après l'alarme.",
        ar: 'انخفض الاستهلاك المسجل بنحو 70% مباشرة بعد الإنذار.',
      },
      {
        weight: 0.27,
        en: 'Neighbouring homes show no similar drop.',
        fr: 'Les foyers voisins ne montrent pas de baisse similaire.',
        ar: 'لا تُظهر المنازل المجاورة انخفاضا مماثلا.',
      },
    ],
    recommendation: {
      en: 'Send an inspector to check the meter seal.',
      fr: 'Envoyer un agent vérifier le scellé du compteur.',
      ar: 'إيفاد عون لفحص ختم العدّاد.',
    },
    proposedAction: 'dispatch_inspection',
  },
  communication_loss: {
    headline: { en: 'Meter not reporting at {place}', fr: 'Compteur muet à {place}', ar: 'عدّاد لا يرسل قراءات في {place}' },
    explanation: {
      en: 'The meter has stopped sending readings while the supply appears normal. This is usually a communication problem rather than a power problem.',
      fr: "Le compteur n'envoie plus de relevés alors que l'alimentation semble normale. Il s'agit généralement d'un problème de communication plutôt que d'électricité.",
      ar: 'توقف العدّاد عن إرسال القراءات بينما تبدو التغذية عادية. وهذا عادة مشكل اتصال وليس مشكل كهرباء.',
    },
    factors: [
      {
        weight: 0.77,
        en: 'No readings received for more than 6 hours.',
        fr: 'Aucun relevé reçu depuis plus de 6 heures.',
        ar: 'لم تصل أي قراءات منذ أكثر من 6 ساعات.',
      },
      {
        weight: 0.42,
        en: 'Neighbouring meters on the same line are reporting normally.',
        fr: 'Les compteurs voisins sur la même ligne remontent normalement.',
        ar: 'العدّادات المجاورة على الخط نفسه ترسل قراءاتها بشكل عادي.',
      },
      {
        weight: 0.18,
        en: 'This meter had brief communication gaps last week.',
        fr: 'Ce compteur a connu de brèves coupures de communication la semaine dernière.',
        ar: 'شهد هذا العدّاد انقطاعات قصيرة في الاتصال الأسبوع الماضي.',
      },
    ],
    recommendation: {
      en: 'Try a remote reset of the communication module.',
      fr: 'Tenter une réinitialisation à distance du module de communication.',
      ar: 'محاولة إعادة تشغيل وحدة الاتصال عن بعد.',
    },
    proposedAction: 'remote_reconfiguration',
  },
  safety_hazard: {
    headline: { en: 'Customer-reported safety hazard at {place}', fr: 'Danger signalé par le client à {place}', ar: 'خطر على السلامة أبلغ عنه الحريف في {place}' },
    explanation: {
      en: 'The customer described a potential safety hazard. Safety reports are always ranked at the top of the queue until a person has reviewed them.',
      fr: "Le client a décrit un danger potentiel. Les signalements de sécurité sont toujours placés en tête de file jusqu'à leur examen par une personne.",
      ar: 'وصف الحريف خطرا محتملا على السلامة. وتوضع بلاغات السلامة دائما في أعلى قائمة الانتظار إلى أن يراجعها شخص.',
    },
    factors: [
      {
        weight: 0.9,
        en: 'The report is categorised as a safety hazard.',
        fr: 'Le signalement est classé comme danger pour la sécurité.',
        ar: 'صُنّف البلاغ على أنه خطر على السلامة.',
      },
      {
        weight: 0.5,
        en: 'Safety reports have a high rate of confirmed field issues.',
        fr: 'Les signalements de sécurité aboutissent souvent à un problème confirmé sur le terrain.',
        ar: 'غالبا ما تنتهي بلاغات السلامة إلى مشكل مؤكد في الميدان.',
      },
      {
        weight: 0.3,
        en: 'The meter readings alone cannot rule out a local fault.',
        fr: "Les relevés du compteur seuls ne permettent pas d'écarter un défaut local.",
        ar: 'لا تكفي قراءات العدّاد وحدها لاستبعاد عطل محلي.',
      },
    ],
    recommendation: {
      en: 'Dispatch a field inspection as a priority.',
      fr: 'Envoyer une inspection terrain en priorité.',
      ar: 'إيفاد معاينة ميدانية على سبيل الأولوية.',
    },
    proposedAction: 'dispatch_inspection',
  },
  reported_issue: {
    headline: { en: 'Customer-reported issue at {place}', fr: 'Problème signalé par le client à {place}', ar: 'مشكل أبلغ عنه الحريف في {place}' },
    explanation: {
      en: 'The customer reported a problem. The meter data available for this home was reviewed to estimate how urgent it is.',
      fr: "Le client a signalé un problème. Les données de compteur disponibles pour ce foyer ont été examinées pour estimer son urgence.",
      ar: 'أبلغ الحريف عن مشكل. وقد روجعت بيانات العدّاد المتوفرة لهذا المنزل لتقدير درجة استعجاله.',
    },
    factors: [
      {
        weight: 0.7,
        en: 'Priority mainly reflects the type of problem reported.',
        fr: 'La priorité reflète surtout le type de problème signalé.',
        ar: 'تعكس الأولوية أساسا نوع المشكل المبلغ عنه.',
      },
      {
        weight: 0.45,
        en: 'The urgency stated by the customer was taken into account.',
        fr: "L'urgence indiquée par le client a été prise en compte.",
        ar: 'أُخذت في الاعتبار درجة الاستعجال التي حددها الحريف.',
      },
      {
        weight: 0.2,
        en: 'Recent meter readings for this home look broadly normal.',
        fr: 'Les relevés récents du compteur de ce foyer semblent globalement normaux.',
        ar: 'تبدو القراءات الأخيرة لعدّاد هذا المنزل عادية في مجملها.',
      },
    ],
    recommendation: {
      en: 'Review the description and contact the customer if more detail is needed.',
      fr: 'Examiner la description et contacter le client si des précisions sont nécessaires.',
      ar: 'مراجعة الوصف والاتصال بالحريف إذا لزمت تفاصيل إضافية.',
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
    ar: text.ar.replaceAll('{place}', readablePlace(place, 'المنزل')),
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
    text: { en: factor.en, fr: factor.fr, ar: factor.ar },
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
    title: { en: 'Transformer overload during heatwave', fr: 'Surcharge de transformateur pendant une canicule', ar: 'حمل زائد على محوّل أثناء موجة حر' },
    locationName: 'El Menzah 6',
    daysAgo: 131,
    outcome: { en: 'Load rebalanced across two feeders', fr: 'Charge rééquilibrée sur deux départs', ar: 'إعادة توازن الحمل بين خطّين' },
    resolutionMinutes: 95,
  },
  {
    id: 'CASE-0877',
    types: ['overload'],
    title: { en: 'Evening overload on residential line', fr: 'Surcharge en soirée sur une ligne résidentielle', ar: 'حمل زائد مساءً على خط سكني' },
    locationName: 'Ennasr 2',
    daysAgo: 162,
    outcome: { en: 'Transformer upgraded', fr: 'Transformateur remplacé par un modèle plus puissant', ar: 'تعويض المحوّل بمحوّل أقوى' },
    resolutionMinutes: 240,
  },
  {
    id: 'CASE-1004',
    types: ['outage'],
    title: { en: 'Feeder trip after cable fault', fr: 'Déclenchement du départ après un défaut de câble', ar: 'فصل الخط بعد عطل في الكابل' },
    locationName: 'La Soukra',
    daysAgo: 47,
    outcome: { en: 'Damaged cable section replaced', fr: 'Tronçon de câble endommagé remplacé', ar: 'استبدال مقطع الكابل التالف' },
    resolutionMinutes: 180,
  },
  {
    id: 'CASE-0968',
    types: ['outage', 'safety_hazard'],
    title: { en: 'Storm damage to overhead line', fr: 'Ligne aérienne endommagée par une tempête', ar: 'أضرار عاصفة على خط هوائي' },
    locationName: 'Hammam Sousse',
    daysAgo: 88,
    outcome: { en: 'Line repaired, supply restored', fr: 'Ligne réparée, alimentation rétablie', ar: 'إصلاح الخط وإعادة التغذية' },
    resolutionMinutes: 310,
  },
  {
    id: 'CASE-0991',
    types: ['voltage_sag', 'voltage_swell'],
    title: { en: 'Loose neutral at junction box', fr: 'Neutre desserré dans un coffret', ar: 'حيادي مرتخٍ في علبة توصيل' },
    locationName: 'Mutuelleville',
    daysAgo: 64,
    outcome: { en: 'Connection tightened on site', fr: 'Connexion resserrée sur place', ar: 'إحكام الوصلة في عين المكان' },
    resolutionMinutes: 70,
  },
  {
    id: 'CASE-0935',
    types: ['voltage_sag'],
    title: { en: 'Low voltage at end of long line', fr: 'Tension basse en bout de ligne longue', ar: 'جهد منخفض في نهاية خط طويل' },
    locationName: 'Sahloul 4',
    daysAgo: 119,
    outcome: { en: 'Tap setting adjusted', fr: 'Réglage de prise ajusté', ar: 'تعديل إعداد المأخذ' },
    resolutionMinutes: 55,
  },
  {
    id: 'CASE-1021',
    types: ['reverse_flow', 'voltage_swell'],
    title: { en: 'Inverter misconfiguration at prosumer', fr: "Onduleur mal configuré chez un producteur", ar: 'ضبط خاطئ للمحوّل العاكس لدى منتج' },
    locationName: 'Les Berges du Lac',
    daysAgo: 29,
    outcome: { en: 'Installer corrected export limit', fr: "L'installateur a corrigé la limite d'injection", ar: 'صحح المركّب حد الحقن' },
    resolutionMinutes: 1440,
  },
  {
    id: 'CASE-0950',
    types: ['meter_tamper_suspected'],
    title: { en: 'Broken meter seal after renovation', fr: 'Scellé de compteur rompu après des travaux', ar: 'ختم عدّاد مكسور بعد أشغال' },
    locationName: 'Kalaa Kebira',
    daysAgo: 102,
    outcome: { en: 'Seal replaced, no fraud found', fr: 'Scellé remplacé, aucune fraude constatée', ar: 'استبدال الختم دون ثبوت أي تحايل' },
    resolutionMinutes: 120,
  },
  {
    id: 'CASE-0899',
    types: ['meter_tamper_suspected', 'consumption_spike'],
    title: { en: 'Bypass detected on meter', fr: 'Dérivation détectée sur un compteur', ar: 'رصد توصيلة التفافية على عدّاد' },
    locationName: 'Ezzahra',
    daysAgo: 148,
    outcome: { en: 'Meter replaced, case escalated', fr: 'Compteur remplacé, dossier transmis', ar: 'استبدال العدّاد وإحالة الملف' },
    resolutionMinutes: 200,
  },
  {
    id: 'CASE-1012',
    types: ['communication_loss', 'reported_issue'],
    title: { en: 'Meter modem failure', fr: 'Panne du modem de compteur', ar: 'عطل في مودم العدّاد' },
    locationName: 'Ariana Ville',
    daysAgo: 36,
    outcome: { en: 'Remote reset restored reporting', fr: 'Une réinitialisation à distance a rétabli les relevés', ar: 'أعادت إعادة التشغيل عن بعد إرسال القراءات' },
    resolutionMinutes: 15,
  },
  {
    id: 'CASE-0943',
    types: ['safety_hazard', 'reported_issue'],
    title: { en: 'Burning smell reported near meter', fr: 'Odeur de brûlé signalée près du compteur', ar: 'الإبلاغ عن رائحة حرق قرب العدّاد' },
    locationName: 'El Manar 2',
    daysAgo: 77,
    outcome: { en: 'Overheated terminal replaced', fr: 'Borne surchauffée remplacée', ar: 'استبدال طرف توصيل مفرط السخونة' },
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
    ar: 'تقييم نافذة قياس العدّاد والخط بواسطة كاشف الشذوذ.',
  },
  confidence_calibration: {
    en: 'Raw score calibrated against historical outcomes for this anomaly type.',
    fr: "Score brut calibré à partir des résultats historiques pour ce type d'anomalie.",
    ar: 'معايرة النتيجة الخام استنادا إلى النتائج السابقة لهذا النوع من الشذوذ.',
  },
  evidence: {
    en: 'Retrieved similar resolved cases and topology context from the graph.',
    fr: 'Cas similaires résolus et contexte topologique récupérés depuis le graphe.',
    ar: 'استرجاع الحالات المماثلة المحلولة وسياق الطوبولوجيا من الرسم البياني.',
  },
  narrator: {
    en: 'Generated plain-language explanation and recommendation (EN/FR).',
    fr: 'Explication et recommandation en langage clair générées (EN/FR).',
    ar: 'توليد شرح وتوصية بلغة واضحة (EN/FR/AR).',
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
    name: { en: 'Transformer overload — Ennasr', fr: 'Surcharge transformateur — Ennasr', ar: 'حمل زائد على محوّل — Ennasr' },
    description: {
      en: 'Four homes on one transformer exceed rated load during the evening peak.',
      fr: 'Quatre foyers sur un même transformateur dépassent la charge nominale pendant la pointe du soir.',
      ar: 'أربعة منازل على محوّل واحد تتجاوز الحمل الاسمي أثناء ذروة المساء.',
    },
    targetNodeId: 'nb_ennasr',
    resultingState: 'ai_anomaly',
    anomalyType: 'overload',
    expectedPriority: 'high',
    affectedHouseIds: ['house_09', 'house_10', 'house_13', 'house_14'],
  },
  {
    id: 'feeder_outage',
    name: { en: 'Feeder outage — La Marsa', fr: 'Coupure de départ — La Marsa', ar: 'انقطاع خط — La Marsa' },
    description: {
      en: 'A feeder trips and four homes lose supply at once.',
      fr: "Un départ déclenche et quatre foyers perdent l'alimentation en même temps.",
      ar: 'يفصل خط وتفقد أربعة منازل التغذية في آن واحد.',
    },
    targetNodeId: 'nb_la_marsa',
    resultingState: 'power_off',
    anomalyType: 'outage',
    expectedPriority: 'critical',
    affectedHouseIds: ['house_33', 'house_34', 'house_35', 'house_37'],
  },
  {
    id: 'voltage_sag',
    name: { en: 'Voltage sag — Sahloul', fr: 'Creux de tension — Sahloul', ar: 'هبوط جهد — Sahloul' },
    description: {
      en: 'Three homes report sustained low voltage.',
      fr: 'Trois foyers présentent une tension basse persistante.',
      ar: 'ثلاثة منازل تسجل جهدا منخفضا مستمرا.',
    },
    targetNodeId: 'nb_sahloul',
    resultingState: 'ai_anomaly',
    anomalyType: 'voltage_sag',
    expectedPriority: 'medium',
    affectedHouseIds: ['house_49', 'house_50', 'house_53'],
  },
  {
    id: 'prosumer_reverse_flow',
    name: { en: 'Unexpected export — Les Berges du Lac', fr: 'Injection inattendue — Les Berges du Lac', ar: 'حقن غير متوقع — Les Berges du Lac' },
    description: {
      en: 'A prosumer exports above its registered capacity.',
      fr: 'Un producteur injecte au-delà de sa capacité déclarée.',
      ar: 'منتج يحقن في الشبكة فوق قدرته المصرح بها.',
    },
    targetNodeId: 'house_47',
    resultingState: 'ai_anomaly',
    anomalyType: 'reverse_flow',
    expectedPriority: 'low',
    affectedHouseIds: ['house_47'],
  },
  {
    id: 'meter_tamper_suspected',
    name: { en: 'Meter interference — Khezama', fr: 'Manipulation de compteur — Khezama', ar: 'تدخل في عدّاد — Khezama' },
    description: {
      en: 'A meter raises a cover-open alarm followed by a sharp drop in readings.',
      fr: "Un compteur signale l'ouverture du capot suivie d'une forte baisse des relevés.",
      ar: 'يطلق عدّاد إنذارا بفتح الغطاء يتبعه انخفاض حاد في القراءات.',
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
