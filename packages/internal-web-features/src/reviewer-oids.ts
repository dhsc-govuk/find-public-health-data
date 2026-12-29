import type { Directory } from '@fphd/web-server/directory';
import { createContext } from 'react-router';

/** Finds the Entra object ids of everyone who may be chosen as a reviewer now. */
export type ReviewerOidsReader = () => Promise<string[]>;

/** The app sets it on every request. The API takes the list, because it never asks Entra itself. */
export const reviewerOidsContext = createContext<ReviewerOidsReader>();

/**
 * Reads the members of the groups that review indicators in this environment. It asks the
 * directory each time, so someone removed from a group can't be chosen from then on.
 */
export function createReviewerOidsReader(
  directory: Pick<Directory, 'memberIds'>,
  groupIds: readonly string[],
): ReviewerOidsReader {
  return async () => {
    const members = await Promise.all(groupIds.map((groupId) => directory.memberIds(groupId)));
    return [...new Set(members.flat())];
  };
}
