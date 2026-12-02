import { createPrivateKey, X509Certificate } from 'node:crypto';

import * as oidc from 'openid-client';

/** A certificate fingerprint, colon-separated hex, as base64url, as a JWS header takes it. */
function thumbprintOf(fingerprint: string): string {
  return Buffer.from(fingerprint.replaceAll(':', ''), 'hex').toString('base64url');
}

/**
 * How internal-web proves who it is to the issuer when it redeems a sign-in code or renews tokens.
 * Deployed, it signs a client assertion with its certificate's private key. Entra finds the
 * certificate by its thumbprint, the SHA-256 one in `x5t#S256` or the older SHA-1 one in `x5t`, so
 * the assertion carries both, and takes the assertion only when its audience is the token endpoint.
 * A client secret is only for testing, and a public client, such as the local registration, uses
 * neither.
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
    const certificate = new X509Certificate(clientCertificate);
    const key = await crypto.subtle.importKey(
      'pkcs8',
      createPrivateKey(clientCertificate).export({ format: 'der', type: 'pkcs8' }),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    );

    // Per request, because the audience is the token endpoint, which only the issuer's discovery
    // document gives. openid-client's own audience is the issuer, which Entra refuses.
    return (server, client, body, headers) =>
      oidc.PrivateKeyJwt(key, {
        [oidc.modifyAssertion]: (header, payload) => {
          header.x5t = thumbprintOf(certificate.fingerprint);
          header['x5t#S256'] = thumbprintOf(certificate.fingerprint256);
          if (server.token_endpoint !== undefined) payload.aud = server.token_endpoint;
        },
      })(server, client, body, headers);
  }

  return clientSecret === undefined ? oidc.None() : oidc.ClientSecretPost(clientSecret);
}
