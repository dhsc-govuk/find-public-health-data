import { createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey, SignJWT } from 'jose';

import { ACCESS_AS_USER } from './bearer.ts';

/** The issuer and audience of tokens that `createTestTokens` signs. */
export const TEST_TOKEN_ISSUER = 'https://login.example.test/tenant/v2.0';
export const TEST_TOKEN_AUDIENCE = '00000000-0000-7000-8000-0000000000aa';

/** What a test token carries, besides its issuer, audience and times. */
export interface TestTokenClaims {
  oid: string;
  roles?: readonly string[];
  groups?: readonly string[];
  /** The scopes, space-separated as Entra gives them; `access_as_user` unless given. */
  scp?: string;
  [claim: string]: unknown;
}

/**
 * A key pair made once for a test run, the signing keys an authenticator checks tokens against,
 * and a function that signs a token with them, as Entra would.
 */
export interface TestTokens {
  keys: JWTVerifyGetKey;
  sign(
    claims: TestTokenClaims,
    options?: { expiresIn?: string; issuer?: string; audience?: string },
  ): Promise<string>;
}

export async function createTestTokens(): Promise<TestTokens> {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const publicJwk = { ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'RS256' };

  return {
    keys: createLocalJWKSet({ keys: [publicJwk] }),
    async sign({ scp = ACCESS_AS_USER, ...claims }, options = {}) {
      return new SignJWT({ scp, ...claims })
        .setProtectedHeader({ alg: 'RS256', kid: 'test-key', typ: 'JWT' })
        .setIssuer(options.issuer ?? TEST_TOKEN_ISSUER)
        .setAudience(options.audience ?? TEST_TOKEN_AUDIENCE)
        .setIssuedAt()
        .setExpirationTime(options.expiresIn ?? '15m')
        .sign(privateKey);
    },
  };
}
