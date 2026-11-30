import { sql } from 'drizzle-orm';
import { check, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { literals, timestamps, uuidPrimaryKey } from './helpers.ts';

/** The kinds of team, which the role group a team's Entra group sits in decides. */
export const TEAM_TYPES = ['publishing'] as const;

export type TeamType = (typeof TEAM_TYPES)[number];

/**
 * A group of publishers. Entra holds the teams, as groups nested in a role group, and this is
 * FPHD's copy of them, which internal-web brings up to date when a member signs in. Indicators
 * refer to the team's own id, so that a change of directory would only change `entra_group_id`.
 * The rows a migration inserted for local development and tests have no group until one is set.
 */
export const team = pgTable(
  'team',
  {
    id: uuidPrimaryKey(),
    // Entra allows two groups with the same name.
    name: text().notNull(),
    entraGroupId: uuid().unique('team_entra_group_id_unique'),
    type: text({ enum: TEAM_TYPES }),
    // The role group the team's group sits in, which says in which environments it counts.
    parentGroupId: uuid(),
    // When the name, type and parent were last copied from Entra.
    refreshedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [check('team_type_check', sql`${t.type} IN (${literals(TEAM_TYPES)})`)],
);

/** Fingertips, the team imported indicators join, as the seed's do. */
export const IMPORTED_INDICATOR_TEAM_ID = '01a13ca4-5b80-76ba-bda8-93cbb4a49f64';
