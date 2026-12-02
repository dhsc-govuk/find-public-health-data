import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { decodeProtectedHeader, jwtVerify } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { clientAuthentication } from './client-auth.ts';

const server = {
  issuer: 'https://issuer.example.com',
  token_endpoint: 'https://issuer.example.com/token',
};
const client = { client_id: 'web-client' };

/** Runs a client authentication method on an empty token request, and answers the request body. */
async function authenticate(auth: Awaited<ReturnType<typeof clientAuthentication>>) {
  const body = new URLSearchParams();
  await auth(server, client, body, new Headers());
  return body;
}

describe('clientAuthentication', () => {
  // A throwaway self-signed certificate, made for each run rather than kept in the repository.
  let directory: string;
  let pem: string;

  beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), 'client-auth-'));
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=test',
        '-keyout',
        join(directory, 'key.pem'),
        '-out',
        join(directory, 'cert.pem'),
      ],
      { stdio: 'ignore' },
    );
    pem =
      readFileSync(join(directory, 'key.pem'), 'utf8') +
      readFileSync(join(directory, 'cert.pem'), 'utf8');
  });

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it("signs a client assertion with the certificate's key, naming its thumbprints, for the token endpoint", async () => {
    const body = await authenticate(await clientAuthentication({ clientCertificate: pem }));
    const assertion = body.get('client_assertion') ?? '';
    const certificate = new X509Certificate(pem);

    expect(body.get('client_assertion_type')).toBe(
      'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    );
    expect(decodeProtectedHeader(assertion)).toMatchObject({
      alg: 'RS256',
      x5t: Buffer.from(certificate.fingerprint.replaceAll(':', ''), 'hex').toString('base64url'),
      'x5t#S256': createHash('sha256').update(certificate.raw).digest('base64url'),
    });
    const { payload } = await jwtVerify(assertion, createPublicKey(pem));
    // Entra refuses an assertion whose audience is the issuer rather than the token endpoint.
    expect(payload).toMatchObject({
      iss: 'web-client',
      sub: 'web-client',
      aud: 'https://issuer.example.com/token',
    });
  });

  it('sends a client secret when there is no certificate', async () => {
    const body = await authenticate(await clientAuthentication({ clientSecret: 'shh' }));

    expect(body.get('client_secret')).toBe('shh');
  });

  it('sends only the client ID for a public client', async () => {
    const body = await authenticate(await clientAuthentication({}));

    expect([...body.keys()]).toEqual(['client_id']);
  });
});
