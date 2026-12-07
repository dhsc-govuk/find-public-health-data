import {
  DIRECTORY_REPORT,
  type RequestAuthenticator,
  requireIdentity,
  requireVerifiedIdentity,
} from '@fphd/api-server';
import type { schema } from '@fphd/db';
import { identifyRequest } from '@fphd/express';
import { Router } from 'express';

import { signInSchema } from './contract.ts';
import type { InternalUserRepository } from './repositories.ts';

export const SIGN_INS_PATH = '/api/internal/sign-ins';

export interface SignInsOptions {
  /** The issuer of the tokens the API accepts, which with each person's `oid` identifies them. */
  issuer: string;
  /** The role groups that hold teams in this environment, by group id, with their teams' type. */
  teamParentGroups: Readonly<Record<string, schema.TeamType>>;
}

/**
 * Records that someone has signed in, or that their tokens were renewed, with what Entra says
 * about them, which only a client with `Directory.Report` may report. It records; it doesn't sign
 * anyone in or grant anything, as every other call still needs the person's own token. It answers
 * who they are to FPHD, so the client knows what to offer them.
 *
 * Reporting their own name and reporting their teams' names are separate abilities, because a
 * team's name affects everyone in it. `Directory.Report` allows both. A team counts only when its
 * group and its parent are in the caller's own token, and its parent holds teams in this environment.
 */
export function signInsRouter(
  users: InternalUserRepository,
  session: RequestAuthenticator,
  { issuer, teamParentGroups }: SignInsOptions,
): Router {
  const router = Router();

  router.post(
    SIGN_INS_PATH,
    requireIdentity(session, DIRECTORY_REPORT),
    async (request, response) => {
      const body = signInSchema.safeParse(request.body);

      if (!body.success) {
        response.status(400).json({ error: 'invalid_request' });
        return;
      }

      const identity = requireVerifiedIdentity(response);
      const parentGroupIds = Object.keys(teamParentGroups);
      const teams = body.data.teams.flatMap(({ groupId, name, parentGroupId }) => {
        const type = teamParentGroups[parentGroupId];
        // A team's members are direct members of its parent too, so both are in their token.
        return type !== undefined &&
          identity.groupIds.includes(groupId) &&
          identity.groupIds.includes(parentGroupId)
          ? [{ groupId, name, parentGroupId, type }]
          : [];
      });

      const userId = await users.recordSignIn({
        issuer,
        oid: identity.oid,
        name: body.data.name,
        teams,
      });

      const context = await users.findContext(
        issuer,
        identity.oid,
        identity.groupIds,
        parentGroupIds,
      );

      const teamIds = context?.teamIds ?? [];
      // The guard knows only the Entra identity, so this names the user once FPHD knows them.
      identifyRequest(request, response, { id: userId, roles: identity.roles });
      request.log.info({ teams: teamIds.length }, 'sign-in recorded');

      response.status(200).json({
        userId,
        roles: identity.roles,
        teams: teamIds,
        teamNames: await users.findTeamNames(teamIds),
        scopes: identity.scopes,
      });
    },
  );

  return router;
}
