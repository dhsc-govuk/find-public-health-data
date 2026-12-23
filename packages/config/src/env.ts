import { z } from 'zod';

/**
 * No default here — each schema attaches its own via `.default(n)` so the fallback lives
 * next to the app that owns it.
 */
export const portSchema = z.coerce.number().int().min(1).max(65_535);

/**
 * Not `z.coerce.boolean()`, which would turn the string 'false' into true — never what an
 * env var means.
 */
export const boolSchema = z.enum(['true', '1', 'false', '0']).transform((value) => {
  return value === 'true' || value === '1';
});

/**
 * `local` is a developer machine and `test` a test run or CI job; both mean everything
 * involved is on this machine, reached over http, with no certificate anywhere in the
 * picture. The rest are deployed.
 */
export const appEnvSchema = z.enum(['local', 'test', 'dev', 'preview', 'production']);

export type AppEnv = z.infer<typeof appEnvSchema>;

/**
 * The one predicate behind every fallback that differs between a machine here and a
 * deployed service — database TLS and secure session cookies today. Kept as a function
 * rather than repeated `!== 'local'` checks so adding an environment cannot leave one of
 * them behind.
 */
export function isDeployedEnv(appEnv: AppEnv): boolean {
  return appEnv !== 'local' && appEnv !== 'test';
}

// 'dev' is deployed but is populated by running the seed against it. 'preview' holds imported data
// that only a reset may erase, and 'production' data that only `db reset-production` may
// erase. 'test' is listed for the integration harness and e2e, which run under it: e2e completes
// its drafts with the sample answers.
export const DEV_CLASS_APP_ENVS: readonly AppEnv[] = ['local', 'test', 'dev'];

/**
 * Whether the environment's data is disposable, so seeding, resets and development aids such as
 * sample answers may run there. Fails closed: an unset or unknown value is not one.
 */
export function isDevClassEnv(appEnv: string | undefined): boolean {
  return DEV_CLASS_APP_ENVS.some((value) => value === appEnv);
}

/** The name of a deployed environment that isn't the live service, shown in a banner on every page. */
export type EnvironmentName = 'Dev' | 'Test';

// 'preview' is the deployed test environment. 'test' is a test run on a developer machine or in
// CI, which shows no banner, as a developer machine and the live service don't.
const environmentNames: Record<AppEnv, EnvironmentName | undefined> = {
  local: undefined,
  test: undefined,
  dev: 'Dev',
  preview: 'Test',
  production: undefined,
};

/** The environment the banner names, or undefined where the pages show no banner. */
export function environmentNameFor(appEnv: AppEnv): EnvironmentName | undefined {
  return environmentNames[appEnv];
}

// Only dev and the deployed test environment say which commit they run. The live service does not:
// the repository is public, so the commit would tell anyone exactly which code is live. Listed
// rather than excluded, so an environment added later sends nothing until it is added here.
const REVISION_HEADER_APP_ENVS: readonly AppEnv[] = ['dev', 'preview'];

/**
 * The commit to send in every response's `X-Revision` header, or undefined where no header is sent.
 */
export function revisionHeaderFor(appEnv: AppEnv, revision: string): string | undefined {
  return REVISION_HEADER_APP_ENVS.includes(appEnv) ? revision : undefined;
}

/**
 * No default, deliberately. Every fallback keyed off APP_ENV is safe when deployed and
 * relaxed when not, so a default would have to be `local` — and an unset variable would
 * then silently pick the one value that turns TLS and secure cookies off. Every runtime
 * sets it: `.env.example` for development, compose for the containers, the test scripts
 * and CI for test runs, and the platform for deployed services.
 */
export const appEnvFields = { APP_ENV: appEnvSchema };

/**
 * One definition so the var names and accepted values can't drift between apps; only the
 * port default is per-app, hence the parameter.
 */
export function serverEnvFields(defaults: { port: number }) {
  return {
    ...appEnvFields,
    HOST: z.string().default('0.0.0.0'),
    PORT: portSchema.default(defaults.port),
    SHUTDOWN_DRAIN_MS: z.coerce.number().int().min(0).optional(),
    // Unlike the drain, this carries a default here: it is a ceiling rather than a wait, so a
    // stop with nothing in flight ends as soon as the drain does and a developer machine needs
    // no different value. The floor is what a stop needs to have phases at all.
    SHUTDOWN_GRACE_PERIOD_MS: z.coerce.number().int().min(1_000).default(25_000),
    // The commit an image was built from, set by docker/Dockerfile and logged on start-up.
    REVISION: z.string().default('unknown'),
  };
}

/**
 * The two shutdown numbers together, so the one thing they must satisfy is checked once. The
 * drain has no default in the field above because this fallback depends on APP_ENV, which a
 * shared fragment cannot see: nothing routes to a machine here, so a delay would only make
 * Ctrl-C slow. Deployed, the 5s gives the platform time to stop routing new requests here before
 * the server closes.
 *
 * The drain comes out of the grace period rather than adding to it, so one that fills the
 * budget leaves nothing to finish in-flight work in — a misconfiguration worth a startup
 * failure rather than a stop that resets every live request.
 */
export function resolveShutdown(
  appEnv: AppEnv,
  env: { SHUTDOWN_DRAIN_MS?: number | undefined; SHUTDOWN_GRACE_PERIOD_MS: number },
) {
  const drainDelayMs = env.SHUTDOWN_DRAIN_MS ?? (isDeployedEnv(appEnv) ? 5_000 : 0);
  const gracePeriodMs = env.SHUTDOWN_GRACE_PERIOD_MS;

  if (drainDelayMs >= gracePeriodMs) {
    throw new Error(
      `Invalid environment configuration:\nSHUTDOWN_DRAIN_MS (${drainDelayMs}) must be under ` +
        `SHUTDOWN_GRACE_PERIOD_MS (${gracePeriodMs}), the budget for the whole stop\n` +
        '(see .env.example)',
    );
  }

  return { drainDelayMs, gracePeriodMs } as const;
}

/**
 * The level names mirror pino's, kept as a plain enum so this package carries no pino
 * dependency. None of the fields has a default here: level and pretty depend on APP_ENV,
 * which a shared fragment cannot see, so `resolveLog` derives them all.
 */
export const logEnvFields = {
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).optional(),
  LOG_PRETTY: boolSchema.optional(),
  LOG_REQUEST_DETAILS: boolSchema.optional(),
};

/**
 * Production and preview log at `info`; every other environment at `debug`, so the lines
 * beneath each action show wherever a developer is looking. Pretty output only under `local`;
 * every other runtime wants JSON. Pretty output prints each request as one summary line
 * unless LOG_REQUEST_DETAILS asks for its full `req` and `res`; JSON always carries them.
 */
export function resolveLog(
  appEnv: AppEnv,
  env: {
    LOG_LEVEL?: z.infer<typeof logEnvFields.LOG_LEVEL>;
    LOG_PRETTY?: boolean | undefined;
    LOG_REQUEST_DETAILS?: boolean | undefined;
  },
) {
  const productionLike = appEnv === 'production' || appEnv === 'preview';
  const pretty = appEnv === 'local' && (env.LOG_PRETTY ?? true);

  return {
    level: env.LOG_LEVEL ?? (productionLike ? 'info' : 'debug'),
    pretty,
    requestDetails: pretty && (env.LOG_REQUEST_DETAILS ?? false),
  } as const;
}

const nodeEnvSchema = z.enum(['development', 'production', 'test']).default('production');

/**
 * Blank values are dropped before parsing so `PORT=` behaves the same as an unset PORT —
 * zod defaults only apply to `undefined`, and an empty string would otherwise coerce to 0
 * or fail a `min(1)` check with a confusing message.
 *
 * On failure, throws a single error listing every invalid or missing variable, so a
 * misconfigured deployment reports all its problems in one startup crash.
 */
export function parseEnv<T extends z.ZodType>(
  schema: T,
  env: Record<string, string | undefined>,
): z.output<T> {
  const populated = Object.fromEntries(
    Object.entries(env).filter(([, value]) => value !== undefined && value.trim() !== ''),
  );

  const result = schema.safeParse(populated);

  if (!result.success) {
    throw new Error(
      `Invalid environment configuration:\n${z.prettifyError(result.error)}\n(see .env.example)`,
    );
  }

  return result.data;
}

/**
 * Trailing slash stripped so callers can always build request URLs as
 * `${apiUrl}/api/...` without risking a doubled slash.
 */
const apiUrlSchema = z.url().transform((value) => value.replace(/\/+$/, ''));

// RFC 7617 splits the credentials at the first colon, so a username cannot contain one.
const basicAuthUsernameSchema = z
  .string()
  .regex(/^[^:]*$/, 'must not contain a colon')
  .optional();

/**
 * HTTP basic auth in front of public-api, until it opens to everyone. public-api checks these
 * credentials and public-web sends them with every call, so one pair turns both on.
 */
export const apiBasicAuthEnvFields = {
  API_BASIC_AUTH_USERNAME: basicAuthUsernameSchema,
  API_BASIC_AUTH_PASSWORD: z.string().optional(),
};

type ApiBasicAuthEnv = z.output<z.ZodObject<typeof apiBasicAuthEnvFields>>;

export function checkApiBasicAuth(value: ApiBasicAuthEnv, context: z.RefinementCtx): void {
  if (
    (value.API_BASIC_AUTH_USERNAME === undefined) !==
    (value.API_BASIC_AUTH_PASSWORD === undefined)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['API_BASIC_AUTH_PASSWORD'],
      message: 'API_BASIC_AUTH_USERNAME and API_BASIC_AUTH_PASSWORD must be set together',
    });
  }
}

/** The API's credentials, or undefined when its basic auth is off. */
export function resolveApiBasicAuth(parsed: ApiBasicAuthEnv) {
  return parsed.API_BASIC_AUTH_USERNAME === undefined ||
    parsed.API_BASIC_AUTH_PASSWORD === undefined
    ? undefined
    : { username: parsed.API_BASIC_AUTH_USERNAME, password: parsed.API_BASIC_AUTH_PASSWORD };
}

function webServerFields(defaults: { apiUrl: string; port: number }) {
  return {
    ...serverEnvFields(defaults),
    ...logEnvFields,
    API_URL: apiUrlSchema.default(defaults.apiUrl),
    // How long the web app waits for the API to answer an upload once it has been sent.
    API_UPLOAD_TIMEOUT_MS: z.coerce.number().int().positive().optional(),
    NODE_ENV: nodeEnvSchema,
    // Proxies between the client and the app, whose X-Forwarded-* headers are trusted:
    // Front Door then Container Apps ingress today. 0 trusts none.
    TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).default(2),
    BASIC_AUTH_USERNAME: basicAuthUsernameSchema,
    BASIC_AUTH_PASSWORD: z.string().optional(),
    // The address the feedback link in the phase banner emails.
    FEEDBACK_MAILBOX: z.email().optional(),
    // How many indicators each page of search results shows. At most 200, the most the public
    // API's search returns at once (MAX_INDICATOR_FILTER_RESULTS).
    SEARCH_PAGE_SIZE: z.coerce.number().int().positive().max(200).default(50),
  };
}

/**
 * Entra, or the mock OIDC server locally, which both internal apps trust, and the role groups that
 * hold teams in this environment.
 */
export const identityEnvFields = {
  // The issuer that signs people's tokens, whose discovery document says where its keys are.
  OIDC_ISSUER: z.url(),
  // A JSON object from the id of each role group whose teams count in this environment to the type
  // of those teams, such as {"<Data publishers' id>":"publishing"}. The types are @fphd/db's
  // TEAM_TYPES.
  TEAM_PARENT_GROUPS: z
    .string()
    .default('{}')
    .transform((value, ctx) => {
      try {
        return JSON.parse(value) as unknown;
      } catch {
        ctx.addIssue({ code: 'custom', message: 'must be a JSON object' });
        return z.NEVER;
      }
    })
    .pipe(z.record(z.uuid(), z.enum(['publishing']))),
};

/** What a web app people sign in to needs: its OIDC client, its sessions' store and lifetimes. */
const signInFields = {
  ...identityEnvFields,
  // The web app registration's client ID.
  OIDC_CLIENT_ID: z.string().min(1),
  // The registration's credential when deployed: a PEM holding its certificate's private key and
  // the certificate. The local registration is a public client and has none.
  OIDC_CLIENT_CERTIFICATE: z.string().min(1).optional(),
  // A client secret instead, for testing only.
  OIDC_CLIENT_SECRET: z.string().min(1).optional(),
  // The tenant, for signing in to Microsoft Graph as the app with its credential.
  ENTRA_TENANT_ID: z.string().min(1).optional(),
  // The API's scopes to ask for, space-separated, such as its access_as_user and Directory.Report.
  API_SCOPES: z
    .string()
    .min(1)
    .transform((value) => value.split(/\s+/).filter((scope) => scope !== '')),
  // Where Entra's groups and their members come from: Microsoft Graph, or the fake users.
  DIRECTORY: z.enum(['graph', 'fake']).default('graph'),
  // The ids of the groups whose members may be chosen as reviewers here, space-separated.
  REVIEWER_GROUP_IDS: z
    .string()
    .default('')
    .transform((value) => value.split(/\s+/).filter((id) => id !== ''))
    .pipe(z.array(z.uuid())),
  // Redis keeps the sessions, so that any replica can serve any request. Without it, sessions
  // live in the process's memory, which only a local app may do.
  REDIS_HOST: z.string().min(1).optional(),
  REDIS_PORT: portSchema.default(6379),
  // How the app signs in to Redis: with its managed identity when deployed, or not at all locally.
  REDIS_AUTH: z.enum(['entra', 'none']).default('none'),
  // The app's managed identity, for Redis.
  AZURE_CLIENT_ID: z.string().min(1).optional(),
  // How long a session lasts without a request, and at most.
  SESSION_IDLE_MINUTES: z.coerce.number().int().positive().default(60),
  SESSION_MAX_HOURS: z.coerce.number().int().positive().default(12),
  // Signs the web app's flash cookie.
  WEB_SESSION_SECRET: z.string().min(32),
};

/**
 * Deployed, the app is a confidential client: it needs a credential, and the tenant to sign in to
 * Graph with it. Without one it would fall back to a public client, and Graph to the Azure CLI,
 * and fail at the first sign-in. It finds people's teams in Graph, never in the fake users.
 */
function checkCredential(
  env: {
    APP_ENV: AppEnv;
    OIDC_CLIENT_CERTIFICATE?: string | undefined;
    OIDC_CLIENT_SECRET?: string | undefined;
    ENTRA_TENANT_ID?: string | undefined;
    DIRECTORY: 'graph' | 'fake';
  },
  ctx: z.RefinementCtx,
): void {
  if (!isDeployedEnv(env.APP_ENV)) return;

  if (env.OIDC_CLIENT_CERTIFICATE === undefined && env.OIDC_CLIENT_SECRET === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['OIDC_CLIENT_CERTIFICATE'],
      message: 'or OIDC_CLIENT_SECRET is required when deployed',
    });
  }
  if (env.ENTRA_TENANT_ID === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['ENTRA_TENANT_ID'],
      message: 'is required when deployed',
    });
  }
  if (env.DIRECTORY !== 'graph') {
    ctx.addIssue({ code: 'custom', path: ['DIRECTORY'], message: 'must be graph when deployed' });
  }
}

/** With no team parent groups, no one has a team, which is never right in a deployed environment. */
export function checkTeamParentGroups(
  env: { APP_ENV: AppEnv; TEAM_PARENT_GROUPS: Record<string, string> },
  ctx: z.RefinementCtx,
): void {
  if (isDeployedEnv(env.APP_ENV) && Object.keys(env.TEAM_PARENT_GROUPS).length === 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['TEAM_PARENT_GROUPS'],
      message: 'is required when deployed',
    });
  }
}

/** With no reviewer groups, nobody can be assigned a review, which is never right when deployed. */
function checkReviewerGroups(
  env: { APP_ENV: AppEnv; REVIEWER_GROUP_IDS: readonly string[] },
  ctx: z.RefinementCtx,
): void {
  if (isDeployedEnv(env.APP_ENV) && env.REVIEWER_GROUP_IDS.length === 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['REVIEWER_GROUP_IDS'],
      message: 'is required when deployed',
    });
  }
}

function checkSessionStore(
  env: { APP_ENV: AppEnv; REDIS_HOST?: string | undefined; REDIS_AUTH: 'entra' | 'none' },
  ctx: z.RefinementCtx,
): void {
  if (!isDeployedEnv(env.APP_ENV)) return;

  if (env.REDIS_HOST === undefined) {
    ctx.addIssue({ code: 'custom', path: ['REDIS_HOST'], message: 'is required when deployed' });
  } else if (env.REDIS_AUTH !== 'entra') {
    ctx.addIssue({ code: 'custom', path: ['REDIS_AUTH'], message: 'must be entra when deployed' });
  }
}

/** Someone let in to the private beta: their address, and the label the logs name them by. */
export interface BetaInvitee {
  email: string;
  label: string;
}

/** One entry on the invitee list: a single address, or every address at a domain. */
export type BetaInviteeEntry = BetaInvitee | { domain: string; label: string };

// Both are compared as typed into the private beta form, which is lower-cased and trimmed the
// same way.
const inviteeSchema = z
  .object({
    email: z.string().trim().toLowerCase().pipe(z.email()).optional(),
    // Dot-separated labels of letters, digits and hyphens, ending in a top-level domain of letters,
    // so a whole top-level domain such as `com` can't be listed by mistake.
    domain: z
      .string()
      .trim()
      .toLowerCase()
      .max(253)
      .regex(
        /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
        'must be a domain, like example.com',
      )
      .optional(),
    label: z.string().trim().min(1),
  })
  .transform(({ email, domain, label }, context): BetaInviteeEntry => {
    if (email !== undefined && domain === undefined) return { email, label };
    if (domain !== undefined && email === undefined) return { domain, label };
    context.addIssue({
      code: 'custom',
      message: 'each invitee needs an email or a domain, not both',
    });
    return z.NEVER;
  });

const inviteesSchema = z
  .string()
  .transform((value, context) => {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      context.addIssue({ code: 'custom', message: 'must be a JSON array' });
      return z.NEVER;
    }
  })
  .pipe(z.array(inviteeSchema).min(1));

/** public-web's private beta: only invitees, signed in by an emailed link, may use the site. */
const betaAccessFields = {
  BETA_ACCESS_INVITEES: inviteesSchema.optional(),
  BETA_ACCESS_ENDS_AT: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value))
    .optional(),
  BETA_ACCESS_SECRET: z.string().min(32).optional(),
  // The address people reach the site at. Sign-in links are built from it, never from the
  // request's Host header, which a client can set.
  SITE_URL: z
    .url()
    .transform((value) => value.replace(/\/+$/, ''))
    .optional(),
  EMAIL_ENDPOINT: z.url().optional(),
  EMAIL_SENDER_ADDRESS: z.email().optional(),
  AZURE_CLIENT_ID: z.string().optional(),
};

type BetaAccessEnv = z.output<z.ZodObject<typeof betaAccessFields>> & {
  APP_ENV: AppEnv;
  BASIC_AUTH_USERNAME?: string | undefined;
};

function checkBetaAccess(value: BetaAccessEnv, context: z.RefinementCtx): void {
  const issue = (path: string, message: string) =>
    context.addIssue({ code: 'custom', path: [path], message });

  if ((value.EMAIL_ENDPOINT === undefined) !== (value.EMAIL_SENDER_ADDRESS === undefined)) {
    issue('EMAIL_SENDER_ADDRESS', 'EMAIL_ENDPOINT and EMAIL_SENDER_ADDRESS must be set together');
  }
  if (value.BETA_ACCESS_INVITEES === undefined) return;

  for (const name of ['BETA_ACCESS_ENDS_AT', 'BETA_ACCESS_SECRET', 'SITE_URL'] as const) {
    if (value[name] === undefined) issue(name, `${name} is required with BETA_ACCESS_INVITEES`);
  }
  if (value.BASIC_AUTH_USERNAME !== undefined) {
    issue('BETA_ACCESS_INVITEES', 'private beta access and basic auth cannot both be on');
  }
  if (isDeployedEnv(value.APP_ENV) && value.EMAIL_ENDPOINT === undefined) {
    issue(
      'EMAIL_ENDPOINT',
      'EMAIL_ENDPOINT is required outside local and test, which show sign-in links on the page instead',
    );
  }
  // A deployed site's access cookie is Secure, so an http link would send its token in the clear
  // and then sign nobody in: the browser won't store the cookie from an http response.
  if (isDeployedEnv(value.APP_ENV) && value.SITE_URL?.startsWith('https://') === false) {
    issue('SITE_URL', 'SITE_URL must use https outside local and test');
  }
}

function betaAccessConfig(parsed: BetaAccessEnv) {
  const {
    BETA_ACCESS_INVITEES: invitees,
    BETA_ACCESS_ENDS_AT: endsAt,
    BETA_ACCESS_SECRET: secret,
    SITE_URL: siteUrl,
  } = parsed;
  // checkBetaAccess has already rejected invitees without the rest.
  if (
    invitees === undefined ||
    endsAt === undefined ||
    secret === undefined ||
    siteUrl === undefined
  ) {
    return undefined;
  }

  return {
    invitees,
    endsAt,
    secret,
    siteUrl,
    secure: isDeployedEnv(parsed.APP_ENV),
    // Without it, local and test show each sign-in link on the page rather than emailing it.
    email:
      parsed.EMAIL_ENDPOINT === undefined || parsed.EMAIL_SENDER_ADDRESS === undefined
        ? undefined
        : {
            endpoint: parsed.EMAIL_ENDPOINT,
            senderAddress: parsed.EMAIL_SENDER_ADDRESS,
            azureClientId: parsed.AZURE_CLIENT_ID,
          },
  } as const;
}

export type BetaAccessConfig = NonNullable<ReturnType<typeof betaAccessConfig>>;

function basicAuthSetTogether(value: {
  BASIC_AUTH_USERNAME?: string | undefined;
  BASIC_AUTH_PASSWORD?: string | undefined;
}): boolean {
  return (value.BASIC_AUTH_USERNAME === undefined) === (value.BASIC_AUTH_PASSWORD === undefined);
}

const basicAuthPairError = {
  message: 'BASIC_AUTH_USERNAME and BASIC_AUTH_PASSWORD must be set together',
  path: ['BASIC_AUTH_PASSWORD'],
};

function webServerConfig(parsed: z.output<z.ZodObject<ReturnType<typeof webServerFields>>>) {
  return {
    offersDevTools: isDevClassEnv(parsed.APP_ENV),
    environmentName: environmentNameFor(parsed.APP_ENV),
    development: parsed.NODE_ENV === 'development',
    host: parsed.HOST,
    port: parsed.PORT,
    revision: parsed.REVISION,
    revisionHeader: revisionHeaderFor(parsed.APP_ENV, parsed.REVISION),
    apiUrl: parsed.API_URL,
    apiUploadTimeoutMs: parsed.API_UPLOAD_TIMEOUT_MS,
    trustedProxyHops: parsed.TRUSTED_PROXY_HOPS,
    feedbackMailbox: parsed.FEEDBACK_MAILBOX,
    searchPageSize: parsed.SEARCH_PAGE_SIZE,
    shutdown: resolveShutdown(parsed.APP_ENV, parsed),
    log: resolveLog(parsed.APP_ENV, parsed),
    basicAuth:
      parsed.BASIC_AUTH_USERNAME === undefined || parsed.BASIC_AUTH_PASSWORD === undefined
        ? undefined
        : { username: parsed.BASIC_AUTH_USERNAME, password: parsed.BASIC_AUTH_PASSWORD },
  } as const;
}

/** A web app nobody signs in to, such as public-web: it takes no session secret. */
export function loadWebServerConfig(
  env: NodeJS.ProcessEnv,
  defaults: { apiUrl: string; port: number },
) {
  const parsed = parseEnv(
    z
      .object({ ...webServerFields(defaults), ...betaAccessFields, ...apiBasicAuthEnvFields })
      .refine(basicAuthSetTogether, basicAuthPairError)
      .superRefine(checkBetaAccess)
      .superRefine(checkApiBasicAuth),
    env,
  );

  return {
    ...webServerConfig(parsed),
    betaAccess: betaAccessConfig(parsed),
    apiBasicAuth: resolveApiBasicAuth(parsed),
  } as const;
}

/** A web app people sign in to, such as internal-web: it signs their sessions. */
export function loadSignInWebServerConfig(
  env: NodeJS.ProcessEnv,
  defaults: { apiUrl: string; port: number },
) {
  const parsed = parseEnv(
    z
      .object({ ...webServerFields(defaults), ...signInFields })
      .refine(basicAuthSetTogether, basicAuthPairError)
      .superRefine(checkSessionStore)
      .superRefine(checkCredential)
      .superRefine(checkTeamParentGroups)
      .superRefine(checkReviewerGroups),
    env,
  );
  const secure = isDeployedEnv(parsed.APP_ENV);

  return {
    ...webServerConfig(parsed),
    oidc: {
      issuer: parsed.OIDC_ISSUER,
      clientId: parsed.OIDC_CLIENT_ID,
      clientCertificate: parsed.OIDC_CLIENT_CERTIFICATE,
      clientSecret: parsed.OIDC_CLIENT_SECRET,
      tenantId: parsed.ENTRA_TENANT_ID,
      apiScopes: parsed.API_SCOPES,
      teamParentGroups: parsed.TEAM_PARENT_GROUPS,
    },
    directory: parsed.DIRECTORY,
    reviewerGroupIds: parsed.REVIEWER_GROUP_IDS,
    redis:
      parsed.REDIS_HOST === undefined
        ? undefined
        : {
            host: parsed.REDIS_HOST,
            port: parsed.REDIS_PORT,
            auth: parsed.REDIS_AUTH,
            clientId: parsed.AZURE_CLIENT_ID,
          },
    session: {
      // The __Host- prefix makes a browser take the cookie only over HTTPS, from this host alone.
      cookieName: secure ? '__Host-session' : 'session',
      secure,
      idleSeconds: parsed.SESSION_IDLE_MINUTES * 60,
      maxSeconds: parsed.SESSION_MAX_HOURS * 60 * 60,
    },
    webSession: { secret: parsed.WEB_SESSION_SECRET, secure },
  } as const;
}
