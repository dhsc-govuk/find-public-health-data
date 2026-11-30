import { API_ROLES } from './roles.ts';

/**
 * Who a verified access token says the caller is, in the terms FPHD uses. This module is the only
 * code that knows Entra's claim names.
 */
export interface EntraIdentity {
  /** The user's object ID, which is the same in every app registration in the tenant. */
  readonly oid: string;
  /** The app roles the token carries. */
  readonly roles: readonly string[];
  /** The IDs of the security groups the user is in, including any directory roles. */
  readonly groupIds: readonly string[];
  /** The scopes granted to the client that holds the token. */
  readonly scopes: readonly string[];
}

/** A verified token's payload that doesn't describe a user in a way FPHD can use. */
export class UnusableClaimsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnusableClaimsError';
  }
}

function strings(value: unknown, claim: string): readonly string[] {
  if (value === undefined) return [];
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) return value;
  throw new UnusableClaimsError(`The token's ${claim} claim is not a list of strings`);
}

/**
 * Turns a verified access token's payload into an `EntraIdentity`. It refuses a token without
 * `oid`, and one whose groups Entra left out because the user is in too many: nobody using the
 * service should be in more than 200 groups, so the API doesn't follow Entra's link to them.
 */
export function identityFromClaims(
  payload: Readonly<Record<string, unknown>>,
  onUnknownRole: (role: string) => void = () => {},
): EntraIdentity {
  const { oid, roles, groups, scp, _claim_names: claimNames } = payload;

  if (typeof oid !== 'string' || oid === '') {
    throw new UnusableClaimsError('The token has no oid claim');
  }

  if (claimNames !== undefined && groups === undefined) {
    throw new UnusableClaimsError("The token's groups were left out, because there are too many");
  }

  if (scp !== undefined && typeof scp !== 'string') {
    throw new UnusableClaimsError("The token's scp claim is not a string");
  }

  const known: readonly string[] = API_ROLES;
  const roleList = strings(roles, 'roles');

  for (const role of roleList) {
    if (!known.includes(role)) onUnknownRole(role);
  }

  return {
    oid,
    roles: roleList,
    groupIds: strings(groups, 'groups'),
    scopes: scp === undefined || scp === '' ? [] : scp.split(' '),
  };
}
