import type { CatalogueEntry, CatalogueSelection, Repositories } from '@fphd/db';
import type { ClassificationDimension } from '@fphd/utils/classification-dimension';
import { SLUG_PATTERN, slugify } from '@fphd/utils/slug';
import { SCHEMELESS_DIMENSIONS } from '@fphd/utils/standard-dimension';
import { Router } from 'express';
import { AREA_CODE_PATTERN } from './areas.ts';
import { endOf, partialDateParam, startOf, startsAfter } from './dates.ts';
import {
  CLASSIFICATION_GROUPS,
  classificationSlug,
  GROUP_PARAMS,
  type GroupParam,
  groupQueryShape,
  subtopicSlug,
} from './groups.ts';
import {
  listItems,
  listParam,
  negotiate,
  notModified,
  parseQuery,
  searchParam,
  sendInvalid,
  sendJson,
  sendProblem,
  sendTable,
} from './http.ts';

export const INDICATOR_COLUMNS = [
  'shortId',
  'slug',
  'name',
  'valueType',
  'polarity',
  'updateFrequency',
  'updateFrequencyYears',
  'updateFrequencyText',
  'updateFrequencyReason',
  'dataUpdatedAt',
] as const;

/** The dimensions an indicator's data uses, by public slug, with their schemes and values. */
function dimensionsOf({ dimensions }: CatalogueEntry) {
  const bySlug = new Map<string, { slug: string; schemes: Set<string>; values: Set<string> }>();
  for (const { standardDimension, typeSlug, valueSlug } of dimensions) {
    const slug = standardDimension ?? typeSlug;
    if (slug === null) continue;
    const entry = bySlug.get(slug) ?? { slug, schemes: new Set(), values: new Set() };
    bySlug.set(slug, entry);
    if (standardDimension !== null && !SCHEMELESS_DIMENSIONS.includes(standardDimension)) {
      if (typeSlug !== null) entry.schemes.add(typeSlug);
    }
    entry.values.add(valueSlug);
  }
  return [...bySlug.values()].map(({ slug, schemes, values }) => ({
    slug,
    schemes: [...schemes].sort(),
    values: [...values].sort(),
  }));
}

/** An indicator's slugs in each group, by the parameter that filters on the group. */
function groupsOf(entry: CatalogueEntry): Record<GroupParam, string[]> {
  const { detail } = entry;
  const classifications = (dimension: ClassificationDimension) =>
    detail.classifications
      .filter((row) => row.dimension === dimension)
      .map((row) => classificationSlug(row.dimension, row.slug));
  return {
    topic: detail.topics.flatMap(({ slug, subtopics = [] }) => [
      slug,
      ...subtopics.map((subtopic) => subtopicSlug(slug, subtopic.slug)),
    ]),
    indicatorType: classifications(CLASSIFICATION_GROUPS.indicatorType),
    lifeStage: classifications(CLASSIFICATION_GROUPS.lifeStage),
    riskFactor: classifications(CLASSIFICATION_GROUPS.riskFactor),
    breakdownAvailable: dimensionsOf(entry).map(({ slug }) => slug),
    framework: classifications(CLASSIFICATION_GROUPS.framework),
    valueType: [slugify(detail.valueType)],
    source: detail.dataSource === null ? [] : [slugify(detail.dataSource.name)],
  };
}

/**
 * Whether an indicator matches the group parameters given: any of the values within each, and
 * every parameter given.
 */
export function matchesGroups(
  entry: CatalogueEntry,
  params: Partial<Record<GroupParam, string | undefined>>,
): boolean {
  const groups = groupsOf(entry);
  return GROUP_PARAMS.every((param) => {
    const wanted = listItems(params[param]);
    return wanted === undefined || wanted.some((slug) => groups[param].includes(slug));
  });
}

/** Whether any group parameter was given. */
export function hasGroupFilters(params: Partial<Record<GroupParam, string | undefined>>): boolean {
  return GROUP_PARAMS.some((param) => params[param] !== undefined);
}

function summaryOf({ detail }: CatalogueEntry) {
  return {
    shortId: detail.shortId,
    slug: detail.slug,
    name: detail.name,
    valueType: slugify(detail.valueType),
    polarity: detail.polarity,
    updateFrequency: detail.updateFrequency,
    updateFrequencyYears: detail.updateFrequencyYears,
    updateFrequencyText: detail.updateFrequencyText,
    updateFrequencyReason: detail.updateFrequencyReason,
    dataUpdatedAt: detail.dataUpdatedAt,
  };
}

/** A day of the year as `--MM-DD`, or null if either part is missing. */
function monthDay(day: number | null, month: number | null): string | null {
  if (day === null || month === null) return null;
  return `--${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The answers about counts, values and time periods, as the spec shapes them. */
function answersOf({ answers }: CatalogueEntry) {
  return {
    counts:
      answers.countMeasure === null
        ? null
        : {
            measure: answers.countMeasure,
            measureDetail: answers.countMeasureDetail,
            isEstimate: answers.countIsEstimate,
          },
    values: {
      measure: answers.valueMeasure,
      measureDetail: answers.valueMeasureDetail,
      sameAsCount: answers.valueSameAsCount,
      ratePer: answers.ratePer,
      rateObject: answers.rateObject,
      rateObjectDetail: answers.rateObjectDetail,
      gapObject: answers.gapObject,
      gapObjectDetail: answers.gapObjectDetail,
      ratioFormat: answers.ratioFormat,
    },
    timePeriods: {
      kinds: answers.timePeriods ?? [],
      multipleYears:
        answers.multipleYearsCount === null || answers.multipleYearsYearType === null
          ? null
          : {
              years: answers.multipleYearsCount,
              yearType: answers.multipleYearsYearType,
              yearEnd: monthDay(answers.multipleYearsEndDay, answers.multipleYearsEndMonth),
            },
      singleYears:
        answers.yearType === null
          ? null
          : {
              yearType: answers.yearType,
              yearEnd: monthDay(answers.yearEndDay, answers.yearEndMonth),
            },
      dateRange:
        answers.dateRangeStartDay === null
          ? null
          : {
              start: monthDay(answers.dateRangeStartDay, answers.dateRangeStartMonth),
              end: monthDay(answers.dateRangeEndDay, answers.dateRangeEndMonth),
            },
      rollingFrequency: answers.rollingFrequency,
      cumulative: answers.valuesCumulative,
    },
  };
}

function policyGoalsOf({ goals }: CatalogueEntry) {
  return goals.map((goal) => ({
    lower: { value: goal.lowerValue, comparison: goal.lowerComparison },
    upper:
      goal.upperValue === null || goal.upperComparison === null
        ? null
        : { value: goal.upperValue, comparison: goal.upperComparison },
    polarity: goal.polarity,
    policyDetail: goal.policyDetail,
  }));
}

/** An indicator's metadata, as the spec's `IndicatorDetail` shapes it. */
export function toIndicatorDetail(entry: CatalogueEntry) {
  const { detail } = entry;
  const groups = groupsOf(entry);
  return {
    ...summaryOf(entry),
    firstPublishedAt: detail.firstPublishedAt,
    lastPublishedAt: detail.lastPublishedAt,
    definition: detail.definition,
    rationale: detail.rationale,
    methodology: detail.methodology,
    numeratorDefinition: detail.numeratorDefinition,
    denominatorDefinition: detail.denominatorDefinition,
    caveats: detail.caveats,
    notes: detail.notes,
    ...answersOf(entry),
    policyGoals: policyGoalsOf(entry),
    numeratorDisclosureControl: detail.numeratorDisclosureControl,
    denominatorDisclosureControl: detail.denominatorDisclosureControl,
    dataSource: detail.dataSource && {
      slug: slugify(detail.dataSource.name),
      ...detail.dataSource,
    },
    dataValues: detail.dataValues.map(({ definition, disclosureControl, sources }) => ({
      definition,
      disclosureControl,
      sources,
    })),
    numeratorSources: detail.numeratorSources,
    denominatorSources: detail.denominatorSources,
    ciMethod: detail.ciMethod,
    comparatorMethod: detail.comparatorMethod,
    topics: groups.topic,
    indicatorTypes: groups.indicatorType,
    lifeStages: groups.lifeStage,
    riskFactors: groups.riskFactor,
    breakdownsAvailable: groups.breakdownAvailable,
    frameworks: groups.framework,
    areaTypes: entry.levels,
    periods: entry.periods,
    dimensions: dimensionsOf(entry),
    valueNotes: entry.notes,
  };
}

/** More than the catalogue holds, so a search returns every match. */
const SEARCH_LIMIT = 100_000;

/**
 * The indicators that match search text, each with its place in the results, best first. The
 * matching and ranking are the search page's, which the spec leaves unpublished so they can
 * improve.
 */
async function searchRanks(
  indicators: Repositories['indicators'],
  q: string,
): Promise<Map<number, number>> {
  const { indicators: rows } = await indicators.searchWithFilters({
    query: q,
    topics: [],
    indicatorTypes: [],
    lifeStages: [],
    frameworks: [],
    populations: [],
    inequalities: [],
    displayGroups: [],
    areaCodes: [],
    sources: [],
    valueTypes: [],
    yearTypes: [],
    limit: SEARCH_LIMIT,
  });
  return new Map(rows.map(({ shortId }, index) => [shortId, index]));
}

export function indicatorsRouter(
  indicators: Repositories['indicators'],
  reference: Repositories['reference'],
): Router {
  const router = Router();

  router.get('/v0/indicators', async (request, response) => {
    const query = parseQuery(request, response, {
      q: searchParam(),
      shortId: listParam(/^\d{1,9}$/, 'indicator short ids'),
      ...groupQueryShape,
      areaType: listParam(SLUG_PATTERN, 'area type slugs'),
      area: listParam(AREA_CODE_PATTERN, 'area codes'),
      from: partialDateParam('2020 or 2020-04'),
      to: partialDateParam('2022 or 2022-03'),
      updatedSince: partialDateParam('2026-01'),
    });
    if (query === undefined) return;
    if (query.from !== undefined && query.to !== undefined && startsAfter(query.from, query.to)) {
      sendInvalid(response, [{ name: 'from', reason: 'must not be later than to' }]);
      return;
    }
    const format = negotiate(request, response, ['csv', 'json']);
    if (format === undefined) return;
    if (notModified(request, response, await reference.dataVersion(), format)) return;

    const shortIds = listItems(query.shortId)?.map(Number);
    const ranks = query.q === undefined ? undefined : await searchRanks(indicators, query.q);
    const areaTypes = listItems(query.areaType);
    const areaCodes = listItems(query.area);
    const updatedSince = query.updatedSince === undefined ? undefined : startOf(query.updatedSince);
    const selection: CatalogueSelection = {
      ...(shortIds === undefined ? {} : { shortIds }),
      ...(areaCodes === undefined ? {} : { areaCodes }),
      ...(query.from === undefined && query.to === undefined
        ? {}
        : {
            periodsEnding: {
              ...(query.from === undefined ? {} : { from: startOf(query.from) }),
              ...(query.to === undefined ? {} : { to: endOf(query.to) }),
            },
          }),
    };
    const entries = (await indicators.listCatalogue(selection))
      .filter(
        (entry) =>
          (ranks === undefined || ranks.has(entry.detail.shortId)) &&
          matchesGroups(entry, query) &&
          (areaTypes === undefined || entry.levels.some(({ slug }) => areaTypes.includes(slug))) &&
          (updatedSince === undefined ||
            (entry.detail.dataUpdatedAt !== null &&
              entry.detail.dataUpdatedAt.slice(0, 10) >= updatedSince)),
      )
      .sort(
        (a, b) =>
          (ranks === undefined
            ? 0
            : (ranks.get(a.detail.shortId) ?? 0) - (ranks.get(b.detail.shortId) ?? 0)) ||
          a.detail.name.localeCompare(b.detail.name) ||
          a.detail.shortId - b.detail.shortId,
      );

    // JSON gives each indicator's whole metadata; CSV, a summary row.
    sendTable(
      response,
      format,
      INDICATOR_COLUMNS,
      format === 'json' ? entries.map(toIndicatorDetail) : entries.map(summaryOf),
    );
  });

  router.get('/v0/indicators/:indicator', async (request, response) => {
    if (parseQuery(request, response, {}) === undefined) return;
    const format = negotiate(request, response, ['json']);
    if (format === undefined) return;
    if (notModified(request, response, await reference.dataVersion(), format)) return;

    const identifier = request.params.indicator;
    const id = /^\d{1,9}$/.test(identifier)
      ? await indicators.resolveId(Number(identifier))
      : SLUG_PATTERN.test(identifier.toLowerCase())
        ? await indicators.resolveIdBySlug(identifier.toLowerCase())
        : undefined;
    const [entry] = id === undefined ? [] : await indicators.listCatalogue({ ids: [id] });
    if (!entry) {
      sendProblem(response, 404, 'not_found', `No indicator has the identifier '${identifier}'.`);
      return;
    }
    sendJson(response, toIndicatorDetail(entry));
  });

  return router;
}
