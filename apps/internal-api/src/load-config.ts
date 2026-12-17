import {
  boolSchema,
  checkTeamParentGroups,
  identityEnvFields,
  logEnvFields,
  parseEnv,
  resolveLog,
  resolveShutdown,
  revisionHeaderFor,
  serverEnvFields,
  z,
} from '@fphd/config';
import {
  checkDbLogin,
  type DbLoginSource,
  dbAuthEnvFields,
  dbEnvFields,
  resolveDbLogin,
  resolveDbTls,
} from '@fphd/db';
import { resolveStorage, storageEnvFields } from '@fphd/internal-storage';

const envSchema = z
  .object({
    ...serverEnvFields({ port: 4001 }),
    ...logEnvFields,
    ...dbEnvFields,
    ...storageEnvFields,
    ...dbAuthEnvFields,
    // Whether to compress responses for clients that accept it. On unless set to false or 0.
    COMPRESS_RESPONSES: boolSchema.optional(),
    INTERNAL_API_PASSWORD: z.string().min(1).optional(),
    // The API identity's Entra principal, a member of internal_api.
    DB_USER: z.string().min(1).optional(),
    ...identityEnvFields,
    // The API registration's client ID, which the tokens it accepts must be addressed to.
    API_AUDIENCE: z.string().min(1),
  })
  .superRefine((env, ctx) => checkDbLogin(dbLogin(env), ctx))
  .superRefine(checkTeamParentGroups);

function dbLogin(env: {
  DB_AUTH: 'password' | 'entra';
  AZURE_CLIENT_ID?: string | undefined;
  DB_USER?: string | undefined;
  INTERNAL_API_PASSWORD?: string | undefined;
}): DbLoginSource {
  return {
    auth: env.DB_AUTH,
    clientId: env.AZURE_CLIENT_ID,
    user: env.DB_AUTH === 'entra' ? env.DB_USER : 'internal_api',
    userVariable: 'DB_USER',
    password: env.INTERNAL_API_PASSWORD,
    passwordVariable: 'INTERNAL_API_PASSWORD',
  };
}

/**
 * Every process.env read in this app happens via this module; new config domains (auth,
 * notifications, …) add a schema fragment above and a section below. Kept pure — the parse
 * of the real environment happens once, in config.ts.
 */
export function loadConfig(env: NodeJS.ProcessEnv) {
  const parsed = parseEnv(envSchema, env);

  return {
    appEnv: parsed.APP_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    revision: parsed.REVISION,
    revisionHeader: revisionHeaderFor(parsed.APP_ENV, parsed.REVISION),
    compress: parsed.COMPRESS_RESPONSES ?? true,
    log: resolveLog(parsed.APP_ENV, parsed),
    shutdown: resolveShutdown(parsed.APP_ENV, parsed),
    identity: {
      issuer: parsed.OIDC_ISSUER,
      audience: parsed.API_AUDIENCE,
      teamParentGroups: parsed.TEAM_PARENT_GROUPS,
    },
    db: {
      host: parsed.DB_HOST,
      port: parsed.DB_PORT,
      database: parsed.POSTGRES_DB,
      ...resolveDbLogin(dbLogin(parsed)),
      ssl: resolveDbTls(parsed.APP_ENV, parsed.DB_TLS),
    },
    storage: resolveStorage(parsed.APP_ENV, parsed),
  } as const;
}
