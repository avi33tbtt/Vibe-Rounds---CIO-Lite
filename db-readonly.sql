-- Vibe Rounds - CIO Lite: SELECT-only database role for running AI-written SQL.
-- Run ONCE as a database administrator, with your own values:
--   psql "<admin connection to the app database>" -v ro_password='long-random-password' \
--        -v owner_role='role_the_app_connects_as' -v db_name='database_name' -f db-readonly.sql
-- Then set DATABASE_READONLY_URL=postgres://cio_readonly:<password>@<host>:<port>/<db> and restart the app.
-- The role can read the fhir_* tables and code_enrichment only. The app also revokes users, sessions, messages, app_settings, saved_queries, saved_chats, concept_overrides, cohorts, lite_cohorts, analytics_templates and saved_sessions at start-up.
\set ON_ERROR_STOP on

CREATE ROLE cio_readonly LOGIN PASSWORD :'ro_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
ALTER ROLE cio_readonly SET default_transaction_read_only = on;
ALTER ROLE cio_readonly SET statement_timeout = '60s';
ALTER ROLE cio_readonly SET idle_in_transaction_session_timeout = '60s';
GRANT CONNECT ON DATABASE :"db_name" TO cio_readonly;
GRANT USAGE ON SCHEMA public TO cio_readonly;

-- Tables that exist now
SELECT format('GRANT SELECT ON public.%I TO cio_readonly', tablename) FROM pg_tables
 WHERE schemaname = 'public' AND tablename LIKE 'fhir\_%' \gexec

-- Code enrichment (made when the app starts; the app also grants this itself at start-up)
SELECT 'GRANT SELECT ON public.code_enrichment TO cio_readonly' WHERE to_regclass('public.code_enrichment') IS NOT NULL \gexec

-- Tables made later (every import makes new fhir_*_<batch> tables). This cannot be limited by name,
-- which is why the app revokes its private tables at start-up and checks the role before using it.
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner_role" IN SCHEMA public GRANT SELECT ON TABLES TO cio_readonly;
