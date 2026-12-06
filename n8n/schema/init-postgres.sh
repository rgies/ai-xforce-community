#!/usr/bin/env bash
# Runs only on initialization of the dedicated empty postgres volume.
set -Eeuo pipefail
psql -X --set ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<'SQL'
\getenv n8n_password N8N_DB_PASSWORD
\getenv portal_password PORTAL_DB_PASSWORD
CREATE ROLE xforce_n8n LOGIN PASSWORD :'n8n_password';
CREATE ROLE xforce_portal LOGIN PASSWORD :'portal_password';
CREATE DATABASE n8n OWNER xforce_n8n;
CREATE DATABASE portal OWNER xforce_portal;
REVOKE CONNECT ON DATABASE n8n FROM PUBLIC;
REVOKE CONNECT ON DATABASE portal FROM PUBLIC;
\connect n8n
CREATE EXTENSION vector;
SET ROLE xforce_n8n;
CREATE TABLE public.wiki_entries (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), text text, metadata jsonb, embedding vector(1536));
\i /docker-entrypoint-initdb.d/20-agent-log.sql.disabled
RESET ROLE;
\connect portal
CREATE SCHEMA ai_portal AUTHORIZATION xforce_portal;
SQL
touch "$PGDATA/.xforce-initialized"
