import { describe, expect, it } from 'vitest';

import { identityFromClaims, UnusableClaimsError } from './claims.ts';

const oid = '01a22c9c-c325-705b-80e5-2123f786337e';

describe('identityFromClaims', () => {
  it("reads the user's oid, roles, groups and scopes", () => {
    expect(
      identityFromClaims({
        oid,
        roles: ['Access', 'Indicator.Edit'],
        groups: ['group-1', 'group-2'],
        scp: 'access_as_user Directory.Report',
        sub: 'differs-for-each-app',
      }),
    ).toEqual({
      oid,
      roles: ['Access', 'Indicator.Edit'],
      groupIds: ['group-1', 'group-2'],
      scopes: ['access_as_user', 'Directory.Report'],
    });
  });

  it('gives a user without roles, groups or scopes none of each', () => {
    expect(identityFromClaims({ oid })).toEqual({ oid, roles: [], groupIds: [], scopes: [] });
  });

  it('refuses a token without an oid', () => {
    expect(() => identityFromClaims({ sub: 'someone' })).toThrow(UnusableClaimsError);
  });

  it('refuses a token whose groups were left out because there are too many', () => {
    expect(() =>
      identityFromClaims({ oid, _claim_names: { groups: 'src1' }, _claim_sources: {} }),
    ).toThrow(/too many/);
  });

  it('refuses roles or groups that are not lists of strings', () => {
    expect(() => identityFromClaims({ oid, roles: 'Access' })).toThrow(UnusableClaimsError);
    expect(() => identityFromClaims({ oid, groups: [1] })).toThrow(UnusableClaimsError);
  });

  it('reports a role it does not know, which shows the code and identity/ have drifted apart', () => {
    const unknown: string[] = [];

    identityFromClaims({ oid, roles: ['Access', 'Indicators.Edit'] }, (role) => unknown.push(role));

    expect(unknown).toEqual(['Indicators.Edit']);
  });
});
