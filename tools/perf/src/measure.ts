import { createHash, randomBytes } from 'node:crypto';

import postgres from 'postgres';

import type { Work } from './budget.ts';
import { createDataTableDraft, splitPublishedData } from './fixtures.ts';
import { ORIGINS, type Route } from './routes.ts';
import { type Statement, totalWork } from './statements.ts';

export type Response = { status: number; bytes: number; ms: number };

// FAKE_USER_OIDS in @fphd/auth: Sam Taylor, a publisher in Team A, and Riley Singh, the admin.
const FAKE_USERS = {
  publisher: '01a22c9c-c325-705b-80e5-2123f786337e',
  admin: '01a22c9c-c327-7092-9d62-1d566763a7ec',
};

/**
 * How each route is requested, as the publisher or the admin: internal-web's routes with the
 * session cookie, and internal-api's with an access token, as internal-web calls them.
 */
interface Session {
  cookie: string;
  accessToken: string;
}
export type Sessions = Record<keyof typeof FAKE_USERS, Session>;

export async function signIn(): Promise<Sessions> {
  return {
    publisher: await signInAs(FAKE_USERS.publisher),
    admin: await signInAs(FAKE_USERS.admin),
  };
}

function cookiesOf(response: globalThis.Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0])
    .join('; ');
}

function redirectOf(response: globalThis.Response, step: string): string {
  const location = response.headers.get('location');
  if (response.status !== 303 || location === null) {
    throw new Error(`${step} answered ${response.status}, expected a 303 redirect`);
  }
  return location;
}

/**
 * Session cookies for one fake user, signed in as a browser would: internal-web sends them to the
 * mock OIDC server, where they're chosen on its form, and back to internal-web's callback.
 */
async function signInAs(oid: string): Promise<Session> {
  const origin = ORIGINS['internal-web'];
  const started = await fetch(`${origin}/auth/sign-in`, { redirect: 'manual' });
  const authorizeUrl = new URL(redirectOf(started, 'Sign-in'));

  const form = new URLSearchParams(authorizeUrl.searchParams);
  form.set('user', oid);
  const chosen = await fetch(`${authorizeUrl.origin}${authorizeUrl.pathname}`, {
    method: 'POST',
    body: form,
    redirect: 'manual',
  });

  const signedIn = await fetch(redirectOf(chosen, 'The mock OIDC server'), {
    headers: { cookie: cookiesOf(started) },
    redirect: 'manual',
  });
  redirectOf(signedIn, 'The sign-in callback');
  const cookie = cookiesOf(signedIn);
  if (cookie === '') throw new Error('The sign-in callback set no session cookie');
  return { cookie, accessToken: await accessTokenFor(oid, authorizeUrl) };
}

/**
 * An access token for internal-api, from the mock OIDC server, for the same client and scopes as
 * internal-web's. internal-web keeps its own tokens on the server, so the routes measured against
 * internal-api need one of their own.
 */
async function accessTokenFor(oid: string, authorizeUrl: URL): Promise<string> {
  const verifier = randomBytes(32).toString('base64url');
  const parameter = (name: string) => authorizeUrl.searchParams.get(name) ?? '';
  const chosen = await fetch(`${authorizeUrl.origin}${authorizeUrl.pathname}`, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: parameter('client_id'),
      redirect_uri: parameter('redirect_uri'),
      scope: parameter('scope'),
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      user: oid,
    }),
    redirect: 'manual',
  });
  const code = new URL(redirectOf(chosen, 'The mock OIDC server')).searchParams.get('code') ?? '';

  const tokenUrl = `${authorizeUrl.origin}${authorizeUrl.pathname.replace(/\/authorize$/, '/token')}`;
  const response = await fetch(tokenUrl, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: parameter('client_id'),
      redirect_uri: parameter('redirect_uri'),
      code,
      code_verifier: verifier,
    }),
  });
  if (!response.ok) throw new Error(`The token endpoint answered ${response.status}`);
  const { access_token: accessToken } = (await response.json()) as { access_token: string };
  return accessToken;
}

/** One request, body read in full; redirects are not followed, so each is measured as itself. */
export async function request(route: Route, sessions: Sessions): Promise<Response> {
  const session = sessions[route.as ?? 'publisher'];
  const headers: Record<string, string> =
    route.app === 'internal-web'
      ? { cookie: session.cookie }
      : route.app === 'internal-api'
        ? { authorization: `Bearer ${session.accessToken}` }
        : {};
  const started = performance.now();
  const response = await fetch(`${ORIGINS[route.app]}${route.path}`, {
    headers,
    redirect: 'manual',
  });
  const body = await response.arrayBuffer();
  return { status: response.status, bytes: body.byteLength, ms: performance.now() - started };
}

/** Reads pg_stat_statements as the database owner; the APIs' own roles are what it counts. */
export function connect(): postgres.Sql {
  const password = process.env.POSTGRES_PASSWORD;
  if (!password) throw new Error('POSTGRES_PASSWORD is not set');
  return postgres({
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 5432),
    database: process.env.POSTGRES_DB ?? 'fphd',
    username: process.env.POSTGRES_USER ?? 'fphd',
    password,
    max: 1,
    onnotice: () => {},
  });
}

/**
 * Splits two indicators' published data over several batches, then vacuums and analyses the seed, so
 * query plans don't change if autovacuum runs mid-measurement (CI turns it off). Then adds a draft's
 * data table, analysed but not vacuumed, as a batch is just after upload. Finally enables the
 * statistics extension, which needs `shared_preload_libraries` (compose.perf.yaml).
 *
 * Both analyses run at the highest statistics target, so they read every row rather than a random
 * sample. At the default target, ANALYZE samples 30,000 rows a table, and observation_series has
 * more rows than that. Whether England then made the most common values for its area_id column
 * depended on the sample, and it changed the plan of the topic pages' series query, which read
 * 38 more buffers on /topics/diabetes in about one run in ten. The highest target samples up to
 * 3,000,000 rows, more than any seeded table holds.
 */
export async function prepare(sql: postgres.Sql): Promise<void> {
  // The connection is the only one in its pool, so the setting applies to both analyses below.
  await sql`set default_statistics_target = 10000`;
  await splitPublishedData(sql);
  await sql`vacuum analyze`.simple();
  await createDataTableDraft(sql);
  await sql`analyze indicator, indicator_version, upload_batch, observation, observation_dimension`;
  await sql`create extension if not exists pg_stat_statements`;
}

/**
 * The database work and response size of one request to the route, with the statements behind
 * the work, so a route over budget can show which query cost more.
 */
export async function measureWork(
  sql: postgres.Sql,
  route: Route,
  sessions: Sessions,
): Promise<{ work: Work; statements: Statement[] }> {
  await sql`select pg_stat_statements_reset()`;
  const response = await request(route, sessions);
  if (response.status !== 200) {
    throw new Error(`${route.app} ${route.path} answered ${response.status}`);
  }
  // Only the API login roles: this connection's own statements are the owner's and never count.
  const statements = await sql<Statement[]>`
    select
      r.rolname as role,
      s.query,
      sum(s.calls)::int as calls,
      sum(s.shared_blks_hit + s.shared_blks_read)::int as buffers,
      sum(s.rows)::int as rows
    from pg_stat_statements s
    join pg_roles r on r.oid = s.userid
    where r.rolname in ('public_api', 'internal_api')
      -- Exclude postgres.js connection type discovery from the warmed route counts.
      and s.query not like '%select b.oid, b.typarray%from pg_catalog.pg_type%'
    group by r.rolname, s.query
  `;
  return { work: totalWork(statements, response.bytes), statements: [...statements] };
}
