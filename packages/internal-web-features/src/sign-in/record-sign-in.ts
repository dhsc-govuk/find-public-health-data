import { signInAnswerSchema } from '@fphd/internal-api-features/contract';
import type { Directory } from '@fphd/web-server/directory';
import type { SignedInTokens, SignInOutcome } from '@fphd/web-server/oidc-auth';

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/**
 * What internal-web does with someone's tokens when they sign in, and each time it renews them:
 * refuses them without the web app's `Access` role, finds their teams in the directory, and tells
 * the API their name and teams, which answers who they are to FPHD.
 */
export function createSignInRecorder({
  apiUrl,
  directory,
  fetch: fetchApi = fetch,
}: {
  apiUrl: string;
  directory: Directory;
  fetch?: typeof fetch;
}): (tokens: SignedInTokens) => Promise<SignInOutcome> {
  return async ({ accessToken, claims, requestHeaders }) => {
    const webRoles = strings(claims.roles);
    const oid = typeof claims.oid === 'string' ? claims.oid : undefined;
    const name = typeof claims.name === 'string' && claims.name !== '' ? claims.name : undefined;

    if (!webRoles.includes('Access') || oid === undefined || name === undefined) {
      return { refused: true };
    }

    // Entra leaves the groups out, with a link to them, for someone in too many. The API refuses
    // such a token too, so the sign-in can't go on.
    if (claims._claim_names !== undefined && claims.groups === undefined) return { refused: true };

    const teams = await directory.teamsAmong(strings(claims.groups));
    const response = await fetchApi(`${apiUrl}/api/internal/sign-ins`, {
      method: 'POST',
      headers: {
        ...requestHeaders,
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name, teams }),
    });

    if (response.status === 403) return { refused: true };
    if (!response.ok) throw new Error(`The API answered ${response.status} to a sign-in`);

    const answer = signInAnswerSchema.parse(await response.json());

    return {
      user: {
        sub: answer.userId,
        roles: answer.roles,
        teams: answer.teams,
        teamNames: answer.teamNames,
        name,
        webRoles,
      },
    };
  };
}
