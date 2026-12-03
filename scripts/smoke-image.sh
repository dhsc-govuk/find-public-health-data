#!/usr/bin/env bash
# Starts a production image and checks it comes up: a server logs `Listening` once bound, the
# operations CLI prints its usage and exits 2. Either shows that every module the app imports at
# runtime resolved from the tree `pnpm deploy --prod` pruned. The failure this catches is a runtime
# import declared as a devDependency, which compiles everywhere and is missing only here. A server's
# `Listening` line must also carry the commit in the image's revision label, or `unknown` when the
# image has no label, which shows the REVISION build arg reached the app.
#
# ci.yml runs it against each image it builds, which on main are the images publish-images.yml
# pushes. It also runs by hand against any local tag:
#
#   scripts/smoke-image.sh public-web fphd-ci/public-web:ci
set -euo pipefail

app=${1:-}
image=${2:-}
if [ -z "${app}" ] || [ -z "${image}" ]; then
  echo "usage: smoke-image.sh <app> <image>" >&2
  exit 1
fi

# GitHub renders `::error::` as a job annotation; by hand the prefix is noise.
fail() {
  if [ -n "${GITHUB_ACTIONS:-}" ]; then
    echo "::error::${1}" >&2
  else
    echo "${1}" >&2
  fi
  exit 1
}

# The union of every app's required config, bar the internal apps' sign-in settings; each app
# ignores the keys it does not read. DB_HOST points at nothing: an API logs the unreachable
# database and carries on serving, and a service container would add a minute per image for
# nothing this test checks.
env_args=(
  -e APP_ENV=dev
  -e DB_HOST=127.0.0.1
  -e DB_TLS=false
  -e POSTGRES_DB=fphd
  -e POSTGRES_USER=fphd
  -e POSTGRES_PASSWORD=smoke-test-only
  -e PUBLIC_API_PASSWORD=smoke-test-only
  -e INTERNAL_API_PASSWORD=smoke-test-only
  -e STORAGE_CONTAINER=uploads
  -e STORAGE_ACCOUNT_URL=https://smoketestonly.blob.core.windows.net
  -e AZURE_CLIENT_ID=00000000-0000-0000-0000-000000000000
)

# The internal apps read their OIDC issuer's discovery document before they listen. A container
# from the same image serves a stand-in one, on a network of its own, since the apps fetch nothing
# else from the issuer at start-up. internal-web runs as APP_ENV=test, where it keeps sessions in
# memory, because deployed it connects to Redis first.
issuer_cid=''
network=''
cleanup() {
  if [ -n "${issuer_cid}" ]; then docker rm -f "${issuer_cid}" > /dev/null; fi
  if [ -n "${network}" ]; then docker network rm "${network}" > /dev/null; fi
}
trap cleanup EXIT

case "${app}" in
  internal-api | internal-web)
    network="smoke-${app}-$$"
    docker network create "${network}" > /dev/null
    issuer_cid=$(docker run -d --network "${network}" --network-alias issuer --entrypoint node \
      "${image}" -e "
        const issuer = 'http://issuer:8080';
        const document = JSON.stringify({
          issuer,
          authorization_endpoint: issuer + '/authorize',
          token_endpoint: issuer + '/token',
          jwks_uri: issuer + '/jwks',
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256'],
        });
        require('node:http')
          .createServer((request, response) => {
            response.setHeader('Content-Type', 'application/json');
            response.end(document);
          })
          .listen(8080);
      ")
    env_args+=(
      --network "${network}"
      -e OIDC_ISSUER=http://issuer:8080
      -e API_AUDIENCE=smoke-test-only
      -e 'TEAM_PARENT_GROUPS={"01a22cc1-0000-7000-8000-000000000000":"publishing"}'
    )
    ;;
esac
if [ "${app}" = 'internal-web' ]; then
  env_args+=(
    -e APP_ENV=test
    -e OIDC_CLIENT_ID=smoke-test-only
    -e API_SCOPES=access_as_user
    -e DIRECTORY=fake
    -e WEB_SESSION_SECRET=smoke-test-only-web-secret-at-least-32-bytes
  )
fi

if [ "${app}" = 'operations' ]; then
  # With no arguments the CLI prints its usage and exits 2, which means config.ts and every module
  # behind it resolved. Detached and polled so that an image which starts something long-running
  # fails in 30s instead of hanging until the job's 30-minute timeout.
  cid=$(docker run -d "${env_args[@]}" "${image}")
  status=''
  for _ in $(seq 1 30); do
    status=$(docker inspect -f '{{if .State.Running}}{{else}}{{.State.ExitCode}}{{end}}' "${cid}")
    if [ -n "${status}" ]; then break; fi
    sleep 1
  done
  logs=$(docker logs "${cid}" 2>&1)
  docker rm -f "${cid}" > /dev/null
  echo "${logs}"
  [ -n "${status}" ] || fail "${app} was still running after 30s, expected the usage and exit 2"
  [ "${status}" -eq 2 ] || fail "${app} exited ${status}, expected 2 (usage)"
  grep -q 'Usage: operations' <<<"${logs}" || fail "${app} did not print its usage"
  exit 0
fi

# A module missing from the pruned tree fails well before the bind, with ERR_MODULE_NOT_FOUND.
cid=$(docker run -d "${env_args[@]}" "${image}")
for _ in $(seq 1 30); do
  if docker logs "${cid}" 2>&1 | grep -q '"msg":"Listening"'; then break; fi
  sleep 1
done
logs=$(docker logs "${cid}" 2>&1)
docker rm -f "${cid}" > /dev/null
echo "${logs}"
listening=$(grep '"msg":"Listening"' <<<"${logs}") || fail "${app} did not start"

label=$(docker image inspect "${image}" \
  --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}')
expected=${label:-unknown}
grep -qF "\"revision\":\"${expected}\"" <<<"${listening}" \
  || fail "${app} did not log revision ${expected} on Listening"
