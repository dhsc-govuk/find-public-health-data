import { describe, expect, it } from 'vitest';

import {
  canAssignReviewers,
  canBrowseAllIndicators,
  canBrowseOtherTeamsIndicators,
  canConfirmQaCheck,
  canCreateIndicator,
  canCreateIndicatorInTeam,
  canDecideUpdates,
  canEditIndicator,
  canEditIndicators,
  canListIndicators,
  canManage,
  canMoveIndicatorBetweenTeams,
  canReadReviewerNotes,
  canRespondToReview,
  canReviewIndicator,
  canReviewIndicators,
  canSchedulePublication,
  canSeeIndicator,
  canSeeIndicatorHistory,
  canSeeNotesForReviewers,
  canSeeTeamsAndUsers,
  canSubmitIndicator,
  canUseInternalService,
  canWithdrawSubmission,
  canWorkOnIndicator,
  canWriteReviewerNotes,
  type IndicatorAccess,
  indicatorListScope,
  isPublisherWithoutTeam,
  otherTeamsListScope,
  ownTeamsListScope,
  type SessionUser,
  teamsForNewIndicator,
} from './permissions.ts';
import { apiRolesOf, type RoleGroup } from './roles.ts';

const teamA = 'team-a';
const teamB = 'team-b';

function user(sub: string, groups: RoleGroup[], teams: string[] = []): SessionUser {
  return { roles: apiRolesOf(groups), sub, teams };
}

const publisherA = user('publisher-a', ['data-publisher'], [teamA]);
const publisherAB = user('publisher-ab', ['data-publisher'], [teamA, teamB]);
const reviewer = user('reviewer', ['imrg-reviewer']);
const publisherReviewer = user('publisher-reviewer', ['data-publisher', 'imrg-reviewer'], [teamB]);
const manager = user('manager', ['imrg-manager']);
const admin = user('admin', ['core-admin']);
const publisherManager = user('publisher-manager', ['data-publisher', 'imrg-manager'], [teamA]);
const teamless = user('teamless', ['data-publisher']);
const editsAll: SessionUser = {
  roles: ['Access', 'Indicator.Edit.All'],
  sub: 'edits-all',
  teams: [],
};

const inTeamA: IndicatorAccess = { teamId: teamA, reviewerIds: [] };
const inTeamB: IndicatorAccess = { teamId: teamB, reviewerIds: [] };
const assigned: IndicatorAccess = { teamId: teamA, reviewerIds: ['reviewer'] };
const unowned: IndicatorAccess = { teamId: null, reviewerIds: [] };

describe('canWorkOnIndicator', () => {
  it.each([
    ['a publisher in its team', publisherA, inTeamA, true],
    ['a publisher in another team', publisherA, inTeamB, false],
    ['a publisher in two teams', publisherAB, inTeamB, true],
    ['a publisher with no team', teamless, inTeamA, false],
    ['an assigned reviewer', reviewer, assigned, true],
    ['an unassigned reviewer', reviewer, inTeamA, false],
    ['a publisher who reviews, in their team', publisherReviewer, inTeamB, true],
    ['a publisher who reviews, unassigned in another team', publisherReviewer, inTeamA, false],
    ['an IMRG manager', manager, inTeamA, true],
    ['an admin', admin, inTeamB, true],
  ])('answers whether %s works on an indicator', (_who, asking, indicator, expected) => {
    expect(canWorkOnIndicator(asking, indicator)).toBe(expected);
  });
});

describe('canSeeIndicator', () => {
  it.each([
    ['a publisher in its team', publisherA, inTeamA, true],
    ['a publisher in another team', publisherA, inTeamB, true],
    ['a publisher with no team', teamless, inTeamA, true],
    ['an assigned reviewer', reviewer, assigned, true],
    ['an unassigned reviewer', reviewer, inTeamA, false],
    ['a publisher who reviews, unassigned in another team', publisherReviewer, inTeamA, true],
    ['an IMRG manager', manager, inTeamA, true],
    ['an admin', admin, inTeamB, true],
  ])('answers whether %s sees an indicator', (_who, asking, indicator, expected) => {
    expect(canSeeIndicator(asking, indicator)).toBe(expected);
  });

  it('admits everyone canWorkOnIndicator does', () => {
    const users = [publisherA, publisherAB, reviewer, publisherReviewer, manager, admin, teamless];

    for (const asking of users) {
      for (const indicator of [inTeamA, inTeamB, assigned]) {
        if (canWorkOnIndicator(asking, indicator)) {
          expect(canSeeIndicator(asking, indicator), asking.sub).toBe(true);
        }
      }
    }
  });
});

describe('canEditIndicators', () => {
  it('lets a publisher, with or without a team, and anyone who may edit every indicator edit', () => {
    expect(canEditIndicators(publisherA)).toBe(true);
    expect(canEditIndicators(teamless)).toBe(true);
    expect(canEditIndicators(editsAll)).toBe(true);
    expect(canEditIndicators(admin)).toBe(false);
    expect(canEditIndicators(reviewer)).toBe(false);
    expect(canEditIndicators(manager)).toBe(false);
  });
});

describe('canConfirmQaCheck', () => {
  it("lets a publisher do the QA check on their own teams' indicators only", () => {
    expect(canConfirmQaCheck(publisherAB, inTeamB)).toBe(true);
    expect(canConfirmQaCheck(publisherA, inTeamB)).toBe(false);
  });

  it('refuses anyone who may edit every indicator but is not in its team', () => {
    expect(canConfirmQaCheck(editsAll, inTeamB)).toBe(false);
    expect(canConfirmQaCheck(editsAll, unowned)).toBe(false);
  });

  it('refuses everyone for an indicator no team owns', () => {
    expect(canConfirmQaCheck(publisherAB, unowned)).toBe(false);
  });
});

describe('canEditIndicator', () => {
  it("lets a publisher edit their own teams' indicators only", () => {
    expect(canEditIndicator(publisherAB, inTeamB)).toBe(true);
    expect(canEditIndicator(publisherA, inTeamB)).toBe(false);
  });

  it('lets anyone who may edit every indicator edit any, even one no team owns', () => {
    expect(canEditIndicator(editsAll, inTeamB)).toBe(true);
    expect(canEditIndicator(editsAll, unowned)).toBe(true);
  });

  it('lets no publisher edit an indicator no team owns', () => {
    expect(canEditIndicator(publisherAB, unowned)).toBe(false);
  });

  it('lets no one else edit', () => {
    for (const asking of [admin, manager, reviewer]) {
      expect(canEditIndicator(asking, assigned)).toBe(false);
    }
  });
});

describe.each([
  ['canSubmitIndicator', canSubmitIndicator],
  ['canWithdrawSubmission', canWithdrawSubmission],
])('%s', (_name, check) => {
  it("lets a publisher take the step on their own teams' indicators only", () => {
    expect(check(publisherAB, inTeamB)).toBe(true);
    expect(check(publisherA, inTeamB)).toBe(false);
  });

  it('lets anyone who may edit every indicator take it, and no one else', () => {
    expect(check(editsAll, assigned)).toBe(true);
    for (const asking of [admin, manager, reviewer]) {
      expect(check(asking, assigned)).toBe(false);
    }
  });
});

describe('canListIndicators', () => {
  it('lets anyone with access to the environment open the list', () => {
    for (const asking of [publisherA, reviewer, manager, admin]) {
      expect(canListIndicators(asking), asking.sub).toBe(true);
    }
    expect(canListIndicators(user('public-only', []))).toBe(false);
  });
});

describe('canUseInternalService', () => {
  it('lets anyone holding one of the four internal roles use the internal service', () => {
    for (const asking of [publisherA, reviewer, manager, admin]) {
      expect(canUseInternalService(asking), asking.sub).toBe(true);
    }
    expect(canUseInternalService(user('public-only', []))).toBe(false);
  });
});

describe('canCreateIndicator', () => {
  it('lets a publisher with a team create an indicator', () => {
    expect(canCreateIndicator(publisherA)).toBe(true);
    expect(canCreateIndicator(teamless)).toBe(false);
    expect(canCreateIndicator(admin)).toBe(false);
  });
});

describe('teamsForNewIndicator', () => {
  it("offers a publisher's new indicator every one of their teams", () => {
    expect(teamsForNewIndicator(publisherAB)).toEqual([teamA, teamB]);
    expect(teamsForNewIndicator(publisherReviewer)).toEqual([teamB]);
    expect(teamsForNewIndicator(teamless)).toEqual([]);
    expect(teamsForNewIndicator(admin)).toEqual([]);
  });
});

describe('canCreateIndicatorInTeam', () => {
  it('lets a publisher create an indicator in their own teams only', () => {
    expect(canCreateIndicatorInTeam(publisherAB, teamB)).toBe(true);
    expect(canCreateIndicatorInTeam(publisherA, teamB)).toBe(false);
    expect(canCreateIndicatorInTeam(user('team-a-admin', ['core-admin'], [teamA]), teamA)).toBe(
      false,
    );
  });
});

describe('canReviewIndicator', () => {
  it('lets an IMRG reviewer review the indicators assigned to them', () => {
    expect(canReviewIndicator(reviewer, assigned)).toBe(true);
    expect(canReviewIndicator(reviewer, inTeamA)).toBe(false);
    expect(canReviewIndicator(manager, assigned)).toBe(false);
  });
});

describe('canRespondToReview', () => {
  it.each([
    ['an assigned reviewer', reviewer, assigned, true],
    ['an unassigned reviewer', reviewer, inTeamA, false],
    ['a publisher in its team', publisherA, assigned, false],
    ['an IMRG manager', manager, assigned, false],
    ['an admin', admin, assigned, false],
  ])('answers %s', (_who, asking, indicator, expected) => {
    expect(canRespondToReview(asking, indicator)).toBe(expected);
  });
});

describe('canWriteReviewerNotes', () => {
  it.each([
    ['an assigned reviewer', reviewer, assigned, true],
    ['an unassigned reviewer', reviewer, inTeamA, false],
    ['a publisher in its team', publisherA, assigned, false],
    ['an IMRG manager', manager, assigned, false],
    ['an admin', admin, assigned, false],
  ])('answers %s', (_who, asking, indicator, expected) => {
    expect(canWriteReviewerNotes(asking, indicator)).toBe(expected);
  });
});

describe('canReadReviewerNotes', () => {
  // A publisher in team B who is also assigned to review a team B indicator.
  const assignedInOwnTeam: IndicatorAccess = { teamId: teamB, reviewerIds: ['publisher-reviewer'] };

  it.each([
    ['an assigned reviewer', reviewer, assigned, true],
    ['a reviewer assigned in their own team', publisherReviewer, assignedInOwnTeam, true],
    ['an IMRG manager', manager, inTeamA, true],
    ['an admin', admin, inTeamA, true],
    ['an unassigned reviewer', reviewer, inTeamA, false],
    ['a publisher in its team', publisherA, assigned, false],
    ['a reviewer who publishes in its team, unassigned', publisherReviewer, inTeamB, false],
  ])('answers %s with %s', (_who, asking, indicator, expected) => {
    expect(canReadReviewerNotes(asking, indicator)).toBe(expected);
  });
});

describe('canSeeNotesForReviewers', () => {
  // A publisher in team B who is also assigned to review a team B indicator.
  const assignedInOwnTeam: IndicatorAccess = { teamId: teamB, reviewerIds: ['publisher-reviewer'] };

  it.each([
    ['an IMRG manager', manager, inTeamA, true],
    ['an admin', admin, inTeamA, true],
    ['a publisher in its team', publisherA, inTeamA, true],
    ['an assigned reviewer', reviewer, assigned, true],
    ['a reviewer assigned in their own team', publisherReviewer, assignedInOwnTeam, true],
    ['a publisher in another team', publisherA, inTeamB, false],
    ['an unassigned reviewer', reviewer, inTeamA, false],
    ['a reviewer who publishes in another team, unassigned', publisherReviewer, inTeamA, false],
  ])('answers %s with %s', (_who, asking, indicator, expected) => {
    expect(canSeeNotesForReviewers(asking, indicator)).toBe(expected);
  });
});

describe('canSeeIndicatorHistory', () => {
  // A publisher in team B who is also assigned to review a team B indicator.
  const assignedInOwnTeam: IndicatorAccess = { teamId: teamB, reviewerIds: ['publisher-reviewer'] };
  const assignedToPublisherReviewer: IndicatorAccess = {
    teamId: teamA,
    reviewerIds: ['publisher-reviewer'],
  };

  it.each([
    ['an IMRG manager', true, manager, inTeamA],
    ['an admin', true, admin, inTeamA],
    ['a publisher in its team', true, publisherA, inTeamA],
    ['an assigned reviewer', true, reviewer, assigned],
    ['a reviewer assigned in their own team', true, publisherReviewer, assignedInOwnTeam],
    [
      'a reviewer who publishes in another team, assigned',
      true,
      publisherReviewer,
      assignedToPublisherReviewer,
    ],
    ['a publisher in another team', false, publisherA, inTeamB],
    ['an unassigned reviewer', false, reviewer, inTeamA],
    ['a reviewer who publishes in another team, unassigned', false, publisherReviewer, inTeamA],
  ])('answers %s with %s', (_who, expected, asking, indicator) => {
    expect(canSeeIndicatorHistory(asking, indicator)).toBe(expected);
  });

  it("admits whoever canWorkOnIndicator does, so another team's publisher is refused", () => {
    const users = [
      publisherA,
      publisherAB,
      reviewer,
      publisherReviewer,
      manager,
      admin,
      publisherManager,
      teamless,
    ];
    const indicators = [inTeamA, inTeamB, assigned, assignedInOwnTeam, assignedToPublisherReviewer];

    for (const asking of users) {
      for (const indicator of indicators) {
        expect(canSeeIndicatorHistory(asking, indicator), asking.sub).toBe(
          canWorkOnIndicator(asking, indicator),
        );
      }
    }
  });
});

describe('the role-wide checks', () => {
  it('lets an IMRG reviewer, whatever else they hold, be assigned indicators to review', () => {
    expect(canReviewIndicators(reviewer)).toBe(true);
    expect(canReviewIndicators(publisherReviewer)).toBe(true);
    expect(canReviewIndicators(manager)).toBe(false);
    expect(canReviewIndicators(publisherA)).toBe(false);
  });

  it('lets an IMRG manager assign reviewers', () => {
    expect(canAssignReviewers(manager)).toBe(true);
    expect(canAssignReviewers(admin)).toBe(false);
  });

  it('lets an admin, and no one else, manage the shared content', () => {
    expect(canManage(admin)).toBe(true);
    for (const asking of [publisherAB, manager, reviewer]) {
      expect(canManage(asking), asking.sub).toBe(false);
    }
  });

  it("lets a publisher who is not on the core team browse other teams' indicators apart", () => {
    expect(canBrowseOtherTeamsIndicators(publisherA)).toBe(true);
    expect(canBrowseOtherTeamsIndicators(publisherReviewer)).toBe(true);
    expect(canBrowseOtherTeamsIndicators(publisherManager)).toBe(true);
    expect(canBrowseOtherTeamsIndicators(teamless)).toBe(true);
    for (const asking of [
      user('admin-publisher', ['core-admin', 'data-publisher'], [teamA]),
      admin,
    ]) {
      expect(canBrowseOtherTeamsIndicators(asking), asking.sub).toBe(false);
    }
    for (const asking of [manager, reviewer]) {
      expect(canBrowseOtherTeamsIndicators(asking), asking.sub).toBe(false);
    }
  });

  it('counts a publisher in no team as one whose account is not set up', () => {
    expect(isPublisherWithoutTeam(teamless)).toBe(true);
    for (const asking of [
      publisherA,
      publisherReviewer,
      user('admin-publisher', ['core-admin', 'data-publisher']),
      editsAll,
      manager,
      reviewer,
      admin,
    ]) {
      expect(isPublisherWithoutTeam(asking), asking.sub).toBe(false);
    }
  });

  it('lets the core team, and no one else, browse every indicator from the dashboard', () => {
    expect(canBrowseAllIndicators(admin)).toBe(true);
    for (const asking of [publisherAB, manager, publisherManager, reviewer]) {
      expect(canBrowseAllIndicators(asking), asking.sub).toBe(false);
    }
  });

  it("lets an admin, and no one else, confirm and change an indicator's publication date", () => {
    expect(canSchedulePublication(admin)).toBe(true);
    for (const asking of [publisherAB, publisherReviewer, manager, reviewer]) {
      expect(canSchedulePublication(asking), asking.sub).toBe(false);
    }
  });

  it('lets an admin, and no one else, decide what happens to a submitted update', () => {
    expect(canDecideUpdates(admin)).toBe(true);
    for (const asking of [publisherAB, publisherReviewer, manager, reviewer]) {
      expect(canDecideUpdates(asking), asking.sub).toBe(false);
    }
  });

  it('lets an admin move indicators and see teams and users', () => {
    expect(canMoveIndicatorBetweenTeams(admin)).toBe(true);
    expect(canSeeTeamsAndUsers(admin)).toBe(true);
    expect(canMoveIndicatorBetweenTeams(publisherAB)).toBe(false);
    expect(canSeeTeamsAndUsers(manager)).toBe(false);
  });
});

describe('indicatorListScope', () => {
  it.each([
    ['an admin', admin, { all: true }],
    ['an IMRG manager', manager, { all: true }],
    ['a publisher', publisherAB, { all: true }],
    ['a publisher who reviews', publisherReviewer, { all: true }],
    ['a publisher with no team', teamless, { all: true }],
    ['an IMRG reviewer', reviewer, { all: false, teamIds: [] }],
  ])('scopes the list %s sees', (_who, asking, expected) => {
    expect(indicatorListScope(asking)).toEqual(expected);
  });

  it('holds what canSeeIndicator allows while no reviewer is assigned', () => {
    const users = [publisherA, publisherAB, reviewer, publisherReviewer, manager, admin, teamless];

    for (const asking of users) {
      const scope = indicatorListScope(asking);
      for (const indicator of [inTeamA, inTeamB]) {
        const listed =
          scope.all || (indicator.teamId !== null && scope.teamIds.includes(indicator.teamId));
        expect(listed, asking.sub).toBe(canSeeIndicator(asking, indicator));
      }
    }
  });
});

describe('ownTeamsListScope', () => {
  it.each([
    ['a publisher', publisherAB, [teamA, teamB]],
    ['a publisher who manages IMRG', publisherManager, [teamA]],
    ['an IMRG manager', manager, []],
    ['an admin', admin, []],
  ])("scopes the list to %s's own teams", (_who, asking, teamIds) => {
    expect(ownTeamsListScope(asking)).toEqual({ all: false, teamIds });
  });
});

describe('otherTeamsListScope', () => {
  it.each([
    ['a publisher', publisherAB, { all: true, exceptTeamIds: [teamA, teamB] }],
    ['a publisher who reviews', publisherReviewer, { all: true, exceptTeamIds: [teamB] }],
    ['a publisher with no team', teamless, { all: true, exceptTeamIds: [] }],
    ['an IMRG manager', manager, { all: true, exceptTeamIds: [] }],
    ['an IMRG reviewer', reviewer, { all: false, teamIds: [] }],
  ])("scopes the list to the indicators outside %s's own teams", (_who, asking, expected) => {
    expect(otherTeamsListScope(asking)).toEqual(expected);
  });
});
