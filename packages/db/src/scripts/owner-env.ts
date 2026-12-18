import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { appEnvFields, parseEnv, z } from '@fphd/config';

import { dbEnvFields } from '../env.ts';

const repoEnvFile = fileURLToPath(new URL('../../../../.env', import.meta.url));

// The owner-role connection settings: the repo .env file, with values already present in
// the environment winning over it.
export function loadOwnerEnv() {
  if (existsSync(repoEnvFile)) {
    process.loadEnvFile(repoEnvFile);
  }
  return parseEnv(
    z.object({
      ...dbEnvFields,
      ...appEnvFields,
      POSTGRES_USER: z.string().default('fphd'),
      POSTGRES_PASSWORD: z.string().default('fphd'),
    }),
    // biome-ignore lint/style/noProcessEnv: the owner-role loader for drizzle-kit and test harnesses
    process.env,
  );
}
