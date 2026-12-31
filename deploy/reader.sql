-- Run with psql -X -1 -v ON_ERROR_STOP=1 in the local listening database.
-- Use peer authentication. Don't change any existing owner or pipeline grants.
SELECT 'CREATE ROLE music_web LOGIN NOINHERIT'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'music_web') \gexec
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'music_web' AND
        (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls
         OR NOT rolcanlogin OR rolinherit))
       OR EXISTS (SELECT FROM pg_auth_members WHERE member = 'music_web'::regrole)
    THEN RAISE EXCEPTION 'Unexpected existing music_web role'; END IF;
END $$;
ALTER ROLE music_web SET default_transaction_read_only = on;
ALTER ROLE music_web SET statement_timeout = '10s';
ALTER ROLE music_web SET idle_in_transaction_session_timeout = '15s';
GRANT CONNECT ON DATABASE listening_history TO music_web;
GRANT USAGE ON SCHEMA v2 TO music_web;
GRANT SELECT ON v2.history, v2.tracks, v2.track_artists, v2.artists,
    v2.albums, v2.album_listens, v2.artist_daily_plays TO music_web;
DO $$
BEGIN
    IF has_schema_privilege('music_web','v2','CREATE') OR EXISTS (
        SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname NOT IN ('information_schema','pg_catalog')
          AND c.relkind IN ('r','p','v','m','f')
          AND has_table_privilege('music_web', c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE')
    ) THEN RAISE EXCEPTION 'Unexpected database write access'; END IF;
END $$;
