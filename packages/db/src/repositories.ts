import {
  type AreaFilters,
  type AreaLevelRow,
  type AreaParentRow,
  type AreaRow,
  findAreas,
  findLatestBoundaries,
  listAreaAncestors,
  listAreaLevels,
} from './area-level-repository.ts';
import {
  type AreaLookup,
  type AreaNeighbours,
  type AreaParent,
  type AreaSummary,
  type AreaWithParent,
  findPostcodeAreas,
  type IndicatorAreaFilters,
  listAreaNeighbours,
  listAreaParents,
  listAreasByCodes,
  listAreasByGroup,
  listAreasByGroups,
  listAreasByType,
  listDisplayGroups,
  listIndicatorAreas,
  searchAreas,
} from './area-repository.ts';
import {
  type CatalogueEntry,
  type CatalogueSelection,
  findCatalogueShortIds,
  listCatalogue,
  listCatalogueSummaries,
} from './catalogue-repository.ts';
import type { Database, DatabaseReader } from './client.ts';
import { coalescedReads } from './coalesced-reads.ts';
import { type DataQuery, type DataRowRecord, streamData } from './data-repository.ts';
import {
  listPublicDimensions,
  type PublicDimensionTypeRow,
  type PublicDimensionValueRow,
} from './dimension-repository.ts';
import { type Framework, getFrameworkBySlug, listFrameworks } from './framework-repository.ts';
import {
  getIndicatorObservations,
  getIndicatorObservationsForAreas,
  type IndicatorAreaData,
} from './indicator-observation-repository.ts';
import {
  type FoundIndicatorDetail,
  getIndicatorDetailById,
  getObservationRange,
  getObservationRangeByCategory,
  getObservationRangeByTier,
  type IndicatorDetail,
  type IndicatorFacets,
  type IndicatorSearchFilters,
  type IndicatorSearchResult,
  listIndicatorFacets,
  listPublishedIndicators,
  type ObservationRangePeriod,
  type PublishedIndicator,
  resolveIndicatorIdBySlug,
  resolvePublishedIndicatorId,
  searchIndicators,
  searchPublishedIndicators,
} from './indicator-repository.ts';
import { getPublishedIndicatorScatterData } from './indicator-scatter-repository.ts';
import { getIndicatorRankingData, getIndicatorTableData } from './indicator-table-repository.ts';
import { type IndicatorsOfInterest, listIndicatorsOfInterest } from './indicators-of-interest.ts';
import { type GroupRows, getDataVersion, listGroups } from './reference-repository.ts';
import { publishedViews, type ViewSet } from './schema/index.ts';
import { getAreaTrendSummary, getScopeTrendSummary } from './scope-trends.ts';
import {
  getTopicBySlug,
  getTopicContent,
  getTopicTrendSummary,
  listTopicHighlights,
  listTopicSubtopics,
  listTopics,
  type Topic,
  type TopicContent,
  type TopicTrendSummary,
} from './topic-repository.ts';

export interface IndicatorRepository {
  findScatterData(
    shortIds: [number, number],
    areaCodes: string[],
  ): ReturnType<typeof getPublishedIndicatorScatterData>;
  findTableData(
    shortIds: number[],
    areaCodes: string[],
    points?: 'recent' | 'latest' | 'sparkline',
  ): ReturnType<typeof getIndicatorTableData>;
  listAreas(
    indicatorId: string,
    filters?: IndicatorAreaFilters,
  ): Promise<{ displayGroup: string; areas: AreaWithParent[] }[]>;
  listPublished(): Promise<PublishedIndicator[]>;
  search(query: string, limit: number): Promise<PublishedIndicator[]>;
  /** The one place the public short id resolves to an internal id. */
  resolveId(shortId: number): Promise<string | undefined>;
  /** The same for a slug, current or superseded; the caller lower-cases it first. */
  resolveIdBySlug(slug: string): Promise<string | undefined>;
  /**
   * The detail as the views hold it. The public page shows it only once
   * `completeIndicatorDetail` finds it complete.
   */
  findDetailById(indicatorId: string): Promise<FoundIndicatorDetail | undefined>;
  findObservations(indicatorId: string, areaCode: string): Promise<IndicatorAreaData | undefined>;
  findObservationsForAreas(indicatorId: string, areaCodes: string[]): Promise<IndicatorAreaData[]>;
  findRankingData(indicatorId: string, areaCodes: string[]): Promise<IndicatorAreaData[]>;
  findObservationRange(
    indicatorId: string,
    displayGroup: string,
  ): Promise<ObservationRangePeriod[]>;
  findObservationRangeByCategory(
    indicatorId: string,
    dimensionValueId: string,
  ): Promise<ObservationRangePeriod[]>;
  findObservationRangeByTier(
    indicatorId: string,
    tier: 'upper' | 'lower',
    parentCode?: string,
  ): Promise<ObservationRangePeriod[]>;
  searchWithFilters(filters: IndicatorSearchFilters): Promise<IndicatorSearchResult>;
  listFacets(
    topicSlugs?: string[],
    frameworkSlugs?: string[],
    areaCode?: string,
  ): Promise<IndicatorFacets>;
  /** Published indicators with everything the public API's catalogue gives them. */
  listCatalogue(selection?: CatalogueSelection): Promise<CatalogueEntry[]>;
  /** Published indicators' metadata, without what the catalogue works out from their data. */
  listCatalogueSummaries(selection?: CatalogueSelection): Promise<IndicatorDetail[]>;
  /** The short ids of the published indicators a selection keeps. */
  findCatalogueShortIds(selection: CatalogueSelection): Promise<number[]>;
}

export interface AreaRepository {
  findPostcodeAreas(postcode: string): Promise<AreaLookup[]>;
  listByType(areaTypeName: string): Promise<AreaSummary[]>;
  listDisplayGroups(): Promise<string[]>;
  listByGroup(displayGroup: string, limit?: number): Promise<AreaSummary[]>;
  listByGroups(
    displayGroups: string[],
    limit?: number,
  ): Promise<{ displayGroup: string; areas: AreaSummary[] }[]>;
  listByCodes(codes: string[], includeBenchmarks?: boolean): Promise<AreaLookup[]>;
  search(query: string, limit: number): Promise<AreaLookup[]>;
  listParents(childCodes: string[], parentTypeName: string): Promise<AreaParent[]>;
  listNeighbours(codes: string[]): Promise<AreaNeighbours[]>;
  /** Trend counts across every published indicator with a value for the area. */
  trendSummary(code: string): Promise<TopicTrendSummary>;
  listIndicatorsOfInterest(code: string, tier?: 'upper' | 'lower'): Promise<IndicatorsOfInterest>;
  /** The area levels published data covers, for the public API. */
  listLevels(): Promise<AreaLevelRow[]>;
  find(filters: AreaFilters): Promise<AreaRow[]>;
  /** The latest boundaries of a level's areas with data for any of the indicators. */
  findLatestBoundaries(level: string, shortIds: readonly number[]): Promise<string | null>;
  /** Every area above each of the areas, nearest first, with England last. */
  listAncestors(codes: readonly string[]): Promise<AreaParentRow[]>;
}

/** What the public API's v0 routes read besides indicators and areas. */
export interface ReferenceRepository {
  /** The values of the groups indicators are filtered by. */
  listGroups(): Promise<GroupRows>;
  /** The dimension types published data uses, with their public names and values. */
  listDimensions(): Promise<{ types: PublicDimensionTypeRow[]; values: PublicDimensionValueRow[] }>;
  /** Changes whenever anything the public API serves changes, for its ETags. */
  dataVersion(): Promise<string>;
}

/** The rows of `/v0/data`. */
interface DataRepository {
  stream(query: DataQuery): AsyncIterable<DataRowRecord[]>;
}

export interface TopicRepository {
  list(): Promise<Topic[]>;
  findBySlug(slug: string): Promise<Topic | undefined>;
  trendSummary(slug: string, areaCode?: string): Promise<TopicTrendSummary>;
  listSubtopics(slug: string): Promise<{ slug: string; title: string }[]>;
  listHighlights(slug: string): Promise<number[]>;
  /** The topic's page content, every field null when it has none. */
  findContent(slug: string): Promise<TopicContent>;
}

interface FrameworkRepository {
  list(): Promise<Framework[]>;
  findBySlug(slug: string): Promise<Framework | undefined>;
  trendSummary(slug: string, areaCode?: string): Promise<TopicTrendSummary>;
}

/**
 * The database-backed services an app is given at startup. One prop per architectural
 * concern rather than one per feature: adding an endpoint adds a method or a repository
 * here, and no app factory or test signature changes.
 */
export interface Repositories {
  areas: AreaRepository;
  data: DataRepository;
  indicators: IndicatorRepository;
  reference: ReferenceRepository;
  topics: TopicRepository;
  frameworks: FrameworkRepository;
}

/**
 * Runs one read. The public apps run each on the database itself, and the preview runs each in a
 * transaction of its own that first chooses the version its views show.
 */
export type RunRead = <T>(read: (db: DatabaseReader) => Promise<T>) => Promise<T>;

/**
 * The repositories over `views`, each method running its reads through `run`. They share no
 * reads, so a caller whose reads depend on more than their arguments can use them as they are.
 */
export function createRepositoriesOn(
  run: RunRead,
  views: ViewSet,
  streamFrom?: Database,
): Repositories {
  return {
    areas: {
      findPostcodeAreas: (postcode) => run((db) => findPostcodeAreas(db, views, postcode)),
      listByType: (areaTypeName) => run((db) => listAreasByType(db, views, areaTypeName)),
      listDisplayGroups: () => run((db) => listDisplayGroups(db, views)),
      listByGroup: (displayGroup, limit) =>
        run((db) => listAreasByGroup(db, views, displayGroup, limit)),
      listByGroups: (displayGroups, limit) =>
        run((db) => listAreasByGroups(db, views, displayGroups, limit)),
      listByCodes: (codes, includeBenchmarks) =>
        run((db) => listAreasByCodes(db, views, codes, includeBenchmarks)),
      search: (query, limit) => run((db) => searchAreas(db, views, query, limit)),
      listParents: (childCodes, parentTypeName) =>
        run((db) => listAreaParents(db, views, childCodes, parentTypeName)),
      listNeighbours: (codes) => run((db) => listAreaNeighbours(db, views, codes)),
      trendSummary: (code) => run((db) => getAreaTrendSummary(db, views, code)),
      listIndicatorsOfInterest: (code, tier) =>
        run((db) => listIndicatorsOfInterest(db, views, code, tier)),
      listLevels: () => run((db) => listAreaLevels(db)),
      find: (filters) => run((db) => findAreas(db, filters)),
      findLatestBoundaries: (level, shortIds) =>
        run((db) => findLatestBoundaries(db, level, shortIds)),
      listAncestors: (codes) => run((db) => listAreaAncestors(db, codes)),
    },
    indicators: {
      findTableData: (shortIds, areaCodes, points) =>
        run((db) => getIndicatorTableData(db, views, shortIds, areaCodes, points)),
      listAreas: (indicatorId, filters) =>
        run((db) => listIndicatorAreas(db, views, indicatorId, filters)),
      listPublished: () => run((db) => listPublishedIndicators(db, views)),
      search: (query, limit) => run((db) => searchPublishedIndicators(db, views, query, limit)),
      resolveId: (shortId) => run((db) => resolvePublishedIndicatorId(db, views, shortId)),
      resolveIdBySlug: (slug) => run((db) => resolveIndicatorIdBySlug(db, views, slug)),
      findDetailById: (indicatorId) => run((db) => getIndicatorDetailById(db, views, indicatorId)),
      findObservations: (indicatorId, areaCode) =>
        run((db) => getIndicatorObservations(db, views, indicatorId, areaCode)),
      findObservationsForAreas: (indicatorId, areaCodes) =>
        run((db) => getIndicatorObservationsForAreas(db, views, indicatorId, areaCodes)),
      findScatterData: (shortIds, areaCodes) =>
        run((db) => getPublishedIndicatorScatterData(db, views, shortIds, areaCodes)),
      findRankingData: (indicatorId, areaCodes) =>
        run((db) => getIndicatorRankingData(db, views, indicatorId, areaCodes)),
      findObservationRange: (indicatorId, displayGroup) =>
        run((db) => getObservationRange(db, views, indicatorId, displayGroup)),
      findObservationRangeByCategory: (indicatorId, dimensionValueId) =>
        run((db) => getObservationRangeByCategory(db, views, indicatorId, dimensionValueId)),
      findObservationRangeByTier: (indicatorId, tier, parentCode) =>
        run((db) => getObservationRangeByTier(db, views, indicatorId, tier, parentCode)),
      searchWithFilters: (filters) => run((db) => searchIndicators(db, views, filters)),
      listFacets: (topicSlugs, frameworkSlugs, areaCode) =>
        run((db) => listIndicatorFacets(db, views, topicSlugs, frameworkSlugs, areaCode)),
      listCatalogue: (selection) => run((db) => listCatalogue(db, selection)),
      listCatalogueSummaries: (selection) => run((db) => listCatalogueSummaries(db, selection)),
      findCatalogueShortIds: (selection) => run((db) => findCatalogueShortIds(db, selection)),
    },
    data: {
      // A stream reads through a cursor that outlives any one read, so it needs the database
      // itself rather than `run`. The preview, which reads in short transactions, has none.
      stream: (query) => {
        if (!streamFrom) throw new Error('These repositories cannot stream data');
        return streamData(streamFrom, query);
      },
    },
    reference: {
      listGroups: () => run((db) => listGroups(db)),
      listDimensions: () => run((db) => listPublicDimensions(db)),
      dataVersion: () => run((db) => getDataVersion(db)),
    },
    frameworks: {
      list: () => run((db) => listFrameworks(db, views)),
      findBySlug: (slug) => run((db) => getFrameworkBySlug(db, views, slug)),
      trendSummary: (slug, areaCode) =>
        run((db) => getScopeTrendSummary(db, views, slug, 'framework', areaCode)),
    },
    topics: {
      list: () => run((db) => listTopics(db, views)),
      findBySlug: (slug) => run((db) => getTopicBySlug(db, views, slug)),
      trendSummary: (slug, areaCode) =>
        run((db) => getTopicTrendSummary(db, views, slug, areaCode)),
      listSubtopics: (slug) => run((db) => listTopicSubtopics(db, views, slug)),
      listHighlights: (slug) => run((db) => listTopicHighlights(db, views, slug)),
      findContent: (slug) => run((db) => getTopicContent(db, views, slug)),
    },
  };
}

export function createRepositories(db: Database): Repositories {
  const repositories = createRepositoriesOn((read) => read(db), publishedViews, db);
  // Resolving a short id or slug is a one-row index lookup, so it is never shared between
  // requests. Sharing it would make the number of statements a page costs depend on whether
  // its API requests happen to overlap.
  const { resolveId, resolveIdBySlug } = repositories.indicators;
  return {
    areas: coalescedReads(repositories.areas),
    indicators: { ...coalescedReads(repositories.indicators), resolveId, resolveIdBySlug },
    data: repositories.data,
    reference: coalescedReads(repositories.reference),
    frameworks: coalescedReads(repositories.frameworks),
    topics: coalescedReads(repositories.topics),
  };
}
