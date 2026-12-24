import { z } from '@fphd/config';
import {
  type IndicatorTopicFile,
  parseIndicatorTopicFile,
} from '@fphd/db-operations/data-migration-contract';

const indicatorSchema = z.object({
  fingertipsId: z.number().int().positive(),
  status: z.string(),
  measureType: z.string().nullable(),
  programmes: z.array(z.string()),
  lifeStage: z.string().nullable(),
  placements: z.array(z.object({ topic: z.string(), subtopic: z.string() })),
});

const sourceSchema = z.object({
  indicators: z.array(indicatorSchema),
  overrides: z
    .array(indicatorSchema.extend({ reason: z.string().min(1), reviewRequired: z.boolean() }))
    .default([]),
});

interface Topic {
  id: string;
  title: string;
}
interface Subtopic {
  id: string;
  topicId: string;
  title: string;
}
interface Classification {
  id: string;
  dimension: string;
  name: string;
}

/** The workbook's topic names that the service's topic list has renamed since. */
const TOPIC_NAMES: Readonly<Record<string, string>> = {
  'Heart and kidney disease': 'Heart, kidney and cardiovascular-related diseases',
};

/**
 * The workbook's subtopics, as "Topic > Subtopic", that the service's lists have renamed,
 * merged into another subtopic or removed since. A subtopic mapped to null is placed at topic
 * level, because the service's topic has no subtopics. Any other subtopic keeps its name.
 */
const SUBTOPIC_NAMES: Readonly<Record<string, string | null>> = {
  'Mortality and life expectancy > Life expectancy and healthy life expectancy': 'Life expectancy',
  'Mortality and life expectancy > All-cause and winter mortality': 'All-cause mortality',
  'Cancer > Cervical cancer': 'Other cancers',
  'Muscles, bones and joints > Living with MSK conditions': null,
  'Muscles, bones and joints > Arthritis and joint problems': null,
  'Muscles, bones and joints > Back pain': null,
  'Muscles, bones and joints > Osteoporosis and fractures': null,
  'Stopping the spread of infection > Healthcare-associated infections':
    'Other infections and antibiotic use',
  'Stopping the spread of infection > Antibiotic use and resistance':
    'Other infections and antibiotic use',
  'Stopping the spread of infection > Infection prevention and control':
    'Other infections and antibiotic use',
  'Stopping the spread of infection > Other infections': 'Other infections and antibiotic use',
  'Heart and kidney disease > All cardiovascular disease': 'Other cardiovascular disease',
  'Breathing and respiratory disease > COPD': 'Chronic obstructive pulmonary disease (COPD)',
  'What shapes our health > Food security': 'Access to affordable, safe and nutritious food',
  'Fairness in health and vulnerable groups > Disability, long-term conditions and mental health':
    'Disability and long-term conditions',
};

/**
 * The workbook's subtopics, as "Topic > Subtopic", that became topics of their own in tagging
 * framework v3. Each is placed at the new topic's level, because none of them has subtopics.
 */
const SUBTOPICS_MADE_TOPICS: Readonly<Record<string, string>> = {
  'Mortality and life expectancy > Place of death and end of life care':
    'Palliative and end of life care',
  'Health behaviours > Smoking and vaping': 'Smoking and vaping',
  'Health behaviours > Alcohol': 'Alcohol',
  'Health behaviours > Drugs and substance misuse': 'Drugs and substance misuse',
  'Health behaviours > Diet, weight and obesity': 'Diet, weight, obesity and physical activity',
  'Health behaviours > Physical activity': 'Diet, weight, obesity and physical activity',
  'Health behaviours > Gambling': 'Gambling',
};

/**
 * The workbook's topics and subtopics that tagging framework v3 removed without a single
 * successor. Each placement under one of them is replaced, indicator by indicator, from the
 * replacements file (data/taxonomy-v3-placements.json).
 */
const REPLACED_TOPICS: ReadonlySet<string> = new Set(['Mental health and wellbeing']);
const REPLACED_SUBTOPICS: ReadonlySet<string> = new Set([
  'Breathing and respiratory disease > All respiratory disease',
  'Liver disease > All liver disease',
]);

/**
 * The workbook's subtopics that tagging framework v3 removed in favour of their topic: every
 * placement under one goes to the topic with no subtopic, so it needs no entry in the
 * replacements file. The framework moved All cancers to Cancer on 25 November 2026.
 */
const SUBTOPICS_FOLDED_INTO_TOPICS: ReadonlySet<string> = new Set(['Cancer > All cancers']);

const replacementsSchema = z.object({
  placements: z.array(
    z.object({
      fingertipsId: z.number().int().positive(),
      placement: z.string(),
      replacements: z
        .array(z.object({ topic: z.string(), subtopic: z.string().nullable() }))
        .min(1),
    }),
  ),
});

/**
 * The workbook's tags, as "dimension: name", that the service's lists have renamed or dropped
 * since. A tag mapped to null is dropped, because the service offers nothing like it: only the
 * Public Health Outcomes Framework is among the frameworks the service offers.
 */
const TAG_NAMES: Readonly<Record<string, string | null>> = {
  'indicator_type: Screening': 'Screening or testing',
  'framework: Public Health Outcomes Framework': 'Public Health Outcomes Framework (PHOF)',
  'framework: Quality and Outcomes Framework': null,
  'framework: National Child Measurement Programme': null,
  'framework: NHS Health Check': null,
  'framework: National Immunisation Programme': null,
  'framework: NHS Screening Programme': null,
  'framework: Stop smoking services': null,
  'framework: Healthy Child Programme': null,
  'framework: Child poverty strategy': null,
  'framework: TB Action Plan': null,
  'framework: Marmot indicators': null,
  'framework: MSF respiratory (suggested)': null,
  'framework: MSF dementia and frailty (suggested)': null,
  'framework: MSF palliative and end of life care (suggested)': null,
  'framework: MSF sepsis (suggested)': null,
  'framework: MSF cardiovascular (suggested)': null,
  'life_stage: Children': 'Children (0 to 15 years old)',
  'life_stage: Young people': 'Young people (16 to 24 years old)',
  'life_stage: Working-age adults': 'Working-age adults (16 to 64 years old)',
  'life_stage: Older people': 'Older people (65 years old and over)',
};

/** The service's name for a workbook name, null for one it drops, or the name unchanged. */
function renamed(names: Readonly<Record<string, string | null>>, key: string, name: string) {
  return Object.hasOwn(names, key) ? (names[key] ?? null) : name;
}

/** Whether tagging framework v3 retired the workbook placement `key`, "Topic > Subtopic". */
function isReplaced(topic: string, key: string): boolean {
  return REPLACED_TOPICS.has(topic) || REPLACED_SUBTOPICS.has(key);
}

/** A placement on the service's lists; a null subtopic places the indicator at topic level. */
interface Placement {
  topic: string;
  subtopic: string | null;
}

/** The replacements file's placements, by "fingertipsId:Topic > Subtopic". */
type Replacements = ReadonlyMap<string, readonly Placement[]>;

/**
 * The service placements one workbook placement becomes, through the name maps, the folded
 * subtopics or the replacements file. `chosen` marks a folded subtopic or a replacement, whose
 * topic-level placement under a topic with subtopics is a deliberate "No sub-topic" rather than a
 * gap in the maps.
 */
function servicePlacements(
  fingertipsId: number,
  placement: { topic: string; subtopic: string },
  replacements: Replacements,
): { placements: readonly Placement[]; chosen: boolean } {
  const key = `${placement.topic} > ${placement.subtopic}`;
  if (isReplaced(placement.topic, key)) {
    const replacement = replacements.get(`${fingertipsId}:${key}`);
    if (!replacement)
      throw new Error(`No replacement for taxonomy placement: ${fingertipsId}: ${key}`);
    return { placements: replacement, chosen: true };
  }
  if (SUBTOPICS_FOLDED_INTO_TOPICS.has(key)) {
    const topic = TOPIC_NAMES[placement.topic] ?? placement.topic;
    return { placements: [{ topic, subtopic: null }], chosen: true };
  }
  const topic = SUBTOPICS_MADE_TOPICS[key];
  if (topic) return { placements: [{ topic, subtopic: null }], chosen: false };
  const subtopic = renamed(SUBTOPIC_NAMES, key, placement.subtopic);
  return {
    placements: [
      {
        topic: TOPIC_NAMES[placement.topic] ?? placement.topic,
        subtopic: subtopic === placement.topic ? null : subtopic,
      },
    ],
    chosen: false,
  };
}

/**
 * Reads the replacements file, refusing an entry for a placement the workbook does not make or
 * one tagging framework v3 kept, which would never be applied.
 */
function parseReplacements(
  value: unknown,
  indicators: readonly z.infer<typeof indicatorSchema>[],
): Replacements {
  const made = new Map(
    indicators.flatMap(({ fingertipsId, placements }) =>
      placements.map(({ topic, subtopic }) => [`${fingertipsId}:${topic} > ${subtopic}`, topic]),
    ),
  );
  const replacements = new Map<string, readonly Placement[]>();
  for (const entry of replacementsSchema.parse(value).placements) {
    const key = `${entry.fingertipsId}:${entry.placement}`;
    const topic = made.get(key);
    if (topic === undefined)
      throw new Error(`Replacement for a placement the workbook lacks: ${key}`);
    if (SUBTOPICS_FOLDED_INTO_TOPICS.has(entry.placement))
      throw new Error(`Replacement for a placement that goes to its topic alone: ${key}`);
    if (!isReplaced(topic, entry.placement))
      throw new Error(`Replacement for a placement tagging framework v3 kept: ${key}`);
    if (replacements.has(key)) throw new Error(`Duplicate replacement: ${key}`);
    replacements.set(key, entry.replacements);
  }
  return replacements;
}

/**
 * Translates explicit workbook placements onto the service's topics, subtopics and tags, through
 * the name maps above and, for the topics and subtopics tagging framework v3 removed, the
 * replacements file; names and profiles never supply inferred links. A placement under a topic
 * that has subtopics must name one of them, unless a replacement places it at topic level.
 */
export function taxonomyRelationships(
  value: unknown,
  replacementsFile: unknown,
  topics: readonly Topic[],
  subtopics: readonly Subtopic[],
  classifications: readonly Classification[],
  selection?: readonly number[],
): IndicatorTopicFile {
  const source = sourceSchema.parse(value);
  // TODO: Confirm indicator 276's provisional placement in taxonomy-v2.json before launch.
  const indicators = [...source.indicators, ...source.overrides];
  const sourceById = new Map(indicators.map((indicator) => [indicator.fingertipsId, indicator]));
  if (sourceById.size !== indicators.length)
    throw new Error('Taxonomy contains duplicate indicator ids');
  const replacements = parseReplacements(replacementsFile, indicators);
  const selected = selection ?? indicators.map(({ fingertipsId }) => fingertipsId);
  if (new Set(selected).size !== selected.length)
    throw new Error('Taxonomy selection contains duplicate indicator ids');
  const missing = selected.filter((id) => !sourceById.has(id));
  if (missing.length)
    throw new Error(`Indicators absent from the in-scope taxonomy: ${missing.join(', ')}`);
  const topicByTitle = new Map(topics.map((topic) => [topic.title, topic.id]));
  const subtopicByTitle = new Map(
    subtopics.map((subtopic) => [`${subtopic.topicId}:${subtopic.title}`, subtopic.id]),
  );
  const topicsWithSubtopics = new Set(subtopics.map(({ topicId }) => topicId));
  const classificationByName = new Map(
    classifications.map((classification) => [
      `${classification.dimension}:${classification.name}`,
      classification.id,
    ]),
  );
  const file: IndicatorTopicFile = {
    indicators: [...selected].sort((a, b) => a - b),
    areaContextIndicators: [],
    indicatorTopics: [],
    indicatorSubtopics: [],
    indicatorClassifications: [],
    indicatorDataUpdatedAt: {},
  };
  for (const fingertipsId of file.indicators) {
    const indicator = sourceById.get(fingertipsId);
    if (!indicator) throw new Error(`Unknown taxonomy indicator: ${fingertipsId}`);
    const context = indicator.status.startsWith('Not tagged: area context');
    if (context) {
      if (
        indicator.placements.length ||
        indicator.measureType ||
        indicator.programmes.length ||
        indicator.lifeStage
      )
        throw new Error(`Area-context indicator has assignments: ${fingertipsId}`);
      file.areaContextIndicators.push(fingertipsId);
      continue;
    }
    const topicIds = new Set<string>();
    const subtopicIds = new Map<string, string>();
    for (const placement of indicator.placements) {
      const mapped = servicePlacements(fingertipsId, placement, replacements);
      for (const { topic, subtopic } of mapped.placements) {
        const topicId = topicByTitle.get(topic);
        const from = `${placement.topic} > ${placement.subtopic}`;
        if (!topicId) throw new Error(`Unknown taxonomy topic: ${topic} (from ${from})`);
        topicIds.add(topicId);
        const subtopicId =
          subtopic === null ? undefined : subtopicByTitle.get(`${topicId}:${subtopic}`);
        if (subtopicId) subtopicIds.set(subtopicId, topicId);
        else if (subtopic !== null)
          throw new Error(`Unknown taxonomy subtopic: ${topic} > ${subtopic} (from ${from})`);
        else if (topicsWithSubtopics.has(topicId) && !mapped.chosen)
          throw new Error(`Taxonomy topic needs a subtopic: ${fingertipsId}: ${topic}`);
      }
    }
    for (const topicId of topicIds) file.indicatorTopics.push({ fingertipsId, topicId });
    for (const [subtopicId, topicId] of subtopicIds)
      file.indicatorSubtopics.push({ fingertipsId, topicId, subtopicId });
    const tags = [
      ...(indicator.measureType ? [['indicator_type', indicator.measureType]] : []),
      ...indicator.programmes.map((name) => ['framework', name]),
      ...(indicator.lifeStage
        ? indicator.lifeStage.split('; ').map((name) => ['life_stage', name])
        : []),
    ];
    const used = new Set<string>();
    for (const [dimension, name] of tags) {
      const serviceName = renamed(TAG_NAMES, `${dimension}: ${name}`, name ?? '');
      if (serviceName === null) continue;
      const classificationId = classificationByName.get(`${dimension}:${serviceName}`);
      if (!classificationId) throw new Error(`Unknown taxonomy tag: ${dimension}: ${name}`);
      if (used.has(classificationId))
        throw new Error(`Duplicate taxonomy tag: ${fingertipsId}: ${name}`);
      used.add(classificationId);
      file.indicatorClassifications.push({ fingertipsId, classificationId });
    }
  }
  return parseIndicatorTopicFile(file);
}
