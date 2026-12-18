#!/bin/sh
# Container entrypoint: apply pending migrations, then start the app.
# Set RUN_MIGRATIONS=false to skip migrations (e.g. several replicas share
# one database and only one of them should migrate -- run migrations from a
# single place, such as a one-off `docker compose run --rm app node dist/src/db/migrate.js`).
set -eu
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "entrypoint: running database migrations"
  node dist/src/db/migrate.js
fi
exec "$@"
