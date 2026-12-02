import { fakeUsers } from '@fphd/auth';

import { createMockOidcProvider } from './provider.ts';

const issuer = process.env.OIDC_ISSUER ?? 'http://localhost:8080/fphd';
const clientId = process.env.OIDC_CLIENT_ID ?? 'fphd-internal-web-local';
const apiAudience = process.env.API_AUDIENCE ?? 'fphd-internal-api-local';
const tokenSeconds = Number(process.env.MOCK_OIDC_TOKEN_SECONDS ?? 3600);

// The mock listens on the issuer's own port, because the browser and the apps must reach it
// at the same address.
const port = Number(new URL(issuer).port || 80);

const app = await createMockOidcProvider({
  issuer,
  clientId,
  apiAudience,
  tokenSeconds,
  users: fakeUsers,
});

app.listen(port, () => {
  console.log(`Mock OIDC server: ${issuer}`);
});
