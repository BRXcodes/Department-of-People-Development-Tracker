-- Soft delete for people: "remove" sets removed_at instead of deleting the row, so their incidents, tasks,
-- coaching notes and history stay in the database and can be restored. Safe to run again. Additive only.
-- Each screen filters `removed_at IS NULL` in the app and fails soft if this file has not been run.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['members', 'attendance_members', 'safety_members', 'employee_profiles', 'engine_employees'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS removed_at TIMESTAMPTZ', t);
    END IF;
  END LOOP;
END $$;
DO $$
BEGIN
  IF to_regclass('public.members') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS members_removed_idx ON public.members (removed_at)';
  END IF;
END $$;
