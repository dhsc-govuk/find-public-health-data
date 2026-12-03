import { apiRolesOf } from '@fphd/auth';
import { describe, expect, it } from 'vitest';

import type { WebSessionUser } from './oidc-auth.ts';
import { createRequireSessionMiddleware, createSessionContext, getSession } from './session.ts';

const publisher: WebSessionUser = {
  sub: 'user-456',
  roles: apiRolesOf(['data-publisher']),
  teams: ['team-1'],
  teamNames: { 'team-1': 'Team 1' },
  name: 'Sam Taylor',
  webRoles: ['Access'],
};

describe('getSession', () => {
  it('gives the signed-in person the context holds, or nobody', () => {
    expect(getSession(createSessionContext(publisher))).toEqual(publisher);
    expect(getSession(createSessionContext(undefined))).toBeUndefined();
  });
});

describe('session check middleware', () => {
  async function runProtectedRequest(
    user: WebSessionUser | undefined,
    requestUrl = 'https://example.test/manage?view=drafts',
  ): Promise<Response> {
    const context = createSessionContext(user);
    const request = new Request(requestUrl);
    const args = { context, params: {}, pattern: '/manage', request, url: new URL(request.url) };
    const requirePublisher = createRequireSessionMiddleware({
      allows: (session) => session.roles.includes('Indicator.Edit'),
      forbiddenPath: '/access-denied',
      signInPath: '/sign-in',
    });

    const result = await requirePublisher(args, async () => new Response('Publisher content'));

    if (!(result instanceof Response)) throw new Error('The check returned no response');
    return result;
  }

  async function getRedirect(
    user: WebSessionUser | undefined,
    requestUrl?: string,
  ): Promise<Response> {
    try {
      await runProtectedRequest(user, requestUrl);
    } catch (error) {
      if (error instanceof Response) return error;
      throw error;
    }

    throw new Error('Protected request did not redirect');
  }

  it('redirects anonymous users to sign in with the requested internal URL', async () => {
    const response = await getRedirect(undefined);

    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('/sign-in?returnTo=%2Fmanage%3Fview%3Ddrafts');
  });

  it.each([
    [
      'https://example.test/manage.data?view=drafts&_routes=routes%2Fmanage',
      '%2Fmanage%3Fview%3Ddrafts',
    ],
    ['https://example.test/_.data', '%2F'],
  ])(
    'sends a client-side navigation back to its page, not its data request: %s',
    async (url, returnTo) => {
      const response = await getRedirect(undefined, url);

      expect(response.headers.get('Location')).toBe(`/sign-in?returnTo=${returnTo}`);
    },
  );

  it('turns away someone its check refuses', async () => {
    const response = await getRedirect({ ...publisher, roles: ['Access'] });

    expect(response.headers.get('Location')).toBe('/access-denied');
  });

  it('admits someone its check admits', async () => {
    const response = await runProtectedRequest(publisher);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('Publisher content');
  });
});
