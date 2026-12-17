// No @fphd/ui imports here, so the loader and action unit-test without the jsdom the components need.
import type { Team } from '@fphd/auth';
import { getSession } from '@fphd/web-server/session';
import { type ActionFunctionArgs, type LoaderFunctionArgs, redirect } from 'react-router';

import type { FormRefusal } from '../form/form-refusal.ts';
import { newIndicatorTeams } from '../new-indicator-team.ts';
import { NEW_INDICATOR_PATH, newIndicatorPath } from '../publish-paths.ts';

export const TEAM_FIELD = 'team';

export type IndicatorTeamFailure = FormRefusal<typeof TEAM_FIELD>;

const CHOOSE_A_TEAM = 'Select which team should own this indicator';

/**
 * The user's teams to choose from, named as the API named them when they signed in. With only one
 * there is no choice, so the name page is next. The name page and the API accept any of the
 * session's teams, so the page offers every one.
 */
function teamsToChooseFrom(context: LoaderFunctionArgs['context']): readonly Team[] {
  const teams = newIndicatorTeams(context);

  if (teams.length < 2) throw redirect(NEW_INDICATOR_PATH);

  const names = getSession(context)?.teamNames ?? {};
  return teams.map((id) => {
    const name = names[id];
    if (name === undefined) throw new Error(`The session has no name for team ${id}`);
    return { id, name };
  });
}

export function loadIndicatorTeam({ context }: LoaderFunctionArgs) {
  return { teams: teamsToChooseFrom(context) };
}

/** Carries the chosen team to the name page, where the indicator is created in it. */
export async function chooseIndicatorTeam({
  context,
  request,
}: ActionFunctionArgs): Promise<IndicatorTeamFailure | Response> {
  const teams = teamsToChooseFrom(context);
  const chosen = (await request.formData()).get(TEAM_FIELD);
  const team = teams.find(({ id }) => id === chosen);

  if (team === undefined) return { fieldErrors: { [TEAM_FIELD]: CHOOSE_A_TEAM } };

  return redirect(newIndicatorPath(team.id));
}
