import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  boolSchema,
  environmentNameFor,
  isDeployedEnv,
  isDevClassEnv,
  loadSignInWebServerConfig,
  loadWebServerConfig,
  logEnvFields,
  parseEnv,
  portSchema,
  resolveLog,
  resolveShutdown,
  revisionHeaderFor,
  serverEnvFields,
} from './env.ts';

describe('portSchema', () => {
  it('parses a valid port from env text', () => {
    expect(portSchema.parse('5433')).toBe(5433);
    expect(portSchema.parse('1')).toBe(1);
    expect(portSchema.parse('65535')).toBe(65_535);
  });

  it('rejects non-numeric values rather than passing NaN to a driver', () => {
    expect(() => portSchema.parse('abc')).toThrow();
  });

  it('rejects out-of-range and non-integer ports', () => {
    expect(() => portSchema.parse('0')).toThrow();
    expect(() => portSchema.parse('-1')).toThrow();
    expect(() => portSchema.parse('65536')).toThrow();
    expect(() => portSchema.parse('5432.5')).toThrow();
  });
});

describe('boolSchema', () => {
  it("parses 'true' and '1' as true", () => {
    expect(boolSchema.parse('true')).toBe(true);
    expect(boolSchema.parse('1')).toBe(true);
  });

  it("parses 'false' and '0' as false", () => {
    expect(boolSchema.parse('false')).toBe(false);
    expect(boolSchema.parse('0')).toBe(false);
  });

  it('rejects anything else instead of coercing it to true', () => {
    expect(() => boolSchema.parse('yes')).toThrow();
    expect(() => boolSchema.parse('TRUE')).toThrow();
    expect(() => boolSchema.parse('2')).toThrow();
  });
});

describe('isDevClassEnv', () => {
  it('allows the environments whose data is disposable', () => {
    expect(isDevClassEnv('local')).toBe(true);
    expect(isDevClassEnv('test')).toBe(true);
    expect(isDevClassEnv('dev')).toBe(true);
  });

  it('refuses the environments that hold data to keep, and an unset value', () => {
    expect(isDevClassEnv('preview')).toBe(false);
    expect(isDevClassEnv('production')).toBe(false);
    expect(isDevClassEnv(undefined)).toBe(false);
  });
});

describe('isDeployedEnv', () => {
  it('treats a developer machine and a test run as the same thing', () => {
    expect(isDeployedEnv('local')).toBe(false);
    expect(isDeployedEnv('test')).toBe(false);
  });

  it('treats every other environment as deployed', () => {
    expect(isDeployedEnv('dev')).toBe(true);
    expect(isDeployedEnv('preview')).toBe(true);
    expect(isDeployedEnv('production')).toBe(true);
  });
});

describe('environmentNameFor', () => {
  it('names the deployed dev and test environments', () => {
    expect(environmentNameFor('dev')).toBe('Dev');
    expect(environmentNameFor('preview')).toBe('Test');
  });

  it('names no environment for the live service, a developer machine or a test run', () => {
    expect(environmentNameFor('production')).toBeUndefined();
    expect(environmentNameFor('local')).toBeUndefined();
    expect(environmentNameFor('test')).toBeUndefined();
  });
});

describe('revisionHeaderFor', () => {
  const sha = 'f3c1a0d5e2b4c6d8e0f1a2b3c4d5e6f7a8b9c0d1';

  it('sends the commit from the deployed dev and test environments', () => {
    expect(revisionHeaderFor('dev', sha)).toBe(sha);
    expect(revisionHeaderFor('preview', sha)).toBe(sha);
  });

  it('sends nothing from the live service, a developer machine or a test run', () => {
    expect(revisionHeaderFor('production', sha)).toBeUndefined();
    expect(revisionHeaderFor('local', sha)).toBeUndefined();
    expect(revisionHeaderFor('test', sha)).toBeUndefined();
  });
});

describe('serverEnvFields', () => {
  const schema = z.object(serverEnvFields({ port: 4000 }));

  it('defaults to all interfaces with the given port', () => {
    expect(schema.parse({ APP_ENV: 'local' })).toEqual({
      APP_ENV: 'local',
      HOST: '0.0.0.0',
      PORT: 4000,
      SHUTDOWN_GRACE_PERIOD_MS: 25_000,
      REVISION: 'unknown',
    });
  });

  it('reads overrides from the environment', () => {
    expect(
      schema.parse({
        APP_ENV: 'preview',
        HOST: '127.0.0.1',
        PORT: '8080',
        SHUTDOWN_GRACE_PERIOD_MS: '60000',
        REVISION: 'f3c1a0d5e2b4c6d8e0f1a2b3c4d5e6f7a8b9c0d1',
      }),
    ).toEqual({
      APP_ENV: 'preview',
      HOST: '127.0.0.1',
      PORT: 8080,
      SHUTDOWN_GRACE_PERIOD_MS: 60_000,
      REVISION: 'f3c1a0d5e2b4c6d8e0f1a2b3c4d5e6f7a8b9c0d1',
    });
  });

  it('requires APP_ENV rather than assuming the environment it relaxes everything for', () => {
    expect(() => schema.parse({})).toThrow();
  });

  it('rejects unknown environments', () => {
    expect(() => schema.parse({ APP_ENV: 'qa' })).toThrow();
  });

  it('rejects a grace period too short to have phases at all', () => {
    expect(() => schema.parse({ APP_ENV: 'local', SHUTDOWN_GRACE_PERIOD_MS: '0' })).toThrow();
  });
});

describe('resolveShutdown', () => {
  const budget = { SHUTDOWN_GRACE_PERIOD_MS: 25_000 };

  it('drains only where something is routing to the process', () => {
    expect(resolveShutdown('local', budget).drainDelayMs).toBe(0);
    expect(resolveShutdown('test', budget).drainDelayMs).toBe(0);
    expect(resolveShutdown('production', budget).drainDelayMs).toBe(5_000);
  });

  it('takes the drain from the environment over either default', () => {
    expect(resolveShutdown('production', { ...budget, SHUTDOWN_DRAIN_MS: 250 }).drainDelayMs).toBe(
      250,
    );
  });

  // The drain comes out of the budget rather than adding to it, so one that fills it leaves
  // nothing to finish in-flight work in.
  it('refuses a drain that leaves the stop no time to stop in', () => {
    expect(() =>
      resolveShutdown('production', {
        SHUTDOWN_DRAIN_MS: 30_000,
        SHUTDOWN_GRACE_PERIOD_MS: 25_000,
      }),
    ).toThrow(/SHUTDOWN_DRAIN_MS/);
  });
});

describe('logEnvFields', () => {
  const schema = z.object(logEnvFields);

  it('leaves every field for resolveLog to derive', () => {
    expect(schema.parse({})).toEqual({});
  });

  it('accepts pino level names and boolean text', () => {
    expect(
      schema.parse({ LOG_LEVEL: 'debug', LOG_PRETTY: '1', LOG_REQUEST_DETAILS: 'true' }),
    ).toEqual({
      LOG_LEVEL: 'debug',
      LOG_PRETTY: true,
      LOG_REQUEST_DETAILS: true,
    });
  });

  it('rejects unknown level names', () => {
    expect(() => schema.parse({ LOG_LEVEL: 'verbose' })).toThrow();
  });
});

describe('resolveLog', () => {
  it.each(['production', 'preview'] as const)('defaults to info under %s', (appEnv) => {
    expect(resolveLog(appEnv, {})).toEqual({
      level: 'info',
      pretty: false,
      requestDetails: false,
    });
  });

  it.each(['local', 'test', 'dev'] as const)('defaults to debug under %s', (appEnv) => {
    expect(resolveLog(appEnv, {}).level).toBe('debug');
  });

  it('takes LOG_LEVEL over the default', () => {
    expect(resolveLog('production', { LOG_LEVEL: 'trace' }).level).toBe('trace');
    expect(resolveLog('local', { LOG_LEVEL: 'warn' }).level).toBe('warn');
  });

  it('pretty-prints only under local, and only unless LOG_PRETTY turns it off', () => {
    expect(resolveLog('local', {}).pretty).toBe(true);
    expect(resolveLog('local', { LOG_PRETTY: false }).pretty).toBe(false);
    expect(resolveLog('dev', { LOG_PRETTY: true }).pretty).toBe(false);
  });

  it('prints request details only in pretty output, and only when LOG_REQUEST_DETAILS asks', () => {
    expect(resolveLog('local', {}).requestDetails).toBe(false);
    expect(resolveLog('local', { LOG_REQUEST_DETAILS: true }).requestDetails).toBe(true);
    expect(
      resolveLog('local', { LOG_PRETTY: false, LOG_REQUEST_DETAILS: true }).requestDetails,
    ).toBe(false);
    expect(resolveLog('dev', { LOG_REQUEST_DETAILS: true }).requestDetails).toBe(false);
  });
});

describe('parseEnv', () => {
  const schema = z.object({
    PORT: portSchema.default(4000),
    SECRET: z.string().min(1),
  });

  it('returns the typed, defaulted result', () => {
    expect(parseEnv(schema, { PORT: '4100', SECRET: 's3cret' })).toEqual({
      PORT: 4100,
      SECRET: 's3cret',
    });
    expect(parseEnv(schema, { SECRET: 's3cret' })).toEqual({ PORT: 4000, SECRET: 's3cret' });
  });

  it('treats blank values as unset so defaults still apply', () => {
    expect(parseEnv(schema, { PORT: '', SECRET: 's3cret' })).toEqual({
      PORT: 4000,
      SECRET: 's3cret',
    });
    expect(parseEnv(schema, { PORT: '   ', SECRET: 's3cret' })).toEqual({
      PORT: 4000,
      SECRET: 's3cret',
    });
  });

  it('names the missing variable and points at .env.example', () => {
    expect(() => parseEnv(schema, {})).toThrow(/SECRET/);
    expect(() => parseEnv(schema, {})).toThrow(/\.env\.example/);
  });

  it('reports every problem in one error', () => {
    expect(() => parseEnv(schema, { PORT: 'abc' })).toThrow(/PORT[\s\S]*SECRET/);
  });

  it('ignores env vars the schema does not mention', () => {
    expect(parseEnv(schema, { SECRET: 's3cret', UNRELATED: 'x' })).toEqual({
      PORT: 4000,
      SECRET: 's3cret',
    });
  });
});

describe('loadWebServerConfig', () => {
  const defaults = { port: 3000, apiUrl: 'http://localhost:4000' };

  it('uses the app port, api url and local logging defaults', () => {
    expect(loadWebServerConfig({ APP_ENV: 'local' }, defaults)).toEqual({
      offersDevTools: true,
      development: false,
      host: '0.0.0.0',
      port: 3000,
      revision: 'unknown',
      apiUrl: 'http://localhost:4000',
      apiUploadTimeoutMs: undefined,
      trustedProxyHops: 2,
      searchPageSize: 50,
      log: { level: 'debug', pretty: true, requestDetails: false },
      shutdown: { drainDelayMs: 0, gracePeriodMs: 25_000 },
    });
  });

  it.each([
    ['local', true],
    ['test', true],
    ['dev', true],
    ['preview', false],
    ['production', false],
  ])('offers development tools under APP_ENV %s: %s', (appEnv, offered) => {
    expect(loadWebServerConfig({ APP_ENV: appEnv }, defaults).offersDevTools).toBe(offered);
  });

  it('parses runtime and logging configuration', () => {
    expect(
      loadWebServerConfig(
        {
          APP_ENV: 'preview',
          HOST: '127.0.0.1',
          NODE_ENV: 'development',
          PORT: '8080',
          REVISION: 'f3c1a0d5e2b4c6d8e0f1a2b3c4d5e6f7a8b9c0d1',
          API_URL: 'http://api.internal:9000',
          API_UPLOAD_TIMEOUT_MS: '45000',
          TRUSTED_PROXY_HOPS: '1',
          SEARCH_PAGE_SIZE: '10',
          LOG_LEVEL: 'debug',
          LOG_PRETTY: '1',
        },
        defaults,
      ),
    ).toEqual({
      offersDevTools: false,
      environmentName: 'Test',
      development: true,
      host: '127.0.0.1',
      port: 8080,
      revision: 'f3c1a0d5e2b4c6d8e0f1a2b3c4d5e6f7a8b9c0d1',
      revisionHeader: 'f3c1a0d5e2b4c6d8e0f1a2b3c4d5e6f7a8b9c0d1',
      apiUrl: 'http://api.internal:9000',
      apiUploadTimeoutMs: 45_000,
      trustedProxyHops: 1,
      searchPageSize: 10,
      log: { level: 'debug', pretty: false, requestDetails: false },
      shutdown: { drainDelayMs: 5_000, gracePeriodMs: 25_000 },
    });
  });

  it.each(['0', '-5', '2.5', 'ten', '201'])('rejects a search page size of %j', (size) => {
    expect(() =>
      loadWebServerConfig({ APP_ENV: 'local', SEARCH_PAGE_SIZE: size }, defaults),
    ).toThrow(/SEARCH_PAGE_SIZE/);
  });

  it('reads the feedback mailbox, which is optional', () => {
    expect(
      loadWebServerConfig({ APP_ENV: 'local', FEEDBACK_MAILBOX: 'feedback@example.com' }, defaults)
        .feedbackMailbox,
    ).toBe('feedback@example.com');
    expect(loadWebServerConfig({ APP_ENV: 'local' }, defaults).feedbackMailbox).toBeUndefined();
  });

  it('rejects a feedback mailbox that is not an email address', () => {
    expect(() =>
      loadWebServerConfig({ APP_ENV: 'local', FEEDBACK_MAILBOX: 'feedback' }, defaults),
    ).toThrow(/FEEDBACK_MAILBOX/);
  });

  it('takes no session secret, as public-web has no sign-in', () => {
    expect(loadWebServerConfig({ APP_ENV: 'local' }, defaults)).not.toHaveProperty('session');
  });

  it('requires APP_ENV', () => {
    expect(() => loadWebServerConfig({}, defaults)).toThrow(/APP_ENV/);
  });

  it('strips a trailing slash from the api url so callers can build paths without doubling it', () => {
    expect(
      loadWebServerConfig({ APP_ENV: 'local', API_URL: 'http://api.internal:9000/' }, defaults)
        .apiUrl,
    ).toBe('http://api.internal:9000');
  });

  it.each(['-1', '1.5', 'two'])('rejects %s trusted proxy hops', (value) => {
    expect(() =>
      loadWebServerConfig({ APP_ENV: 'local', TRUSTED_PROXY_HOPS: value }, defaults),
    ).toThrow(/TRUSTED_PROXY_HOPS/);
  });

  it('rejects an invalid api url', () => {
    expect(() => loadWebServerConfig({ APP_ENV: 'local', API_URL: 'not-a-url' }, defaults)).toThrow(
      /API_URL/,
    );
  });

  it('leaves basic auth off when neither credential is set', () => {
    expect(loadWebServerConfig({ APP_ENV: 'local' }, defaults).basicAuth).toBe(undefined);
  });

  it('turns basic auth on when both credentials are set', () => {
    expect(
      loadWebServerConfig(
        {
          APP_ENV: 'dev',
          BASIC_AUTH_USERNAME: 'preview',
          BASIC_AUTH_PASSWORD: 'pass:word',
        },
        defaults,
      ).basicAuth,
    ).toEqual({ username: 'preview', password: 'pass:word' });
  });

  it.each([{ BASIC_AUTH_USERNAME: 'preview' }, { BASIC_AUTH_PASSWORD: 'password' }])(
    'refuses one basic auth credential without the other: %o',
    (credential) => {
      expect(() => loadWebServerConfig({ APP_ENV: 'dev', ...credential }, defaults)).toThrow(
        /must be set together/,
      );
    },
  );

  it('refuses a basic auth username containing a colon', () => {
    expect(() =>
      loadWebServerConfig(
        {
          APP_ENV: 'dev',
          BASIC_AUTH_USERNAME: 'pre:view',
          BASIC_AUTH_PASSWORD: 'password',
        },
        defaults,
      ),
    ).toThrow(/BASIC_AUTH_USERNAME/);
  });

  it('reads the API basic auth credentials public-web sends', () => {
    expect(
      loadWebServerConfig(
        { APP_ENV: 'dev', API_BASIC_AUTH_USERNAME: 'tester', API_BASIC_AUTH_PASSWORD: 'lantern' },
        defaults,
      ).apiBasicAuth,
    ).toEqual({ username: 'tester', password: 'lantern' });
    expect(loadWebServerConfig({ APP_ENV: 'dev' }, defaults).apiBasicAuth).toBe(undefined);
  });

  it('refuses one API basic auth credential without the other', () => {
    expect(() =>
      loadWebServerConfig({ APP_ENV: 'dev', API_BASIC_AUTH_USERNAME: 'tester' }, defaults),
    ).toThrow(/must be set together/);
  });

  describe('private beta access', () => {
    const betaAccess = {
      BETA_ACCESS_INVITEES: JSON.stringify([
        { email: ' Sam.Taylor@Example.com ', label: 'Research round 1' },
      ]),
      BETA_ACCESS_ENDS_AT: '2027-01-31T23:59:59Z',
      BETA_ACCESS_SECRET: 'a-beta-access-secret-that-is-long-enough',
      SITE_URL: 'https://beta.example.com/',
    };
    const email = {
      EMAIL_ENDPOINT: 'https://fphd.uk.communication.azure.com',
      EMAIL_SENDER_ADDRESS: 'no-reply@mail.example.com',
      AZURE_CLIENT_ID: 'client-id',
    };

    it('is off without invitees', () => {
      expect(loadWebServerConfig({ APP_ENV: 'local' }, defaults).betaAccess).toBe(undefined);
    });

    it('reads the invitees, normalising their email addresses', () => {
      expect(loadWebServerConfig({ APP_ENV: 'local', ...betaAccess }, defaults).betaAccess).toEqual(
        {
          invitees: [{ email: 'sam.taylor@example.com', label: 'Research round 1' }],
          endsAt: new Date('2027-01-31T23:59:59Z'),
          secret: betaAccess.BETA_ACCESS_SECRET,
          siteUrl: 'https://beta.example.com',
          secure: false,
          email: undefined,
        },
      );
    });

    it('emails links through the configured service, with secure cookies when deployed', () => {
      expect(
        loadWebServerConfig({ APP_ENV: 'production', ...betaAccess, ...email }, defaults)
          .betaAccess,
      ).toMatchObject({
        secure: true,
        email: {
          endpoint: email.EMAIL_ENDPOINT,
          senderAddress: email.EMAIL_SENDER_ADDRESS,
          azureClientId: email.AZURE_CLIENT_ID,
        },
      });
    });

    it.each(['BETA_ACCESS_ENDS_AT', 'BETA_ACCESS_SECRET', 'SITE_URL'] as const)(
      'refuses invitees without %s',
      (name) => {
        const { [name]: _omitted, ...rest } = betaAccess;
        expect(() => loadWebServerConfig({ APP_ENV: 'local', ...rest }, defaults)).toThrow(
          new RegExp(`${name} is required`),
        );
      },
    );

    it('reads a domain entry, normalising it', () => {
      const invitees = JSON.stringify([{ domain: ' Team.Example.org ', label: 'Team' }]);

      expect(
        loadWebServerConfig(
          { APP_ENV: 'local', ...betaAccess, BETA_ACCESS_INVITEES: invitees },
          defaults,
        ).betaAccess?.invitees,
      ).toEqual([{ domain: 'team.example.org', label: 'Team' }]);
    });

    it.each([
      ['not JSON', 'not json', /must be a JSON array/],
      [
        'an entry with an email and a domain',
        JSON.stringify([{ email: 'a@example.com', domain: 'example.com', label: 'x' }]),
        /an email or a domain, not both/,
      ],
      [
        'an entry with neither an email nor a domain',
        JSON.stringify([{ label: 'x' }]),
        /an email or a domain, not both/,
      ],
      ['a top-level domain', JSON.stringify([{ domain: 'com', label: 'x' }]), /like example.com/],
      ['an invalid domain', JSON.stringify([{ domain: 'not a domain', label: 'x' }]), /domain/],
      [
        'a domain with a trailing dot',
        JSON.stringify([{ domain: 'example.com.', label: 'x' }]),
        /like example.com/,
      ],
      ['an empty list', '[]', /BETA_ACCESS_INVITEES/],
      ['an invalid address', JSON.stringify([{ email: 'nobody', label: 'x' }]), /email/],
      ['a missing label', JSON.stringify([{ email: 'a@example.com' }]), /label/],
    ])('refuses invitees given as %s', (_case, invitees, message) => {
      expect(() =>
        loadWebServerConfig(
          { APP_ENV: 'local', ...betaAccess, BETA_ACCESS_INVITEES: invitees },
          defaults,
        ),
      ).toThrow(message);
    });

    it('refuses an end date without an offset', () => {
      expect(() =>
        loadWebServerConfig(
          { APP_ENV: 'local', ...betaAccess, BETA_ACCESS_ENDS_AT: '2027-01-31T23:59:59' },
          defaults,
        ),
      ).toThrow(/BETA_ACCESS_ENDS_AT/);
    });

    it('refuses a short secret', () => {
      expect(() =>
        loadWebServerConfig(
          { APP_ENV: 'local', ...betaAccess, BETA_ACCESS_SECRET: 'too-short' },
          defaults,
        ),
      ).toThrow(/BETA_ACCESS_SECRET/);
    });

    it('refuses private beta access and basic auth together', () => {
      expect(() =>
        loadWebServerConfig(
          {
            APP_ENV: 'local',
            ...betaAccess,
            BASIC_AUTH_USERNAME: 'preview',
            BASIC_AUTH_PASSWORD: 'password',
          },
          defaults,
        ),
      ).toThrow(/cannot both be on/);
    });

    it.each(['dev', 'preview', 'production'] as const)(
      'refuses to show links on the page in the %s environment',
      (appEnv) => {
        expect(() => loadWebServerConfig({ APP_ENV: appEnv, ...betaAccess }, defaults)).toThrow(
          /EMAIL_ENDPOINT is required/,
        );
      },
    );

    it.each(['dev', 'preview', 'production'] as const)(
      'refuses an http site URL in the %s environment',
      (appEnv) => {
        expect(() =>
          loadWebServerConfig(
            { APP_ENV: appEnv, ...betaAccess, ...email, SITE_URL: 'http://beta.example.com' },
            defaults,
          ),
        ).toThrow(/SITE_URL must use https/);
      },
    );

    it('allows an http site URL locally', () => {
      expect(
        loadWebServerConfig(
          { APP_ENV: 'local', ...betaAccess, SITE_URL: 'http://127.0.0.1:3000' },
          defaults,
        ).betaAccess?.siteUrl,
      ).toBe('http://127.0.0.1:3000');
    });

    it.each([{ EMAIL_ENDPOINT: email.EMAIL_ENDPOINT }, { EMAIL_SENDER_ADDRESS: 'a@example.com' }])(
      'refuses one email setting without the other: %o',
      (setting) => {
        expect(() =>
          loadWebServerConfig({ APP_ENV: 'local', ...betaAccess, ...setting }, defaults),
        ).toThrow(/must be set together/);
      },
    );
  });
});

describe('loadSignInWebServerConfig', () => {
  const webSessionSecret = 'a-web-session-secret-that-is-long-enough';
  const issuer = 'https://login.example.test/tenant/v2.0';
  const secrets = {
    WEB_SESSION_SECRET: webSessionSecret,
    OIDC_ISSUER: issuer,
    OIDC_CLIENT_ID: 'web-client',
    API_SCOPES: 'api://api/access_as_user  api://api/Directory.Report',
  };
  const redis = { REDIS_HOST: 'redis.example.test', REDIS_AUTH: 'entra' };
  // Everything a deployed environment needs besides `secrets`.
  const deployed = {
    ...redis,
    OIDC_CLIENT_CERTIFICATE: 'a PEM',
    ENTRA_TENANT_ID: 'tenant',
    TEAM_PARENT_GROUPS: '{"01a22cb0-0000-7000-8000-000000000001":"publishing"}',
    REVIEWER_GROUP_IDS: '01a22cb0-0000-7000-8000-000000000002',
  };
  const defaults = { port: 3001, apiUrl: 'http://localhost:4001' };

  it('adds the OIDC client, the sessions and the flash secret to the web app configuration', () => {
    expect(loadSignInWebServerConfig({ APP_ENV: 'local', ...secrets }, defaults)).toMatchObject({
      port: 3001,
      apiUrl: 'http://localhost:4001',
      oidc: {
        issuer,
        clientId: 'web-client',
        apiScopes: ['api://api/access_as_user', 'api://api/Directory.Report'],
        teamParentGroups: {},
      },
      directory: 'graph',
      reviewerGroupIds: [],
      redis: undefined,
      session: { cookieName: 'session', secure: false, idleSeconds: 3600, maxSeconds: 43_200 },
      webSession: { secret: webSessionSecret, secure: false },
    });
  });

  it.each(['dev', 'preview', 'production'] as const)(
    'uses secure cookies with the __Host- prefix in the %s environment',
    (appEnv) => {
      expect(
        loadSignInWebServerConfig(
          { APP_ENV: appEnv, NODE_ENV: 'development', ...secrets, ...deployed },
          defaults,
        ),
      ).toMatchObject({
        session: { cookieName: '__Host-session', secure: true },
        webSession: { secure: true },
      });
    },
  );

  it.each(['local', 'test'] as const)(
    'leaves cookies insecure in the %s environment, which is served over http',
    (appEnv) => {
      expect(
        loadSignInWebServerConfig(
          { APP_ENV: appEnv, NODE_ENV: 'development', ...secrets },
          defaults,
        ),
      ).toMatchObject({ session: { cookieName: 'session', secure: false } });
    },
  );

  it('requires Redis, signed in to with the managed identity, when deployed', () => {
    expect(() =>
      loadSignInWebServerConfig({ APP_ENV: 'dev', NODE_ENV: 'development', ...secrets }, defaults),
    ).toThrow(/REDIS_HOST/);
    expect(() =>
      loadSignInWebServerConfig(
        { APP_ENV: 'dev', NODE_ENV: 'development', ...secrets, REDIS_HOST: 'redis' },
        defaults,
      ),
    ).toThrow(/REDIS_AUTH/);
  });

  it("signs in to the issuer and Graph with the certificate when it's set", () => {
    expect(
      loadSignInWebServerConfig({ APP_ENV: 'dev', ...secrets, ...deployed }, defaults).oidc,
    ).toMatchObject({ clientCertificate: 'a PEM', tenantId: 'tenant' });
  });

  it('requires a credential when deployed, a certificate or a secret for testing', () => {
    const { OIDC_CLIENT_CERTIFICATE: _, ...withoutCredential } = deployed;

    expect(() =>
      loadSignInWebServerConfig({ APP_ENV: 'dev', ...secrets, ...withoutCredential }, defaults),
    ).toThrow(/OIDC_CLIENT_CERTIFICATE/);
    expect(() =>
      loadSignInWebServerConfig(
        { APP_ENV: 'dev', ...secrets, ...withoutCredential, OIDC_CLIENT_SECRET: 'shh' },
        defaults,
      ),
    ).not.toThrow();
  });

  it('requires the tenant when deployed', () => {
    const { ENTRA_TENANT_ID: _, ...withoutTenant } = deployed;

    expect(() =>
      loadSignInWebServerConfig({ APP_ENV: 'dev', ...secrets, ...withoutTenant }, defaults),
    ).toThrow(/ENTRA_TENANT_ID/);
  });

  it('refuses the fake directory when deployed, but not locally', () => {
    expect(() =>
      loadSignInWebServerConfig(
        { APP_ENV: 'dev', ...secrets, ...deployed, DIRECTORY: 'fake' },
        defaults,
      ),
    ).toThrow(/DIRECTORY/);
    expect(() =>
      loadSignInWebServerConfig({ APP_ENV: 'local', ...secrets, DIRECTORY: 'fake' }, defaults),
    ).not.toThrow();
  });

  it('requires the team parent groups when deployed, but not locally', () => {
    const { TEAM_PARENT_GROUPS: _, ...withoutParents } = deployed;

    expect(() =>
      loadSignInWebServerConfig({ APP_ENV: 'dev', ...secrets, ...withoutParents }, defaults),
    ).toThrow(/TEAM_PARENT_GROUPS/);
    expect(() =>
      loadSignInWebServerConfig({ APP_ENV: 'local', ...secrets }, defaults),
    ).not.toThrow();
  });

  it('reads the reviewer groups, which are space-separated ids', () => {
    const load = (REVIEWER_GROUP_IDS: string) =>
      loadSignInWebServerConfig({ APP_ENV: 'local', ...secrets, REVIEWER_GROUP_IDS }, defaults);
    const ids = ['01a22cb0-0000-7000-8000-000000000002', '01a22cb0-0000-7000-8000-000000000003'];

    expect(load(ids.join(' ')).reviewerGroupIds).toEqual(ids);
    expect(() => load('IMRG reviewers')).toThrow(/REVIEWER_GROUP_IDS/);
  });

  it('requires the reviewer groups when deployed', () => {
    const { REVIEWER_GROUP_IDS: _, ...withoutReviewers } = deployed;

    expect(() =>
      loadSignInWebServerConfig({ APP_ENV: 'dev', ...secrets, ...withoutReviewers }, defaults),
    ).toThrow(/REVIEWER_GROUP_IDS/);
  });

  it.each(['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'API_SCOPES', 'WEB_SESSION_SECRET'] as const)(
    'requires %s',
    (name) => {
      const { [name]: _, ...without } = secrets;
      expect(() => loadSignInWebServerConfig({ APP_ENV: 'local', ...without }, defaults)).toThrow(
        name,
      );
    },
  );

  it('reads the feedback mailbox, which internal-web also shows in its phase banner', () => {
    expect(
      loadSignInWebServerConfig(
        { APP_ENV: 'local', FEEDBACK_MAILBOX: 'feedback@example.com', ...secrets },
        defaults,
      ).feedbackMailbox,
    ).toBe('feedback@example.com');
    expect(
      loadSignInWebServerConfig({ APP_ENV: 'local', ...secrets }, defaults).feedbackMailbox,
    ).toBeUndefined();
  });

  it('still refuses one basic auth credential without the other', () => {
    expect(() =>
      loadSignInWebServerConfig(
        { APP_ENV: 'dev', BASIC_AUTH_USERNAME: 'preview', ...secrets, ...deployed },
        defaults,
      ),
    ).toThrow(/must be set together/);
  });
});
