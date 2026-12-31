import { createApiApp, createBearerAuthenticator, DIRECTORY_REPORT } from '@fphd/api-server';
import { createTestTokens, TEST_TOKEN_AUDIENCE, TEST_TOKEN_ISSUER } from '@fphd/api-server/testing';
import {
  apiRolesOf,
  FAKE_USER_IDS,
  FAKE_USER_OIDS,
  ROLE_GROUPS,
  type RoleGroup,
  TEAM_IDS,
} from '@fphd/auth';
import { schema } from '@fphd/db';
import type { Actor } from '@fphd/db/audit-log';
import { nullColumns, withThrowingDefaults } from '@fphd/db/testing';
import { REQUEST_ID_HEADER } from '@fphd/express';
import { createLogger, type Logger } from '@fphd/logger';
import { type Express, Router } from 'express';

import { INTERNAL_API_BODY_LIMITS } from './body-limits.ts';
import { indicatorSectionFieldErrors } from './contract.ts';
import type { IndicatorAccessReader } from './indicator-access.ts';
import type { PublicApiRoutes } from './indicator-preview.ts';
import type { InternalRepositories } from './repositories.ts';
import type { IndicatorSectionDraft } from './sections/indicator-section-column-helpers.ts';
import type { IndicatorSection } from './sections/indicator-section-contract.ts';

/** Per-method stubs; anything unstubbed throws, as with `createFakeRepositories` in `@fphd/db`. */
export type FakeInternalRepositoryOverrides = {
  [K in keyof InternalRepositories]?: Partial<InternalRepositories[K]>;
};

export function createFakeInternalRepositories(
  overrides: FakeInternalRepositoryOverrides = {},
): InternalRepositories {
  return {
    ciMethods: withThrowingDefaults('ciMethods', overrides.ciMethods),
    dataProviders: withThrowingDefaults('dataProviders', overrides.dataProviders),
    dataUploads: withThrowingDefaults('dataUploads', overrides.dataUploads),
    indicators: withThrowingDefaults('indicators', overrides.indicators),
    preview: withThrowingDefaults('preview', overrides.preview),
    reviewerNotes: withThrowingDefaults('reviewerNotes', overrides.reviewerNotes),
    reviewers: withThrowingDefaults('reviewers', overrides.reviewers),
    tags: withThrowingDefaults('tags', overrides.tags),
    topics: withThrowingDefaults('topics', overrides.topics),
    users: withThrowingDefaults('users', overrides.users),
    valueTypesAndUnits: withThrowingDefaults('valueTypesAndUnits', overrides.valueTypesAndUnits),
  };
}

/** The sign-in endpoint's options for a test that doesn't use it. */
export const testSignIns = { issuer: TEST_TOKEN_ISSUER, teamParentGroups: {} };

/** Public routes for a test of other routes, so the preview's mount answers nothing. */
export const noPublicRoutes: PublicApiRoutes = () => Router();

/** The signed-in user of a test token: a fake user, so the rows it writes have a writer. */
export const TEST_USER_ID = FAKE_USER_IDS.publisherTeamA;

const tokens = await createTestTokens();

/**
 * Checks test tokens as the API checks Entra's. A token's groups stand for FPHD's team ids, and
 * every caller is `TEST_USER_ID`, so handler tests need no database.
 */
export const testAuthenticator = createBearerAuthenticator({
  issuer: TEST_TOKEN_ISSUER,
  audience: TEST_TOKEN_AUDIENCE,
  keys: tokens.keys,
  resolve: async ({ roles, groupIds }) => ({ roles, sub: TEST_USER_ID, teams: groupIds }),
});

/** Who a handler under test writes as: the test user, in the request that got `response`. */
export function testActor(response: { headers: Record<string, string> }): Actor {
  return { userId: TEST_USER_ID, requestId: response.headers[REQUEST_ID_HEADER] ?? null };
}

/** The test session's team, which `TEST_USER_ID` belongs to. */
export const TEST_TEAM_ID = TEAM_IDS.teamA;

/** Access reads that put every indicator in the test session's team, with no reviewers. */
export const inTestTeam: IndicatorAccessReader = {
  findAccess: async () => ({ teamId: TEST_TEAM_ID, draftReviewers: [] }),
};

/**
 * An `Authorization` header for `TEST_USER_ID`, holding the roles of the given role groups, in the
 * test team unless told. A test of a route that needs `Directory.Report` asks for that scope.
 */
export async function testAuthorization(
  groups: readonly string[],
  teams: readonly string[] = [TEST_TEAM_ID],
  { directory = false }: { directory?: boolean } = {},
): Promise<string> {
  const token = await tokens.sign({
    oid: FAKE_USER_OIDS.publisherTeamA,
    roles: apiRolesOf(groups.map(roleGroup)),
    groups: teams,
    ...(directory ? { scp: `access_as_user ${DIRECTORY_REPORT}` } : {}),
  });
  return `Bearer ${token}`;
}

function roleGroup(name: string): RoleGroup {
  const group = ROLE_GROUPS.find((candidate) => candidate === name);
  if (group === undefined) throw new Error(`No such role group: ${name}`);
  return group;
}

/** An internal API app serving one router, logging nowhere unless given a logger. */
export function createRouterTestApp(
  router: Router,
  logger: Logger = createLogger({ name: 'internal-api', level: 'silent' }),
): Express {
  const app = createApiApp({
    logger,
    serviceName: 'internal-api',
    bodyLimits: INTERNAL_API_BODY_LIMITS,
  });

  app.use(router);

  return app;
}

/** The lines a handler wrote, without the request line pino-http adds once the response ends. */
export async function handlerLogLines(
  lines: Record<string, unknown>[],
): Promise<Record<string, unknown>[]> {
  await new Promise((resolve) => setImmediate(resolve));
  return lines.filter((line) => line.res === undefined);
}

/** The field errors a section's schema gives a submission, or undefined when it accepts it. */
export function sectionFieldErrors<Field extends string, Values, Input, ErrorField extends string>(
  section: IndicatorSection<Field, Values, Input, ErrorField, never>,
  body: unknown,
): Partial<Record<Field | ErrorField, string>> | undefined {
  const submission = section.schema.safeParse(body);
  return submission.success ? undefined : indicatorSectionFieldErrors(section, submission.error);
}

/** A draft as the name page leaves it: every column unanswered and every list empty. */
export const unansweredDraft: IndicatorSectionDraft = {
  ...nullColumns(schema.indicatorVersion),
  qaConfirmed: false,
  ageRanges: [],
  goals: [],
  researchLinks: [],
  topicIds: [],
  subtopicIds: [],
  classifications: [],
  numeratorSources: [],
  denominatorSources: [],
  dataValues: [],
  uploadChangesData: true,
};
