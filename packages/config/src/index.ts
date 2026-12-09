// Re-exported so schema fragments and app schemas are always built with the same zod
// instance — depend on @fphd/config, not on zod directly.
export { z } from 'zod';
export {
  type AppEnv,
  appEnvFields,
  appEnvSchema,
  type BetaAccessConfig,
  type BetaInvitee,
  type BetaInviteeEntry,
  boolSchema,
  checkTeamParentGroups,
  DEV_CLASS_APP_ENVS,
  type EnvironmentName,
  environmentNameFor,
  identityEnvFields,
  isDeployedEnv,
  isDevClassEnv,
  loadSignInWebServerConfig,
  loadWebServerConfig,
  logEnvFields,
  parseEnv,
  portSchema,
  resolveLog,
  resolveShutdown,
  revisionHeaderFor,
  serverEnvFields,
} from './env.ts';
