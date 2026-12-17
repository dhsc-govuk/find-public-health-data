import { z } from '@fphd/config/zod';
import type {
  AreaLevelRow,
  DataFilter,
  DataFilterColumn,
  DataQuery,
  DataRowRecord,
  Repositories,
} from '@fphd/db';
import { SLUG_PATTERN } from '@fphd/utils/slug';
import type { Request, Response } from 'express';
import { Router } from 'express';

import { areaQuery, parentsOf, toAreaRef } from './areas.ts';
import { endOf, partialDateParam, startOf, startsAfter } from './dates.ts';
import { isLonger } from './durations.ts';
import { GROUP_PARAMS, type GroupParam, groupQueryShape } from './groups.ts';
import {
  csvLines,
  type Format,
  listItems,
  listParam,
  negotiate,
  notModified,
  parseQuery,
  sendInvalid,
} from './http.ts';
import { groupSelection, hasGroupFilters } from './indicators.ts';
import { snakeCase, snakeKeys } from './names.ts';

/** The CSV columns of `/v0/data`, which are `DataRow`'s properties in the spec, in order. */
export const DATA_COLUMNS = [
  'indicator.shortId',
  'indicator.slug',
  'indicator.name',
  'area.code',
  'area.name',
  'area.type',
  'area.validFrom',
  'area.validTo',
  'fromDate',
  'toDate',
  'cumulative',
  'sex',
  'age',
  'ageFrom',
  'ageUnder',
  'deprivation',
  'deprivationGroups',
  'deprivationScheme',
  'ethnicity',
  'ethnicityScheme',
  'socioeconomicGroup',
  'socioeconomicGroupScheme',
  'religion',
  'religionScheme',
  'sexuality',
  'sexualityScheme',
  'category1Type',
  'category1',
  'value',
  'lowerCi95',
  'upperCi95',
  'lowerCi998',
  'upperCi998',
  'count',
  'numerator',
  'denominator',
  'note',
  'benchmark.code',
  'comparedToBenchmark',
] as const;

// Four digits at most, so that adding the largest to a date stays within Postgres's range.
const DURATION = /^P(\d{1,4})([YMWD])$/;
const DIMENSION_LIST = /^([a-z0-9]+(-[a-z0-9]+)*)?(,([a-z0-9]+(-[a-z0-9]+)*)?)*$/;
const DEPRIVATION_LIST = /^(10|[1-9])?(,(10|[1-9])?)*$/;
const INCLUDES = ['parents', 'siblings', 'statistical-neighbours'] as const;

const dimensionParam = z
  .string()
  .regex(DIMENSION_LIST, 'must be slugs separated by commas')
  .optional();

// The dimension columns `/v0/data` filters on, by their query parameter.
const FILTER_PARAMS: readonly DataFilterColumn[] = [
  'sex',
  'age',
  'deprivation',
  'deprivationScheme',
  'ethnicity',
  'ethnicityScheme',
  'socioeconomicGroup',
  'socioeconomicGroupScheme',
  'religion',
  'religionScheme',
  'sexuality',
  'sexualityScheme',
  'category1Type',
  'category1',
];

const dataQueryShape = {
  indicator: listParam(/^\d{1,9}$/, 'indicator short ids of up to nine digits'),
  ...groupQueryShape,
  ...areaQuery,
  include: listParam(new RegExp(`^(${INCLUDES.join('|')})$`), `one of ${INCLUDES.join(', ')}`),
  from: partialDateParam('2020 or 2020-04'),
  to: partialDateParam('2022 or 2022-03'),
  latest: z
    .string()
    .regex(/^[1-9]\d{0,5}$/, 'must be a whole number from 1 to 999999')
    .optional(),
  benchmark: z.string().regex(SLUG_PATTERN, 'must be england or an area type').optional(),
  ...Object.fromEntries(FILTER_PARAMS.map((name) => [name, dimensionParam])),
  deprivation: z
    .string()
    .regex(DEPRIVATION_LIST, 'must be groups from 1 to 10 separated by commas')
    .optional(),
  deprivationGroups: z.enum(['5', '10']).optional(),
  ageFrom: z
    .string()
    .regex(DURATION, 'must be a duration of up to four digits, such as P50Y')
    .optional(),
  ageUnder: z
    .string()
    .regex(DURATION, 'must be a duration of up to four digits, such as P70Y')
    .optional(),
} as const;

type DataQueryParams = Partial<
  Record<keyof typeof dataQueryShape | DataFilterColumn | GroupParam, string>
>;

function filterOf(value: string): DataFilter {
  const items = value.split(',');
  return { values: items.filter((item) => item !== ''), empty: items.includes('') };
}

/** Whether a row's value is better, worse or similar to its benchmark's, as Fingertips judges. */
export function comparedToBenchmark(row: DataRowRecord): string | null {
  if (row.benchmarkCode === null || row.benchmarkCode === row.areaCode) return null;
  if (row.value === null || row.benchmarkValue === null) return 'not-compared';

  const method = row.comparatorMethod?.toLowerCase() ?? '';
  if (method === 'no comparison') return 'not-compared';
  const byIntervals = method.includes('confidence intervals overlapping');
  // A method naming only 99.8% compares at 99.8%; otherwise 95%.
  const at998 = method.includes('99.8') && !method.includes('95');
  const lower = at998 ? row.lowerCi998 : row.lowerCi95;
  const upper = at998 ? row.upperCi998 : row.upperCi95;
  const benchmark = row.benchmarkValue;

  if (row.polarity === 'higher-is-better' || row.polarity === 'lower-is-better') {
    if (!byIntervals || lower === null || upper === null) return 'not-compared';
    if (lower > benchmark) return row.polarity === 'higher-is-better' ? 'better' : 'worse';
    if (upper < benchmark) return row.polarity === 'lower-is-better' ? 'better' : 'worse';
    return 'similar';
  }
  if (row.polarity !== 'no-polarity') return 'not-compared';
  if (byIntervals) {
    if (lower === null || upper === null) return 'not-compared';
    return lower > benchmark ? 'higher' : upper < benchmark ? 'lower' : 'similar';
  }
  return row.value === benchmark ? 'similar' : row.value < benchmark ? 'lower' : 'higher';
}

/** A row as the spec's `DataRow` shapes it. */
function toDataRow(row: DataRowRecord) {
  return {
    indicator: { shortId: row.shortId, slug: row.indicatorSlug, name: row.indicatorName },
    area: toAreaRef({
      code: row.areaCode,
      name: row.areaName,
      level: row.areaLevel,
      validFrom: row.areaValidFrom,
      validTo: row.areaValidTo,
    }),
    fromDate: row.fromDate,
    toDate: row.toDate,
    cumulative: row.cumulative,
    sex: row.sex,
    age: row.age,
    ageFrom: row.ageFrom,
    ageUnder: row.ageUnder,
    deprivation: row.deprivation,
    deprivationGroups: row.deprivationGroups,
    deprivationScheme: row.deprivationScheme,
    ethnicity: row.ethnicity,
    ethnicityScheme: row.ethnicityScheme,
    socioeconomicGroup: row.socioeconomicGroup,
    socioeconomicGroupScheme: row.socioeconomicGroupScheme,
    religion: row.religion,
    religionScheme: row.religionScheme,
    sexuality: row.sexuality,
    sexualityScheme: row.sexualityScheme,
    category1Type: row.category1Type,
    category1: row.category1,
    value: row.value,
    lowerCi95: row.lowerCi95,
    upperCi95: row.upperCi95,
    lowerCi998: row.lowerCi998,
    upperCi998: row.upperCi998,
    count: row.count,
    numerator: row.numerator,
    denominator: row.denominator,
    note: row.note,
    benchmark: { code: row.benchmarkCode },
    comparedToBenchmark: comparedToBenchmark(row),
  };
}

/** The request's query string, or empty. */
function queryString(request: Request): string {
  const index = request.originalUrl.indexOf('?');
  return index === -1 ? '' : request.originalUrl.slice(index);
}

/**
 * The catalogue narrowed by the request's indicator list and group filters, so it holds every
 * indicator in the response. It is built from the request alone, since the `Link` header goes
 * before any rows.
 */
function catalogueLink(params: DataQueryParams): string {
  const search = new URLSearchParams();
  if (params.indicator !== undefined) search.set('short_id', params.indicator);
  for (const param of GROUP_PARAMS) {
    const value = params[param];
    if (value !== undefined) search.set(snakeCase(param), value);
  }
  const query = search.toString().replaceAll('%2C', ',');
  return query === '' ? '/v0/indicators' : `/v0/indicators?${query}`;
}

/** The CSVW document first, then the catalogue, as the spec's `Link` header lists them. */
function describedBy(request: Request, params: DataQueryParams): string {
  return [
    `</v0/data/metadata${queryString(request)}>; rel="describedby"; type="application/csvm+json"`,
    `<${catalogueLink(params)}>; rel="describedby"; type="application/json"`,
  ].join(', ');
}

/**
 * Narrows the query to the indicators in the groups asked for. With no group filters, the query
 * keeps the indicators it named, or every indicator.
 */
async function withGroups(
  { indicators, reference }: Repositories,
  params: DataQueryParams,
  query: DataQuery,
): Promise<DataQuery> {
  if (!hasGroupFilters(params)) return query;
  const shortIds = await indicators.findCatalogueShortIds({
    ...(await groupSelection(params, reference)),
    ...(query.shortIds === undefined ? {} : { shortIds: query.shortIds }),
  });
  return { ...query, shortIds };
}

/**
 * The query parsed and checked, or undefined after sending 400. Parameters that can't be used
 * together are refused rather than guessed at.
 */
async function parseDataQuery(
  request: Request,
  response: Response,
  areas: Repositories['areas'],
): Promise<{ params: DataQueryParams; query: DataQuery; levels: AreaLevelRow[] } | undefined> {
  const params = parseQuery(request, response, dataQueryShape) as DataQueryParams | undefined;
  if (params === undefined) return undefined;

  const invalid: { name: string; reason: string }[] = [];
  if (params.area !== undefined && params.areaType !== undefined) {
    invalid.push({ name: 'areaType', reason: 'cannot be used with area' });
  }
  if (params.latest !== undefined && params.from !== undefined) {
    invalid.push({ name: 'from', reason: 'cannot be used with latest' });
  }
  for (const name of ['parent', 'boundaries'] as const) {
    if (params[name] !== undefined && params.areaType === undefined) {
      invalid.push({ name, reason: 'needs area_type' });
    }
  }
  if (params.include !== undefined && params.area === undefined) {
    invalid.push({ name: 'include', reason: 'needs area' });
  }
  // Requests that can't match anything are refused rather than answered with nothing.
  if (params.from !== undefined && params.to !== undefined && startsAfter(params.from, params.to)) {
    invalid.push({ name: 'from', reason: 'must not be later than to' });
  }
  if (
    params.ageFrom !== undefined &&
    params.ageUnder !== undefined &&
    !isLonger(params.ageUnder, params.ageFrom)
  ) {
    invalid.push({ name: 'ageUnder', reason: 'must be longer than age_from' });
  }
  const groups = params.deprivationGroups === undefined ? 10 : Number(params.deprivationGroups);
  if (listItems(params.deprivation)?.some((group) => Number(group) > groups)) {
    invalid.push({ name: 'deprivation', reason: `must be groups from 1 to ${groups}` });
  }
  const levels = await areas.listLevels();
  const levelSlugs = new Set(levels.map(({ slug }) => slug));
  if (params.areaType !== undefined && !levelSlugs.has(params.areaType)) {
    invalid.push({ name: 'areaType', reason: 'no area type has that slug' });
  }
  const benchmark = params.benchmark ?? 'england';
  if (benchmark !== 'england' && !levelSlugs.has(benchmark)) {
    invalid.push({ name: 'benchmark', reason: 'must be england or an area type' });
  }
  if (invalid.length > 0) {
    sendInvalid(response, invalid);
    return undefined;
  }

  const codes = listItems(params.area);
  const query: DataQuery = {
    areas:
      codes !== undefined
        ? { kind: 'codes', codes }
        : params.areaType !== undefined
          ? {
              kind: 'level',
              level: params.areaType,
              ...(params.parent === undefined ? {} : { parent: params.parent }),
              ...(params.boundaries === undefined
                ? {}
                : { boundaries: startOf(params.boundaries) }),
            }
          : { kind: 'all' },
    benchmark,
    filters: Object.fromEntries(
      FILTER_PARAMS.flatMap((name) => {
        const value = params[name];
        return value === undefined ? [] : [[name, filterOf(value)]];
      }),
    ),
  };
  const shortIds = listItems(params.indicator);
  if (shortIds !== undefined) query.shortIds = shortIds.map(Number);
  if (params.from !== undefined) query.from = startOf(params.from);
  if (params.to !== undefined) query.to = endOf(params.to);
  if (params.latest !== undefined) query.latest = Number(params.latest);
  if (params.deprivationGroups !== undefined)
    query.deprivationGroups = Number(params.deprivationGroups);
  if (params.ageFrom !== undefined || params.ageUnder !== undefined) {
    query.ageRange = {
      ...(params.ageFrom === undefined ? {} : { from: params.ageFrom }),
      ...(params.ageUnder === undefined ? {} : { under: params.ageUnder }),
    };
  }
  return { params, query, levels };
}

/** The codes asked for, with the parents, neighbours or siblings `include` adds. */
async function withIncluded(
  areas: Repositories['areas'],
  levels: readonly AreaLevelRow[],
  params: DataQueryParams,
  query: DataQuery,
): Promise<DataQuery> {
  const include = listItems(params.include) ?? [];
  if (query.areas.kind !== 'codes' || include.length === 0) return query;
  const all = new Set(query.areas.codes);

  const found = await areas.find({ codes: query.areas.codes });
  const parentsByCode = await parentsOf(areas, found, levels);
  if (include.includes('parents')) {
    for (const parents of parentsByCode.values()) {
      for (const parent of parents) all.add(parent.code);
    }
  }
  if (include.includes('statistical-neighbours')) {
    for (const { neighbours } of await areas.listNeighbours(found.map(({ code }) => code))) {
      for (const neighbour of neighbours) all.add(neighbour);
    }
  }
  if (include.includes('siblings')) {
    // One read for each level, however many parents its areas have.
    const parentsByLevel = new Map<string, Set<string>>();
    for (const area of found) {
      const parentLevels = levels.find(({ slug }) => slug === area.level)?.parentLevels ?? [];
      const parent = (parentsByCode.get(area.code) ?? []).find(
        ({ type }) => type === parentLevels[0],
      );
      if (parent === undefined) continue;
      const codes = parentsByLevel.get(area.level) ?? new Set<string>();
      parentsByLevel.set(area.level, codes.add(parent.code));
    }
    const on = new Date().toISOString().slice(0, 10);
    const siblings = await Promise.all(
      [...parentsByLevel].map(([level, codes]) => areas.find({ level, parent: [...codes], on })),
    );
    for (const sibling of siblings.flat()) all.add(sibling.code);
  }
  return { ...query, areas: { kind: 'codes', codes: [...all] } };
}

/**
 * Writes the rows as they arrive. The query sorts every matching row before it returns the first
 * batch, so the status is sent only once that batch is in, and a failed or timed-out query still
 * gets a problem response. After that, a slow client holds back the reads, and a client that goes
 * away stops them, which closes the cursor.
 */
async function streamRows(
  response: Response,
  format: Format,
  batches: AsyncIterable<DataRowRecord[]>,
): Promise<void> {
  // A client that left while the route read what it needed before streaming never starts the
  // query, as the cursor opens on the first read.
  if (response.destroyed) return;
  const iterator = batches[Symbol.asyncIterator]();
  let closed = false;
  // Set while a write waits for the response to take more, and called once it can or the client
  // has gone.
  let resumeWriting: (() => void) | undefined;
  const resume = () => {
    const waiting = resumeWriting;
    resumeWriting = undefined;
    waiting?.();
  };
  // One 'drain' listener for the whole response, added before the first write. Response
  // compression moves 'drain' listeners onto its compressor, where `off` can't remove them, so a
  // listener added and removed for each wait would pile up there.
  response.on('drain', resume);
  response.on('close', () => {
    closed = true;
    resume();
  });
  let next = await iterator.next();
  // A client that left while the query ran gets nothing, and the cursor closes now.
  if (closed) {
    if (!next.done) await iterator.return?.();
    return;
  }
  const write = async (chunk: string) => {
    if (response.write(chunk) || closed) return;
    await new Promise<void>((resolve) => {
      resumeWriting = resolve;
    });
  };
  let rows = 0;
  const chunkOf = (batch: DataRowRecord[]) =>
    format === 'csv'
      ? csvLines(DATA_COLUMNS, batch.map(toDataRow), false)
      : batch
          .map((row) => `${rows++ === 0 ? '' : ','}${JSON.stringify(snakeKeys(toDataRow(row)))}`)
          .join('');
  try {
    response.type(format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json');
    await write(format === 'csv' ? csvLines(DATA_COLUMNS, [], true) : '{"data":[');
    while (!next.done && !closed) {
      await write(chunkOf(next.value));
      if (!closed) next = await iterator.next();
    }
    if (closed) return;
    response.end(format === 'csv' ? '' : ']}');
  } catch (error) {
    // The status line is already sent, so the only way to say the response is incomplete is
    // to cut it off. The error still reaches the request's log line.
    (response as Response & { err?: Error }).err =
      error instanceof Error ? error : new Error(String(error));
    response.destroy(error instanceof Error ? error : undefined);
  } finally {
    if (!next.done) await iterator.return?.();
  }
}

export function dataRouter(repositories: Repositories): Router {
  const router = Router();

  router.get('/v0/data', async (request, response) => {
    const parsed = await parseDataQuery(request, response, repositories.areas);
    if (parsed === undefined) return;
    const format = negotiate(request, response, ['csv', 'json']);
    if (format === undefined) return;
    if (notModified(request, response, await repositories.reference.dataVersion(), format)) return;

    response.set('Link', describedBy(request, parsed.params));
    const query = await withIncluded(
      repositories.areas,
      parsed.levels,
      parsed.params,
      await withGroups(repositories, parsed.params, parsed.query),
    );
    await streamRows(response, format, repositories.data.stream(query));
  });

  router.get('/v0/data/metadata', async (request, response) => {
    const parsed = await parseDataQuery(request, response, repositories.areas);
    if (parsed === undefined) return;
    if (notModified(request, response, await repositories.reference.dataVersion(), 'json')) return;

    response.type('application/csvm+json').json({
      '@context': 'http://www.w3.org/ns/csvw',
      url: `/v0/data${queryString(request)}`,
      'dc:title': 'Find Public Health Data',
      'dc:license': 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
      'rdfs:seeAlso': catalogueLink(parsed.params),
      tableSchema: {
        columns: DATA_COLUMNS.map((column) => ({
          name: snakeCase(column),
          titles: snakeCase(column),
          datatype: datatypeOf(column),
        })),
      },
    });
  });

  return router;
}

const NUMBER_COLUMNS = new Set([
  'indicator.shortId',
  'deprivation',
  'deprivationGroups',
  'value',
  'lowerCi95',
  'upperCi95',
  'lowerCi998',
  'upperCi998',
  'count',
  'numerator',
  'denominator',
]);
const DATE_COLUMNS = new Set(['area.validFrom', 'area.validTo', 'fromDate', 'toDate']);

function datatypeOf(column: string): string {
  if (NUMBER_COLUMNS.has(column)) return 'number';
  if (DATE_COLUMNS.has(column)) return 'date';
  if (column === 'ageFrom' || column === 'ageUnder') return 'duration';
  if (column === 'cumulative') return 'boolean';
  return 'string';
}
