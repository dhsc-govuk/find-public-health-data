# @fphd/api-server

The Express app both API apps are built from. `public-api` and `internal-api` each call
`createApiApp`, mount `publicApiRoutes` from `@fphd/public-api-features` (and, for the internal app,
`internalApiRoutes`), then `addFallbackHandlers` and `startServer`.

Built package; consumed by the API apps and by `@fphd/internal-api-features`.

| Export                                              | Purpose                                                                                                                                                                             |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createApiApp`                                      | `createBaseApp` from `@fphd/express` plus request logging, JSON bodies and the `/api` descriptor. `bodyLimits` lists the routes that raise the 100 kB body limit, each with its own |
| `addFallbackHandlers`                               | Mounted after every router: the JSON `not_found` fallback, and an error handler that returns JSON and attaches the error to the request log line                                    |
| `createBearerAuthenticator`, `discoverSigningKeys`  | Check an access token's signature, issuer and audience against the issuer's published keys, and find the caller's FPHD user and teams                                               |
| `requireUser`                                       | Middleware that admits a valid bearer token with the scope it names, for a user FPHD knows, whom a check from `@fphd/auth/permissions` admits                                       |
| `requireIdentity`, `requireVerifiedIdentity`        | Middleware for the sign-in endpoint, which admits a valid token with a scope before FPHD knows the user, and returns the identity it verified                                       |
| `requireApiSession`                                 | Returns the session that `requireUser` verified. Throws on a route without that guard                                                                                               |
| `requireApiActor`                                   | Returns the signed-in user's id and the request id, which the audit log records with a change. Throws on a route without `requireUser`                                              |
| `ACCESS_AS_USER`, `DIRECTORY_REPORT`                | The two scopes the API's routes ask for                                                                                                                                             |
| `checkDependencies`, `serverLogging`, `startServer` | Re-exported from `@fphd/express` so an API app depends on this package alone                                                                                                        |
