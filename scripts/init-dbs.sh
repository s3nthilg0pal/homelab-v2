#!/usr/bin/env bash
set -euo pipefail

create_role_and_db() {
  local db_name="$1"
  local role_name="$2"
  local role_password="$3"

  psql -v ON_ERROR_STOP=1 \
    --username "$POSTGRES_USER" \
    --dbname postgres \
    -v db_name="$db_name" \
    -v role_name="$role_name" \
    -v role_password="$role_password" <<'EOSQL'
SELECT format('CREATE ROLE %I WITH LOGIN PASSWORD %L', :'role_name', :'role_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'role_name')
\gexec

SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L', :'role_name', :'role_password')
\gexec

SELECT format('CREATE DATABASE %I OWNER %I', :'db_name', :'role_name')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'db_name')
\gexec

SELECT format('GRANT ALL PRIVILEGES ON DATABASE %I TO %I', :'db_name', :'role_name')
\gexec
EOSQL
}

create_role_and_db "gym" "${GYM_DB_USER:-gym_api}" "${GYM_DB_PASSWORD:?GYM_DB_PASSWORD is required}"
create_role_and_db "senthilindex" "${SENTHILINDEX_DB_USER:-senthilindex_api}" "${SENTHILINDEX_DB_PASSWORD:?SENTHILINDEX_DB_PASSWORD is required}"
create_role_and_db "castline" "${CASTLINE_DB_USER:-castline_api}" "${CASTLINE_DB_PASSWORD:?CASTLINE_DB_PASSWORD is required}"
