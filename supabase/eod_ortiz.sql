-- End of Day: add Ortiz Metal as a dump. Run once in the Supabase SQL editor.
-- 'metal' now means Nelson Metal (freon / fridges); 'ortiz' is Ortiz Metal (standard metal).
ALTER TABLE eod_reports DROP CONSTRAINT IF EXISTS eod_reports_dump_check;
ALTER TABLE eod_reports ADD CONSTRAINT eod_reports_dump_check CHECK (dump IN ('republic', 'ortiz', 'metal', 'transfer'));
