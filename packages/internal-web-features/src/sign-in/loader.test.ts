import { apiRolesOf } from '@fphd/auth';
import { createSessionContext } from '@fphd/web-server/session';
import { describe, expect, it } from 'vitest';

import { loadSignInLanding } from './loader.ts';

// The loader reads the person the Express host put in context.
function runLoader(path: string, roles?: readonly string[]) {
  const request = new Request(`https://internal.test${path}`);
  const args = {
    context: createSessionContext(
      roles === undefined
        ? undefined
        : {
            sub: 'test-user',
            roles,
            teams: [],
            teamNames: {},
            name: 'Test User',
            webRoles: ['Access'],
          },
    ),
    params: {},
    pattern: '/',
    request,
    url: new URL(request.url),
  };
  return loadSignInLanding(args);
}

describe('loadSignInLanding', () => {
  it('sends a signed-in user to the dashboard', async () => {
    const result = await runLoader('/', apiRolesOf(['data-publisher']));

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(302);
    expect((result as Response).headers.get('Location')).toBe('/dashboard');
  });

  it('offers a signed-out visitor the sign-in', async () => {
    expect(await runLoader('/')).toEqual({ signInHref: '/sign-in' });
  });

  it('carries the page a signed-out visitor wanted through to the sign-in', async () => {
    expect(await runLoader('/?returnTo=%2Fdashboard%3Fpage%3D2')).toEqual({
      signInHref: '/sign-in?returnTo=%2Fdashboard%3Fpage%3D2',
    });
  });

  it('drops a return address on another site', async () => {
    expect(await runLoader('/?returnTo=https%3A%2F%2Fexample.com%2F')).toEqual({
      signInHref: '/sign-in',
    });
  });
});
