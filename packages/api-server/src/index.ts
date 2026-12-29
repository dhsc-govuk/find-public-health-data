// Re-exported so an API app has one import source, but not wrapped: nothing about starting a
// server is API-specific, and a `startApiServer` that only forwarded would imply otherwise.
export {
  type BasicAuthCredentials,
  type CheckDependenciesOptions,
  checkDependencies,
  type Dependency,
  type StartServerOptions,
  serverLogging,
  startServer,
} from '@fphd/express';
export { type BodyLimit, createApiApp } from './app.ts';
export {
  ACCESS_AS_USER,
  type ApiActor,
  type ApiSession,
  type BearerAuthenticatorOptions,
  createBearerAuthenticator,
  DIRECTORY_REPORT,
  discoverSigningKeys,
  InvalidCredentialsError,
  type RequestAuthenticator,
  requireApiActor,
  requireApiSession,
  requireIdentity,
  requireScope,
  requireUser,
  requireVerifiedIdentity,
} from './bearer.ts';
export { addFallbackHandlers } from './fallback-handlers.ts';
export { type LoggedRefusal, refusalLogging, refusalOf } from './refusal-logging.ts';
