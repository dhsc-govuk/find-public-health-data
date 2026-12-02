import { createPrivateKey, X509Certificate } from 'node:crypto';

import * as oidc from 'openid-client';

/**
 * How internal-web proves who it is to the issuer when it redeems a sign-in code or renews tokens.
 * Deployed, it signs a client assertion with its certificate's private key. Entra finds the
 * certificate by the SHA-1 thumbprint in the assertion's `x5t` header. A client secret is only for
 * testing, and a public client, such as the local registration, uses neither.
 */
export async function clientAuthentication({
  clientCertificate,
  clientSecret,
}: {
  /** A PEM holding the private key and its certificate. */
  clientCertificate?: string | undefined;
  clientSecret?: string | undefined;
}): Promise<oidc.ClientAuth> {
  if (clientCertificate !== undefined) {
    const thumbprint = Buffer.from(
      new X509Certificate(clientCertificate).fingerprint.replaceAll(':', ''),
      'hex',
    ).toString('base64url');
    const key = await crypto.subtle.importKey(
      'pkcs8',
      createPrivateKey(clientCertificate).export({ format: 'der', type: 'pkcs8' }),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    );

    return oidc.PrivateKeyJwt(key, {
      [oidc.modifyAssertion]: (header) => {
        header.x5t = thumbprint;
      },
    });
  }

  return clientSecret === undefined ? oidc.None() : oidc.ClientSecretPost(clientSecret);
}
