#!/usr/bin/env bash
set -euo pipefail

psql --no-psqlrc --set ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<'SQL'
\getenv swiftwing_password SWIFTWING_DATABASE_PASSWORD
\getenv temporal_password TEMPORAL_DATABASE_PASSWORD
create role swiftwing login password :'swiftwing_password';
create role temporal login password :'temporal_password';
create database swiftwing owner swiftwing;
create database temporal owner temporal;
create database temporal_visibility owner temporal;
revoke connect on database swiftwing, temporal, temporal_visibility from public;
SQL
