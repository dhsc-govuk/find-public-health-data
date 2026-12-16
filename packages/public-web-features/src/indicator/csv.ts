import { areaLookupListSchema, areaParentListSchema } from '@fphd/public-api-features/contract';
import { v0AreaTypeListSchema, v0IndicatorSchema } from '@fphd/public-api-features/v0/contract';
import { isOneOf } from '@fphd/utils/is-one-of';
import { isObservationPeriodType, publishedSeries } from '@fphd/utils/observation-series';
import { type ApiClient, apiPath } from '@fphd/web-server/api-client';
import { apiContext } from '@fphd/web-server/api-context';
import { pageSearch } from '@fphd/web-server/page-url';
import { type LoaderFunctionArgs, redirect } from 'react-router';
import { areaTypeLabel } from '../geography/groups.ts';
import { MAX_SELECTED_AREAS } from '../selection-limits.ts';
import { loadAreaData, loadYearOfData } from './area-data.ts';
import { benchmarkMemberships, loadBenchmarkData } from './benchmark-loader.ts';
import { isRangeBenchmark, selectedBenchmarks } from './benchmarks.ts';
import {
  availableConfidenceLevels,
  availableMeasures,
  type ConfidenceLevel,
  dimensionValues,
  filterObservations,
  indicatorAgeChoice,
  periodTypeChoice,
} from './data.ts';
import { allDataCsv, trendCsv } from './download.ts';
import type { BenchmarkGeography, IndicatorAreaData } from './loader.ts';
import {
  choosesNothing,
  englandObservations,
  noEnglandLevel,
  sexObservations,
} from './no-england.ts';
import { indicatorPageContext } from './page-context.ts';
import { ENGLAND_CODE, isIndicatorSegment, redirectStatus, requestedAreaCodes } from './paths.ts';
import { dataPlaceholder } from './placeholders.ts';
import { selectedTrendColumns, trendTableModel } from './trend.ts';
import { DISPLAY_GROUP_OF, indicatorDisplayGroups, loadIndicatorAreas } from './v0-areas.ts';
import { loadIndicatorViewCsv } from './view-csv.ts';

/**
 * Serves the indicator page's downloads server-side, so they work without scripting.
 * The link carries the page's selected areas and trend-table options.
 */
export async function loadIndicatorCsv(
  args: LoaderFunctionArgs,
  kind: 'table' | 'all-data',
): Promise<Response> {
  const { context, params, request } = args;
  const segment = params.slug;
  if (segment === undefined || !isIndicatorSegment(segment)) {
    throw new Response('Not Found', { status: 404 });
  }

  const url = new URL(request.url);
  let pickedCodes = requestedAreaCodes(url.searchParams).slice(0, MAX_SELECTED_AREAS);
  const codesToLoad = [...pickedCodes, ENGLAND_CODE];
  const api = context.get(apiContext);
  // The download shares the page's address, so it shares the page's one canonical form:
  // an old address is answered with the redirect before any data is asked for.
  const { detailSchema, links } = context.get(indicatorPageContext);
  const detail = await api.get(apiPath`/api/indicators/${segment}`, detailSchema);
  const dataFor = (codes: string[]) => loadAreaData(api, detail.shortId, codes);
  const csvPath = links.csv(detail.slug, kind);
  if (detail.slug !== segment && csvPath !== links.csv(segment, kind)) {
    throw redirect(`${csvPath}${pageSearch(url)}`, redirectStatus(segment, detail.slug));
  }
  // A preview's draft with no data to show has no downloads.
  if (dataPlaceholder(detail) !== null) throw new Response('Not Found', { status: 404 });
  if (
    kind === 'table' &&
    ['areas', 'compare', 'inequalities'].includes(url.searchParams.get('tab-indicator') ?? '')
  ) {
    return loadIndicatorViewCsv(args);
  }
  if (kind === 'all-data' && url.searchParams.get('allAreas') === 'yes') {
    // A year of periods at a time, so a large indicator's data never sits in memory at once.
    const years = await dataYears(api, detail.shortId);
    // An area of a type outside the page's display groups is labelled by its type's name.
    const typeNames = new Map<string, string>();
    const yearCsv = async (year: number, includeHeader: boolean) => {
      const { data, areaTypes } = await loadYearOfData(api, detail.shortId, year);
      const unnamed = [...new Set(areaTypes.values())].filter(
        (type) => DISPLAY_GROUP_OF[type] === undefined && !typeNames.has(type),
      );
      if (unnamed.length > 0) {
        const types = await api.get(
          `/v0/area-types?slug=${unnamed.join(',')}`,
          v0AreaTypeListSchema,
        );
        for (const { slug, name } of types) typeNames.set(slug, name);
      }
      const areaType = (code: string) => {
        const type = areaTypes.get(code) ?? '';
        return areaTypeLabel(code, DISPLAY_GROUP_OF[type] ?? typeNames.get(type));
      };
      return allDataCsv(detail, data, areaType, includeHeader);
    };
    const [firstYear, ...laterYears] = years;
    const first =
      firstYear === undefined ? allDataCsv(detail, [], () => null) : await yearCsv(firstYear, true);
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(first));
      },
      async pull(controller) {
        const year = laterYears.shift();
        if (year === undefined) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode(await yearCsv(year, false)));
      },
    });
    return new Response(stream, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${detail.shortId}-all-data.csv"`,
      },
    });
  }
  let areaData = await dataFor(codesToLoad);
  // With nothing chosen, an indicator with no England value has the page's default level.
  if (kind === 'table' && pickedCodes.length === 0) {
    const defaultCodes = await noEnglandAreaCodes(api, detail.shortId, areaData, url.searchParams);
    if (defaultCodes.length > 0) {
      pickedCodes = defaultCodes;
      areaData = await dataFor([...defaultCodes, ENGLAND_CODE]);
    }
  }

  const { shortId } = detail;

  let csv: string;
  if (kind === 'table') {
    areaData = areaData.map((area) => ({
      ...area,
      observations: publishedSeries(area.observations, detail.publishedGroupings),
    }));
    // These validations exactly mirror the controls on the rendered page. A stale or
    // hand-edited URL therefore downloads the table the user can actually see.
    const requestedPeriod = url.searchParams.get(`pt-${shortId}`);
    const { periodType } = periodTypeChoice(
      areaData,
      isObservationPeriodType(requestedPeriod) ? requestedPeriod : 'all',
    );
    const requestedSex = url.searchParams.get(`sex-${shortId}`) ?? '';
    const hasEngland = filterObservations(englandObservations(areaData), { periodType }).some(
      ({ value }) => value !== null,
    );
    const sexes = dimensionValues(sexObservations(areaData, periodType), 'Sex');
    const sex = sexes.includes(requestedSex) ? requestedSex : '';
    const shownObservations = filterObservations(
      (pickedCodes.length > 0
        ? areaData.filter(({ areaCode }) => areaCode !== ENGLAND_CODE)
        : areaData
      ).flatMap(({ observations }) => observations),
      { periodType },
    );
    const age = indicatorAgeChoice(areaData, detail.publishedGroupings, {
      age: url.searchParams.get(`age-${shortId}`) ?? '',
      sex,
      periodType,
    }).value;
    const requestedConfidence = url.searchParams.get(`ci-${shortId}`);
    const confidence: ConfidenceLevel = isOneOf(
      availableConfidenceLevels(shownObservations),
      requestedConfidence,
    )
      ? requestedConfidence
      : 'none';
    const benchmarks = selectedBenchmarks(url.searchParams, shortId).filter(
      (choice) => (pickedCodes.length || choice === 'goal') && (choice !== 'england' || hasEngland),
    );
    const columns = selectedTrendColumns(url.searchParams, shortId, [
      ...availableMeasures(shownObservations),
      ...availableConfidenceLevels(shownObservations),
    ]);
    const showRange = benchmarks.some(isRangeBenchmark) && (columns.minMax || columns.percentiles);

    const codeQuery = pickedCodes.map((code) => `areaCode=${encodeURIComponent(code)}`).join('&');
    const includeBenchmarks = benchmarks.some(
      (choice) =>
        choice.startsWith('imd') || choice.startsWith('neighbours:') || choice.startsWith('ca:'),
    );
    const [lookedUp, parents] = await Promise.all([
      pickedCodes.length > 0 &&
      (includeBenchmarks ||
        benchmarks.some((choice) => choice === 'england' || choice === 'region'))
        ? api.get(
            `/api/areas/lookup?${codeQuery}${includeBenchmarks ? '&includeBenchmarks=true' : ''}`,
            areaLookupListSchema,
          )
        : Promise.resolve([]),
      pickedCodes.length > 0 && benchmarks.includes('region')
        ? api.get(
            `/api/areas/parents?${codeQuery}&parentType=${encodeURIComponent('Regions (statistical)')}`,
            areaParentListSchema,
          )
        : Promise.resolve([]),
    ]);
    const geography: BenchmarkGeography = {
      regionByCode: {},
      levelByCode: {},
      ...benchmarkMemberships(lookedUp),
      tierByCode: Object.fromEntries(
        pickedCodes
          .filter((code) => url.searchParams.get(`tier-${code}`) === 'lower')
          .map((code) => [code, 'lower']),
      ),
    };
    for (const { code, areaType, displayGroup } of lookedUp) {
      geography.levelByCode[code] = displayGroup ?? areaType;
    }
    for (const { code, parentCode, parentName } of parents) {
      geography.regionByCode[code] = { code: parentCode, name: parentName };
    }
    const regionCodes = [...new Set(parents.map(({ parentCode }) => parentCode))];
    const regionData = regionCodes.length > 0 ? await dataFor(regionCodes) : [];
    const additional = await loadBenchmarkData(
      api,
      segment,
      benchmarks,
      geography,
      dataFor,
      [...areaData, ...regionData],
      showRange,
    );
    const narrow = (data: IndicatorAreaData) => ({
      ...data,
      observations: filterObservations(
        publishedSeries(data.observations, detail.publishedGroupings),
        { sex, age, periodType },
      ),
    });
    const model = trendTableModel({
      areaData: areaData.map(narrow),
      benchmarks,
      confidence,
      geography,
      ranges: additional.ranges,
      regionData: regionData.map(narrow),
      benchmarkData: additional.benchmarkData.map(narrow),
      goal: detail.goal,
    });
    if (url.searchParams.get('order') === 'desc') model.periods.reverse();
    csv = trendCsv(detail, model, confidence, columns);
  } else {
    const unrecognised = areaData
      .map(({ areaCode }) => areaCode)
      .filter((areaCode) => !areaTypeLabel(areaCode));
    const lookedUpGroups = new Map(
      (unrecognised.length
        ? await api.get(
            `/api/areas/lookup?${unrecognised.map((code) => `areaCode=${encodeURIComponent(code)}`).join('&')}`,
            areaLookupListSchema,
          )
        : []
      ).map(({ code, areaType, displayGroup }) => [code, displayGroup ?? areaType]),
    );
    csv = allDataCsv(detail, areaData, (areaCode) =>
      areaTypeLabel(areaCode, lookedUpGroups.get(areaCode)),
    );
  }

  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${shortId}-${kind}.csv"`,
    },
  });
}

/** The areas of the level the page opens on when the indicator has no England value, if any. */
async function noEnglandAreaCodes(
  api: ApiClient,
  shortId: number,
  areaData: IndicatorAreaData[],
  params: URLSearchParams,
): Promise<string[]> {
  const england = areaData.find(({ areaCode }) => areaCode === ENGLAND_CODE);
  const requestedPeriod = params.get(`pt-${shortId}`);
  const { periodType } = periodTypeChoice(
    areaData,
    isObservationPeriodType(requestedPeriod) ? requestedPeriod : 'all',
  );
  if (
    filterObservations(england?.observations ?? [], { periodType }).some(
      ({ value }) => value !== null,
    )
  )
    return [];
  const levels = await indicatorDisplayGroups(api, shortId);
  const level = choosesNothing(params, levels)
    ? noEnglandLevel(england, levels, periodType)
    : undefined;
  if (!level) return [];
  const groups = await loadIndicatorAreas(api, shortId, { displayGroup: level });
  return groups.flatMap(({ areas }) => areas.map(({ code }) => code)).slice(0, MAX_SELECTED_AREAS);
}

/** Every year an indicator has a period ending in, from its first to its latest. */
async function dataYears(api: ApiClient, shortId: number): Promise<number[]> {
  const { periods } = await api.get(apiPath`/v0/indicators/${String(shortId)}`, v0IndicatorSchema);
  if (periods.earliest === null || periods.latest === null) return [];
  const first = Number(periods.earliest.toDate.slice(0, 4));
  const last = Number(periods.latest.toDate.slice(0, 4));
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}
