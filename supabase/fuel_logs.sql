-- Fuel tracking for the gas-station rebate audit (15c/gallon). Run once in the Supabase SQL editor. Safe to re-run.
-- A crew member photographs the pump screen (This Sale $ / Gallons). The photo is OCR'd on-device (free,
-- no server, no API key: Tesseract.js) and the guessed numbers land here unapproved. A manager reviews each
-- one on the Fleet > Fuel tab: approve as-is, or correct the numbers, before it counts toward any total.
-- Until a row is approved, it does NOT count in the monthly gallons/spend/rebate math (src/fuelLogic.js
-- approvedRows), so a bad OCR guess can never inflate the numbers you compare against the station's statement.
CREATE TABLE IF NOT EXISTS fuel_logs (
  id TEXT PRIMARY KEY,
  truck_id TEXT NOT NULL,
  truck_name TEXT NOT NULL,
  day DATE NOT NULL CHECK (day >= DATE '2024-01-01'),
  total NUMERIC(6,2) CHECK (total IS NULL OR total BETWEEN 0 AND 500),
  gallons NUMERIC(5,2) CHECK (gallons IS NULL OR gallons BETWEEN 0 AND 80),
  price_per_gal NUMERIC(5,3),
  source TEXT NOT NULL DEFAULT 'ocr' CHECK (source IN ('ocr', 'manual')),
  ocr_total NUMERIC(6,2),     -- what OCR first read, kept even after a correction (so you can see how often OCR is right)
  ocr_gallons NUMERIC(5,2),
  photo_path TEXT NOT NULL,   -- storage path in the eod-photos bucket (fuel/<day>/<truck>/<id>.jpg)
  logged_by TEXT CHECK (length(logged_by) <= 60),
  logged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved BOOLEAN NOT NULL DEFAULT false,
  approved_by TEXT CHECK (length(approved_by) <= 60),
  approved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_fuel_logs_truck_time ON fuel_logs (truck_id, logged_at DESC);
CREATE INDEX IF NOT EXISTS idx_fuel_logs_day ON fuel_logs (day);
CREATE INDEX IF NOT EXISTS idx_fuel_logs_pending ON fuel_logs (approved) WHERE approved = false;
ALTER TABLE fuel_logs ENABLE ROW LEVEL SECURITY;
-- Everyone reads (same openness as eod_reports/eod_crew); the app only offers upload and approve to the
-- roles it already gates (crew log, managers approve). No DELETE policy: correcting is an UPDATE, not a delete.
DROP POLICY IF EXISTS "fuel logs read" ON fuel_logs;
DROP POLICY IF EXISTS "fuel logs insert" ON fuel_logs;
DROP POLICY IF EXISTS "fuel logs update" ON fuel_logs;
CREATE POLICY "fuel logs read" ON fuel_logs FOR SELECT USING (true);
CREATE POLICY "fuel logs insert" ON fuel_logs FOR INSERT WITH CHECK (approved = false AND approved_by IS NULL AND approved_at IS NULL);
CREATE POLICY "fuel logs update" ON fuel_logs FOR UPDATE USING (true) WITH CHECK (true);
