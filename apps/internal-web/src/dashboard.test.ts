import { apiRolesOf } from '@fphd/auth';
import { createSessionContext } from '@fphd/web-server/session';
import { describe, expect, it } from 'vitest';

import { middleware } from './dashboard.tsx';

/** Where the dashboard layout sends a user holding these roles: through, or elsewhere. */
async function outcome(roles: readonly string[]): Promise<string> {
  const request = new Request('https://internal.test/dashboard');
  const args = {
    context: createSessionContext({
      sub: 'test-user',
      roles,
      teams: [],
      teamNames: {},
      name: 'Test User',
      webRoles: ['Access'],
    }),
    params: {},
    pattern: '/dashboard',
    request,
    url: new URL(request.url),
  };
  const [requireLister] = middleware;
  if (requireLister === undefined) throw new Error('The dashboard layout has no middleware');

  try {
    const admitted = await requireLister(args, async () => new Response('Dashboard'));
    return admitted instanceof Response ? await admitted.text() : 'no response';
  } catch (error) {
    if (error instanceof Response) return error.headers.get('Location') ?? '';
    throw error;
  }
}

describe('the dashboard layout', () => {
  it.each([
    ['a publisher', apiRolesOf(['data-publisher'])],
    ['an IMRG manager', apiRolesOf(['imrg-manager'])],
    ['an IMRG reviewer', apiRolesOf(['imrg-reviewer'])],
    ['an admin', apiRolesOf(['core-admin'])],
  ])('admits %s', async (_who, roles) => {
    expect(await outcome(roles)).toBe('Dashboard');
  });

  it('turns away a user holding none of the four internal roles', async () => {
    expect(await outcome([])).toBe('/access-denied');
  });
});
