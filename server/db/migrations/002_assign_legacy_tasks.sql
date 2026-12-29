-- Option B backfill migration: assigns existing tasks (where user_id IS NULL)
-- to an already-registered user account, then enforces tasks.user_id NOT NULL.
-- Stops with an error without modifying data if owner_email does not exist.
--
-- Usage:
--   psql -U taskflow_user -d taskflow -v ON_ERROR_STOP=1 -v owner_email="you@example.com" -f server/db/migrations/002_assign_legacy_tasks.sql

\set ON_ERROR_STOP on

\if :{?owner_email}
\else
  DO $$
  BEGIN
    RAISE EXCEPTION 'Missing required variable owner_email. Run with: -v owner_email="you@example.com"';
  END $$;
\endif

BEGIN;

SELECT set_config('taskflow.owner_email', :'owner_email', true);

DO $$
DECLARE
  v_email TEXT := LOWER(BTRIM(COALESCE(current_setting('taskflow.owner_email', true), '')));
  v_user_id UUID;
  v_updated INTEGER;
BEGIN
  IF v_email = '' THEN
    RAISE EXCEPTION 'owner_email cannot be empty. Run with: -v owner_email="you@example.com"';
  END IF;

  SELECT id INTO v_user_id
  FROM users
  WHERE LOWER(email) = v_email;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'No user found with email "%". Register that account first; no tasks were modified.', v_email;
  END IF;

  UPDATE tasks
  SET user_id = v_user_id, updated_at = NOW()
  WHERE user_id IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RAISE NOTICE 'Assigned % legacy task(s) to % (%).', v_updated, v_email, v_user_id;
END $$;

ALTER TABLE tasks
  ALTER COLUMN user_id SET NOT NULL;

COMMIT;
