import { z } from '@fphd/config/zod';

/** What internal-web reports when someone signs in or their tokens are renewed. */
export const signInSchema = z.strictObject({
  /** Their name, from their ID token. */
  name: z.string().trim().min(1).max(256),
  /** Their groups that are teams, as Entra describes them. */
  teams: z
    .array(
      z.strictObject({
        groupId: z.uuid(),
        name: z.string().trim().min(1).max(256),
        parentGroupId: z.uuid(),
      }),
    )
    .max(200),
});

export type SignInReport = z.infer<typeof signInSchema>;

/** Who the person is to FPHD, as the sign-in endpoint answers. */
export const signInAnswerSchema = z.strictObject({
  userId: z.uuid(),
  roles: z.array(z.string()),
  teams: z.array(z.uuid()),
  /** The names of their teams, by team id, for the pages that name them. */
  teamNames: z.record(z.uuid(), z.string()),
  scopes: z.array(z.string()),
});

export type SignInAnswer = z.infer<typeof signInAnswerSchema>;
