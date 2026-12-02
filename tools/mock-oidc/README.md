# @fphd/mock-oidc

A small OpenID Connect provider that stands in for Entra External ID locally and in CI. It signs in
the fake users from `@fphd/auth`, chosen from a list with no password, using the authorisation code
flow with PKCE. Its tokens carry the claims Entra's do: `oid`, `name`, `roles`, `groups`, `scp` and
`azp`. The ID token is addressed to internal-web and holds web roles. The access token is addressed
to internal-api and holds API roles.

It is for development and tests only. Its signing key is made afresh each time it starts, and it
keeps codes and refresh tokens in memory.

## Running it

`pnpm --recursive --parallel run dev` starts it with the apps. On its own:

```sh
pnpm --filter @fphd/mock-oidc run dev
```

It reads the root `.env`:

| Variable                  | Use                                                                |
| ------------------------- | ------------------------------------------------------------------ |
| `OIDC_ISSUER`             | The issuer URL. The mock listens on this URL's port.               |
| `OIDC_CLIENT_ID`          | internal-web's client ID, the only client it signs in.             |
| `API_AUDIENCE`            | internal-api's client ID, the access tokens' audience.             |
| `MOCK_OIDC_TOKEN_SECONDS` | How long tokens last, 3600 by default. Shorten it to see renewals. |

The browser and the apps must reach the mock at the same URL, because the issuer in its tokens has
to match. In a dev container, set `OIDC_ISSUER` to `http://localhost:$HOST_PORT_MOCK_OIDC/fphd`,
which is published on the same port number on both sides.

## Tests

`vitest run --project @fphd/mock-oidc` signs a fake user in with `openid-client`, as internal-web
does, and checks the tokens.
