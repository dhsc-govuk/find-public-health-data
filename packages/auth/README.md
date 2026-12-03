# @fphd/auth

The identity model shared by internal-web, the API apps and `@fphd/web-server`: which audience a
session is for (internal-web is the only app with sign-in), the Entra app roles and role groups, the
teams, the fake users the mock OIDC server signs in, reading an Entra access token's claims, and the
permission checks over them.

Built package.

| Entry           | Purpose                                                                                                                             |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `.`             | `AppAudience`, `API_ROLES`, `WEB_ROLES`, `ROLE_GROUPS` and which roles each holds, `TEAMS`, the fake user list, `normalizeReturnTo` |
| `./permissions` | The `can*` checks each role decision goes through, and `indicatorListScope`, the list filter `canSeeIndicator` implies              |
| `./claims`      | `identityFromClaims`, the only code that knows Entra's claim names, which turns a verified access token into an identity            |
| `./cookies`     | `readCookie`, the one cookie parser both sides use                                                                                  |

Entra decides a person's roles, through the role groups they're in, and their teams, through the
groups nested in a role group. The role tables here say which roles each role group holds, as
`identity/` in the infra repo assigns them, so that the fake users and the mock OIDC server hand out
the same roles locally. A fake user's ids match the `app_user` and `team` rows the migrations in
`@fphd/db-operations` insert.

Every decision about what a role may do goes through a `can*` function in `./permissions`, in the
APIs and the web apps alike, so no guard, route, loader, repository or page tests a role itself. The
module is interim, until the check mechanism is designed from the full permissions matrix.
