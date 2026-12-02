/**
 * The app roles that internal-api's Entra registration defines, which arrive in its access token.
 * The infra repo's `identity/` Terraform defines the same names and can't import these, so the
 * two lists must be kept in step by hand.
 */
export const API_ROLES = [
  'Access',
  'Indicator.ReadOverview.All',
  'Indicator.Read.All',
  'Indicator.Create',
  'Indicator.Edit',
  'Indicator.Edit.All',
  'Indicator.Archive',
  'Indicator.Archive.All',
  'Indicator.Tag',
  'Indicator.Tag.All',
  'Indicator.ProposeDate',
  'Indicator.ProposeDate.All',
  'Indicator.ApproveDate',
  'Indicator.SetUpdateVisibility',
  'Indicator.SetReviewRequirement',
  'Indicator.MoveTeam',
  'Indicator.AssignReviewers',
  'Indicator.Review',
  'Indicator.AssignToViewers',
  'Indicator.ReadAssigned',
  'Topic.Edit',
  'Taxonomy.Edit',
  'Team.Read.All',
  'Analytics.Read',
] as const;

export type ApiRole = (typeof API_ROLES)[number];

/**
 * The app roles that internal-web's Entra registration defines, which arrive in its ID token.
 * Only internal-web checks them. As with `API_ROLES`, `identity/` defines the same names.
 */
export const WEB_ROLES = [
  'Access',
  'User.Read.All',
  'User.Create',
  'User.Edit',
  'RoleGroup.Edit',
  'User.Delete',
  'Team.Create',
  'Team.Edit',
  'Team.Delete',
] as const;

export type WebRole = (typeof WEB_ROLES)[number];

/**
 * The role groups, by the keys `identity/` gives them. App roles are assigned to these groups,
 * and people get the roles of the groups they're direct members of.
 */
export const ROLE_GROUPS = [
  'data-publisher',
  'imrg-reviewer',
  'imrg-manager',
  'core-admin',
  'viewer',
  'test-publishers',
  'developers',
] as const;

export type RoleGroup = (typeof ROLE_GROUPS)[number];

const DATA_PUBLISHER_ROLES: readonly ApiRole[] = [
  'Access',
  'Indicator.ReadOverview.All',
  'Indicator.Create',
  'Indicator.Edit',
  'Indicator.Archive',
  'Indicator.Tag',
  'Indicator.ProposeDate',
  'Analytics.Read',
];

/**
 * The API roles each role group holds, as `identity/` assigns them. Entra decides this in a
 * deployed environment; the fake users and the mock OIDC server use it to hand out the same roles
 * locally. `Access` is shown here for every group, though `identity/` gives it only in the
 * environments each group may use.
 */
export const ROLE_GROUP_API_ROLES: Readonly<Record<RoleGroup, readonly ApiRole[]>> = {
  'data-publisher': DATA_PUBLISHER_ROLES,
  'imrg-reviewer': ['Access', 'Indicator.Review', 'Analytics.Read'],
  'imrg-manager': [
    'Access',
    'Indicator.ReadOverview.All',
    'Indicator.Read.All',
    'Indicator.AssignReviewers',
    'Analytics.Read',
  ],
  // The roles and permissions document gives the core team `Indicator.Edit.All`, `.Archive.All`,
  // `.Tag.All` and `.ProposeDate.All` as well. They're left out for now, so that the core team
  // keeps today's view, until the service is ready for them to edit any indicator.
  'core-admin': [
    'Access',
    'Indicator.ReadOverview.All',
    'Indicator.Read.All',
    'Indicator.ApproveDate',
    'Indicator.SetUpdateVisibility',
    'Indicator.SetReviewRequirement',
    'Indicator.MoveTeam',
    'Indicator.AssignToViewers',
    'Topic.Edit',
    'Taxonomy.Edit',
    'Team.Read.All',
    'Analytics.Read',
  ],
  viewer: ['Access', 'Indicator.ReadAssigned'],
  'test-publishers': DATA_PUBLISHER_ROLES,
  developers: API_ROLES,
};

/** The web app roles each role group holds, as `identity/` assigns them. */
export const ROLE_GROUP_WEB_ROLES: Readonly<Record<RoleGroup, readonly WebRole[]>> = {
  'data-publisher': ['Access'],
  'imrg-reviewer': ['Access'],
  'imrg-manager': ['Access'],
  'core-admin': WEB_ROLES,
  viewer: ['Access'],
  'test-publishers': ['Access'],
  developers: WEB_ROLES,
};

/** The API roles that membership of the given role groups gives, without repeats. */
export function apiRolesOf(groups: readonly RoleGroup[]): ApiRole[] {
  return [...new Set(groups.flatMap((group) => ROLE_GROUP_API_ROLES[group]))];
}

/** The web app roles that membership of the given role groups gives, without repeats. */
export function webRolesOf(groups: readonly RoleGroup[]): WebRole[] {
  return [...new Set(groups.flatMap((group) => ROLE_GROUP_WEB_ROLES[group]))];
}

/**
 * Entra group ids for the role groups, which the mock OIDC server and the fake directory use
 * locally and in tests. They're made up, except Test publishers', which is the real group's, as
 * `TEST_PUBLISHERS_GROUP_ID` is. In a deployed environment the groups' ids come from `identity/`.
 */
export const FAKE_ROLE_GROUP_IDS: Readonly<Record<RoleGroup, string>> = {
  'data-publisher': '01a22cc1-3bb1-76c9-822d-4a94eb7f6478',
  'imrg-reviewer': '01a22cc1-3bb1-76c9-822d-4d86c81a0b18',
  'imrg-manager': '01a22cc1-3bb1-76c9-822d-528ae97e7033',
  'core-admin': '01a22cc1-3bb1-76c9-822d-5606f29439c2',
  viewer: '01a22cc1-3bb1-76c9-822d-590e24f1460f',
  'test-publishers': '044a6430-5ef2-41d7-848c-fb86fa47bcd3',
  developers: '01a22cc1-3bb2-71fe-b4b5-e566db8e0ba5',
};
