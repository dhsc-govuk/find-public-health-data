export {
  type AreaFilters,
  type AreaLevelRow,
  type AreaParentRow,
  type AreaRow,
  ENGLAND_CODE,
} from './area-level-repository.ts';
export { type AreaSummary, listAreasByType, NEIGHBOUR_MODEL } from './area-repository.ts';
export type { CatalogueEntry, CatalogueSelection } from './catalogue-repository.ts';
export {
  closeDb,
  createDb,
  createDbFromClient,
  createDbFromTransaction,
  createPostgresClient,
  type Database,
  type DatabaseReader,
  type DbConnection,
  pingDb,
  type Schema,
  type SqlClient,
  type Transaction,
} from './client.ts';
export {
  type AgeRangeFilter,
  DATA_FILTER_COLUMNS,
  type DataFilter,
  type DataFilterColumn,
  type DataQuery,
  type DataRowRecord,
} from './data-repository.ts';
export { dimensionKey } from './dimension-key.ts';
export type {
  PublicDimensionTypeRow,
  PublicDimensionValueRow,
} from './dimension-repository.ts';
export { entraTokenPassword } from './entra-token.ts';
export {
  checkDbLogin,
  type DbLogin,
  type DbLoginSource,
  dbAuthEnvFields,
  dbEnvFields,
  resolveDbLogin,
  resolveDbTls,
} from './env.ts';
export { dimensionKeyOrder, dimensionKeyRank, headlineOrder } from './headline-order.ts';
export {
  getIndicatorObservations,
  type IndicatorAreaData,
  type IndicatorObservation,
} from './indicator-observation-repository.ts';
export {
  completeIndicatorDetail,
  type FoundIndicatorDetail,
  getIndicatorDetailById,
  type IndicatorDataValue,
  type IndicatorDetail,
  type IndicatorFacets,
  type IndicatorProviderSource,
  type IndicatorSearchFilters,
  type IndicatorSearchResult,
  type IndicatorSearchRow,
  type IndicatorSource,
  listIndicatorFacets,
  listPublishedIndicators,
  type PublishedIndicator,
  resolveIndicatorIdBySlug,
  resolvePublishedIndicatorId,
  searchIndicators,
} from './indicator-repository.ts';
export type {
  IndicatorClassification,
  TopicSummaryForIndicator,
} from './indicator-topic-repository.ts';
export { escapeLike } from './like-pattern.ts';
export { observationRangeSql, observationSegmentSql } from './observation-range-sql.ts';
export {
  cumulativePeriodsFor,
  observationPeriodSql,
  periodLengthSql,
  trendSummarySql,
} from './observation-series-sql.ts';
export type { GroupRows } from './reference-repository.ts';
export {
  type AreaRepository,
  createRepositories,
  createRepositoriesOn,
  type IndicatorRepository,
  type ReferenceRepository,
  type Repositories,
  type RunRead,
  type TopicRepository,
} from './repositories.ts';
export { createVersionedViews, publishedViews, type ViewSet } from './schema/published.ts';
export * as schema from './schema.ts';
export { getTopicBySlug, listTopics, type Topic } from './topic-repository.ts';
