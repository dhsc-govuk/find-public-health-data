import { createPostgresClient } from '@fphd/db';
import {
  API_ROLES,
  analyzeReadModels,
  applyDataMigration,
  assertCoreDataPresent,
  assertMigratable,
  assertResetAllowed,
  assertSeedingAllowed,
  bootstrapEntraPrincipals,
  bootstrapRoles,
  compareMigrations,
  createOwnerGroup,
  type DatabaseRole,
  type EntraPrincipal,
  explainIndicatorReadModels,
  importCoreData as importCoreDataFromFiles,
  READ_MODEL_TABLES,
  type ReadModelRebuildEvent,
  readAppliedMigrations,
  readLocalMigrations,
  readOwnSessions,
  readRunningStatements,
  readTableStats,
  rebuildReadModels as rebuildReadModelsFromCanonical,
  rebuildReadModelTables,
  resetDatabase,
  SEED_TABLES,
  SEEDED_TABLES,
  seedDummyTables,
  seedPublishedTables,
  terminateSession,
} from '@fphd/db-operations';

import type { Logger } from '@fphd/logger';

import type { CommandContext } from './commands.ts';
import { downloadDataMigration } from './data-migration-package.ts';
import type { Config } from './load-config.ts';
import { downloadPublishedSnapshot } from './published-snapshot.ts';

const IMPORTED_TABLES = [
  ...SEEDED_TABLES,
  'indicator_version_topic',
  'indicator_version_subtopic',
  'indicator_version_classification',
] as const;

/**
 * The role names are fixed — the APIs connect as `public_api` and `internal_api`, and only
 * the passwords are injected — so this maps the two optional config values onto them. It
 * refuses rather than bootstrapping half the pair and reporting success.
 */
export function rolesToBootstrap(roles: Config['roles']): DatabaseRole[] {
  const required = [
    {
      name: API_ROLES.publicApi,
      variable: 'PUBLIC_API_PASSWORD',
      password: roles.publicApiPassword,
    },
    {
      name: API_ROLES.internalApi,
      variable: 'INTERNAL_API_PASSWORD',
      password: roles.internalApiPassword,
    },
  ];

  const missing = required.filter((role) => role.password === undefined);
  if (missing.length > 0) {
    throw new Error(
      `db bootstrap needs ${missing.map((role) => role.variable).join(' and ')} in the environment`,
    );
  }

  return required.flatMap(({ name, password }) =>
    password === undefined ? [] : [{ name, password }],
  );
}

/**
 * Under DB_AUTH=entra, the Entra principal to create for each app's managed identity, with the role
 * it joins. Like `rolesToBootstrap`, it throws naming every missing variable unless all three
 * principals are configured, rather than bootstrapping some of them and reporting success. The
 * internal worker has a managed identity of its own, and its principal joins `internal_api` as the
 * internal API's does.
 */
export function principalsToBootstrap(roles: Config['roles']): EntraPrincipal[] {
  const required = [
    { group: API_ROLES.publicApi, prefix: 'PUBLIC_API', principal: roles.publicApiPrincipal },
    {
      group: API_ROLES.internalApi,
      prefix: 'INTERNAL_API',
      principal: roles.internalApiPrincipal,
    },
    {
      group: API_ROLES.internalApi,
      prefix: 'INTERNAL_WORKER',
      principal: roles.internalWorkerPrincipal,
    },
  ];

  const missing = required.filter((role) => role.principal === undefined);
  if (missing.length > 0) {
    const variables = missing.flatMap(({ prefix }) => [`${prefix}_DB_USER`, `${prefix}_OBJECT_ID`]);
    throw new Error(`db bootstrap needs ${variables.join(', ')} in the environment`);
  }

  return required.flatMap(({ group, principal }) =>
    principal === undefined ? [] : [{ group, ...principal }],
  );
}

/**
 * Also creates the owner group, which a restored dump names as owner but doesn't carry. Under
 * Entra the principals are created over a connection to the `postgres` database, where Azure
 * provides the pgaadauth functions. Roles belong to the whole server, so that is no
 * different from creating them in the app's database.
 */
export async function bootstrap({ sql, config }: CommandContext): Promise<void> {
  if ('entraClientId' in config.db) {
    const principals = principalsToBootstrap(config.roles);
    const server = createPostgresClient(
      { ...config.db, database: 'postgres' },
      { max: 1, onnotice: () => {} },
    );
    try {
      await bootstrapEntraPrincipals(server, principals);
    } finally {
      await server.end();
    }
  } else {
    await bootstrapRoles(sql, rolesToBootstrap(config.roles));
  }
  await sql.begin((tx) => createOwnerGroup(tx));
}

/**
 * Loads the required starting data — the content every environment needs before it can
 * serve anything, as opposed to the dummy seed. Idempotent and ungated: preview and
 * production run this too.
 */
export async function importCoreData({ sql, logger }: CommandContext): Promise<void> {
  const {
    topics,
    subtopics,
    ciMethods,
    classifications,
    dataProviders,
    valueTypes,
    comparatorMethods,
    references,
    geography,
  } = await importCoreDataFromFiles(sql);
  for (const [table, { summary, orphaned }] of Object.entries(geography)) {
    logger.info({ table, ...summary }, 'Geography core data imported');
    if (orphaned > 0)
      logger.warn(
        { table, count: orphaned },
        'Geography rows absent from the core file; left in place',
      );
  }
  for (const [table, { summary, orphaned }] of Object.entries(references)) {
    logger.info({ ...summary }, `${table} imported`);
    for (const row of orphaned) {
      logger.warn(
        { table, id: row.id, entryName: row.name },
        'Reference in the database but absent from the core file; left in place',
      );
    }
  }
  logger.info({ ...topics.summary }, 'Topics imported');
  logger.info({ ...subtopics.summary }, 'Subtopics imported');
  for (const row of subtopics.orphaned)
    logger.warn(
      { id: row.id, topicId: row.topicId, slug: row.slug },
      'Subtopic in the database but absent from the file; left in place',
    );
  for (const topic of topics.orphaned) {
    logger.warn(
      { id: topic.id, slug: topic.slug },
      'Topic in the database but absent from the file; left in place',
    );
  }
  logger.info({ ...ciMethods.summary }, 'CI methods imported');
  for (const method of ciMethods.orphaned) {
    logger.warn(
      { id: method.id, methodName: method.name },
      'CI method in the database but absent from the file; left in place',
    );
  }
  logger.info({ ...classifications.summary }, 'Classifications imported');
  for (const row of classifications.orphaned) {
    logger.warn(
      { id: row.id, slug: row.slug },
      'Classification in the database but absent from the file; left in place',
    );
  }
  logger.info(
    { providers: dataProviders.providers, sources: dataProviders.sources },
    'Data providers imported',
  );
  for (const row of dataProviders.orphaned) {
    logger.warn(
      { id: row.id, providerOrSourceName: row.name },
      'Data provider or source in the database but absent from the file; left in place',
    );
  }
  const lists = [
    ['Value types', 'Value type', valueTypes],
    ['Comparator methods', 'Comparator method', comparatorMethods],
  ] as const;
  for (const [plural, singular, { summary, orphaned }] of lists) {
    logger.info({ ...summary }, `${plural} imported`);
    for (const row of orphaned) {
      logger.warn(
        { id: row.id, entryName: row.name },
        `${singular} in the database but absent from the file; left in place`,
      );
    }
  }
}

/**
 * Seeds, imports the dummy indicator relationships and rebuilds the read models in one
 * command and one transaction: a job runs one command, a seeded database whose read models
 * are still empty serves an empty site, and one commit means readers never see a partial
 * state mid-run and any failure rolls the whole seed back.
 *
 * Core data must already be imported — the relationships reference topics by id, and dummy
 * data may depend on core data, never the reverse.
 */
export async function seedDummyData({ sql, config, logger }: CommandContext): Promise<void> {
  assertSeedingAllowed(config.appEnv);
  await assertCoreDataPresent(sql);

  const { tables, relationships } = await sql.begin(async (tx) => {
    const seeded = await seedDummyTables(tx);
    await rebuildReadModelTables(tx, logRebuildProgress(logger));
    return seeded;
  });
  await analyzeReadModels(sql);

  for (const [table, rows] of Object.entries(tables)) {
    logger.info({ table, rows }, 'Dummy table seeded');
  }
  const { unknownTopics, unknownClassifications, unknownIndicators, ...counts } = relationships;
  logger.info(counts, 'Indicator relationships imported');
  if (unknownTopics.length > 0) {
    logger.warn({ topics: unknownTopics }, 'Topic ids in the file not in this database; skipped');
  }
  if (unknownClassifications.length > 0) {
    logger.warn(
      { classifications: unknownClassifications },
      'Classification ids in the file not in this database; skipped',
    );
  }
  if (unknownIndicators.length > 0) {
    logger.warn(
      { indicators: unknownIndicators },
      'Indicators in the file not in this database; skipped',
    );
  }
}

/** Replaces dev seed data with the approved-only published benchmark snapshot. */
export async function importPublishedSnapshot({
  sql,
  config,
  logger,
}: CommandContext): Promise<void> {
  assertSeedingAllowed(config.appEnv, 'import published snapshot');
  await assertCoreDataPresent(sql);
  const { url, sha256 } = config.publishedSnapshot;
  if (!url || !sha256) {
    throw new Error(
      'db import-published-snapshot needs PUBLISHED_SNAPSHOT_URL and PUBLISHED_SNAPSHOT_SHA256',
    );
  }

  const snapshot = await downloadPublishedSnapshot(url, sha256, ({ bytes, error }) =>
    logger.warn({ bytes, err: error }, 'Published snapshot download retrying'),
  );
  try {
    const seeded = await sql.begin(async (tx) => {
      const result = await seedPublishedTables(tx, snapshot.directory);
      for (const table of SEED_TABLES) {
        if (result.tables[table] !== snapshot.manifest.tables[table]?.rows) {
          throw new Error(`Published snapshot row count failed for ${table}`);
        }
      }
      // Recheck the version status after COPY. The exporter only reads approved
      // indicators, but this makes the import itself fail closed if an archive is
      // ever mislabeled or replaced before the transaction commits.
      const [drafts] = await tx.unsafe(
        "SELECT count(*)::int AS count FROM indicator_version WHERE status IS DISTINCT FROM 'published'",
      );
      if (Number(drafts?.count) !== 0) {
        throw new Error('Published snapshot contains an unpublished indicator version');
      }
      // Matching row counts do not prove the versions are spread one per indicator.
      const [uneven] = await tx.unsafe(
        `SELECT count(*)::int AS count FROM indicator i
         WHERE (SELECT count(*) FROM indicator_version v
                WHERE v.indicator_id = i.id AND v.status = 'published') <> 1`,
      );
      if (Number(uneven?.count) !== 0) {
        throw new Error('Published snapshot does not hold one published version per indicator');
      }
      // The dummy seed's planner statistics would give the full-data
      // read-model rebuild a misleading plan. Analyze before those large queries.
      for (const table of IMPORTED_TABLES) await tx.unsafe(`ANALYZE "${table}"`);
      await rebuildReadModelTables(tx, logRebuildProgress(logger));
      return result;
    });
    await analyzeReadModels(sql);
    logger.info(
      { tables: seeded.tables, topicLinks: seeded.relationships.links },
      'Published snapshot imported',
    );
  } finally {
    await snapshot.cleanup();
  }
}

/** Applies an ordered, approved-live baseline or incremental package without replacing data. */
export async function migrateLiveData({ sql, config, logger }: CommandContext): Promise<void> {
  await assertCoreDataPresent(sql);
  const { url, sha256 } = config.dataMigration;
  if (!url || !sha256) {
    throw new Error('db migrate-live-data needs DATA_MIGRATION_URL and DATA_MIGRATION_SHA256');
  }
  logger.info('Downloading live data migration package');
  const migration = await downloadDataMigration(url, sha256, ({ bytes, error }) =>
    logger.warn({ bytes, err: error }, 'Live data migration download retrying'),
  );
  logger.info(
    { migration: migration.manifest.migration_id, kind: migration.manifest.kind },
    'Live data migration package downloaded and verified',
  );
  try {
    const result = await sql.begin(async (tx) => {
      const applied = await applyDataMigration(
        tx,
        migration.directory,
        migration.manifest,
        sha256,
        (progress) => logger.info(progress, 'Live data migration progress'),
      );
      if (!applied.applied) return applied;
      for (const table of IMPORTED_TABLES) await tx.unsafe(`ANALYZE "${table}"`);
      await rebuildReadModelTables(tx, logRebuildProgress(logger));
      return applied;
    });
    if (result.applied) await analyzeReadModels(sql);
    logger.info(
      {
        migration: migration.manifest.migration_id,
        kind: migration.manifest.kind,
        applied: result.applied,
        changes: result.changes,
      },
      result.applied ? 'Live data migration applied' : 'Live data migration already applied',
    );
  } finally {
    await migration.cleanup();
  }
}

/** Reports each table's row count after the rebuild — an empty read model serves an empty site. */
export async function rebuildReadModels({ sql, logger }: CommandContext): Promise<void> {
  await rebuildReadModelsFromCanonical(sql, (progress) => {
    logger.info(progress, 'Indicator read models rebuilt');
  });
  for (const table of READ_MODEL_TABLES) {
    const [row] = await sql<{ count: number }[]>`
      SELECT count(*)::int AS count FROM ${sql(table)}
    `;
    logger.info({ table, rows: row?.count ?? 0 }, 'Read model rebuilt');
  }
}

/**
 * The gate is the only guard: a deployed job has no interactive confirmation, so refusing
 * outside dev-class environments is what stands between this and a production database.
 */
export async function reset({ sql, config }: CommandContext): Promise<void> {
  assertResetAllowed(config.appEnv);
  await resetDatabase(sql);
}

/**
 * One structured line per migration rather than a table, because a job's stdout is the log
 * stream and a deployed environment reads it as JSON. It reports first and fails after, so
 * the detail is on the way out before the error that gates a pipeline on it.
 */
export async function status({ sql, logger }: CommandContext): Promise<void> {
  const reports = compareMigrations(readLocalMigrations(), await readAppliedMigrations(sql));

  for (const report of reports) {
    logger.info({ migration: report.tag, state: report.state }, 'Migration');
  }

  const counts = reports.reduce<Record<string, number>>((totals, report) => {
    totals[report.state] = (totals[report.state] ?? 0) + 1;
    return totals;
  }, {});
  logger.info({ total: reports.length, ...counts }, 'Migration status');

  assertMigratable(reports);
}

/**
 * Logs a whole-table rebuild as it goes. The rebuild runs inside the command's transaction and
 * otherwise logs nothing until it commits, so these lines name the indicator and table a slow
 * rebuild is on.
 */
function logRebuildProgress(logger: Logger) {
  return (event: ReadModelRebuildEvent) => logger.info(event, 'Read model rebuild progress');
}

/**
 * Reports what the database is doing, read-only: other sessions' running statements and
 * what blocks them, then planner statistics for the tables a rebuild uses. Given an
 * indicator's id or short id, it also logs the plan for each write that indicator's
 * read-model refresh makes, without making them.
 */
export async function diagnose({ sql, logger }: CommandContext, indicator?: string): Promise<void> {
  const running = await readRunningStatements(sql);
  for (const statement of running) logger.info(statement, 'Running statement');
  logger.info({ count: running.length }, 'Running statements');

  for (const stats of await readTableStats(sql)) logger.info(stats, 'Table statistics');

  if (indicator === undefined) return;
  const indicatorId = await resolveIndicatorId(sql, indicator);
  const statements = await explainIndicatorReadModels(sql, indicatorId, ({ statement, plan }) =>
    logger.info({ indicatorId, statement, plan }, 'Read model statement plan'),
  );
  logger.info({ indicatorId, statements }, 'Read model plans explained');
}

/**
 * A short id is what the rebuild progress lines and Fingertips show, so either is accepted. An id
 * that matches no indicator is refused: explaining it would plan writes that touch no rows.
 */
async function resolveIndicatorId(sql: CommandContext['sql'], indicator: string): Promise<string> {
  const byShortId = /^[0-9]+$/.test(indicator);
  const [row] = byShortId
    ? await sql<{ id: string }[]>`SELECT id FROM indicator WHERE short_id = ${Number(indicator)}`
    : await sql<{ id: string }[]>`SELECT id FROM indicator WHERE id = ${indicator}`;
  if (row === undefined) {
    throw new Error(`No indicator has ${byShortId ? 'short id' : 'id'} ${indicator}`);
  }
  return row.id;
}

/**
 * Ends the other sessions that logged in as this job's role, and waits for each to exit. A job
 * that dies mid-statement can leave its session running, holding its transaction and locks,
 * because Postgres notices a lost client only when it next reads from or writes to it.
 *
 * Every session of this role is an operations job's, so this is safe only while no other
 * operations job is running. The db-ops workflow's concurrency group makes sure of that.
 */
export async function terminateSessions({ sql, logger }: CommandContext): Promise<void> {
  const sessions = await readOwnSessions(sql);
  let ended = 0;
  for (const session of sessions) {
    logger.info(session, 'Terminating session');
    const terminated = await terminateSession(sql, session.pid);
    if (terminated) ended += 1;
    else logger.warn({ pid: session.pid }, 'Session was still running when the wait ran out');
  }
  logger.info({ found: sessions.length, ended }, 'Sessions terminated');
  if (ended < sessions.length) {
    throw new Error(
      `${sessions.length - ended} of ${sessions.length} sessions were not confirmed ended`,
    );
  }
}
