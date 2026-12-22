-- route_stops: anonymous per-stop facts from ops /api/routes, for The Gauntlet. Written by extension 1.5+.
-- NO street, customer, phone, notes, route/truck name or crew names. Times = minutes since midnight, Mountain.
-- Insert-only: a re-capture of a day is a NEW revision (captured_at); views read the latest. No UPDATE, no DELETE for the public key.
CREATE TABLE IF NOT EXISTS route_stops (
  day         DATE        NOT NULL CHECK (day >= DATE '2024-01-01'),
  captured_at TIMESTAMPTZ NOT NULL,
  route_no    SMALLINT    NOT NULL CHECK (route_no BETWEEN 1 AND 40),   -- 1..n by position that day, not the ops route name
  seq         SMALLINT    NOT NULL CHECK (seq BETWEEN 1 AND 40),        -- stop order on that route
  crew        SMALLINT    CHECK (crew BETWEEN 0 AND 6),                 -- head count only
  city        TEXT        CHECK (city ~ '^[A-Za-z ]{2,24}$'),           -- extension whitelist; NULL when unknown
  zip         TEXT        CHECK (zip ~ '^84[0-9]{3}$'),
  lat         NUMERIC(5,2) CHECK (lat BETWEEN 39 AND 42),                -- rounded to ~1 km
  lon         NUMERIC(6,2) CHECK (lon BETWEEN -113 AND -111),
  win_start   SMALLINT    CHECK (win_start BETWEEN 0 AND 1440),
  win_end     SMALLINT    CHECK (win_end   BETWEEN 0 AND 1440),
  arrived     SMALLINT    CHECK (arrived   BETWEEN 0 AND 1440),
  departed    SMALLINT    CHECK (departed  BETWEEN 0 AND 1440),
  price       INTEGER     CHECK (price BETWEEN 0 AND 20000),
  kind        TEXT        CHECK (kind IN ('residential','commercial','national')),
  done        BOOLEAN,
  PRIMARY KEY (day, captured_at, route_no, seq)
);
CREATE INDEX IF NOT EXISTS route_stops_day_idx ON route_stops (day, captured_at DESC);
CREATE INDEX IF NOT EXISTS route_stops_city_idx ON route_stops (city);
ALTER TABLE route_stops ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "route stops read" ON route_stops;
DROP POLICY IF EXISTS "route stops insert" ON route_stops;
CREATE POLICY "route stops read"   ON route_stops FOR SELECT USING (true);
CREATE POLICY "route stops insert" ON route_stops FOR INSERT WITH CHECK (true);  -- column CHECKs above do the validating
-- (no UPDATE / DELETE policy = denied for anon)

CREATE OR REPLACE VIEW route_stops_latest WITH (security_invoker = true) AS
  SELECT s.* FROM route_stops s
  JOIN (SELECT day, MAX(captured_at) AS m FROM route_stops GROUP BY day) l ON l.day = s.day AND l.m = s.captured_at;

-- Real minutes between consecutive finished stops, by unordered city pair. Compare with DRIVE_TIMES in src/gauntlet/data.js.
-- gap = arrival at B minus departure from A. It includes call-ahead, parking, breaks. Median shrugs most of that off.
CREATE OR REPLACE VIEW route_legs WITH (security_invoker = true) AS
  SELECT day, route_no, seq, city AS to_city, lag(city) OVER w AS from_city,
         arrived - lag(departed) OVER w AS gap_min, lag(done) OVER w AS prev_done, done
  FROM route_stops_latest
  WINDOW w AS (PARTITION BY day, route_no ORDER BY seq);
CREATE OR REPLACE VIEW city_pair_minutes WITH (security_invoker = true) AS
  SELECT LEAST(from_city, to_city) AS a, GREATEST(from_city, to_city) AS b, COUNT(*) AS n,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY gap_min) AS median_min,
         percentile_cont(0.25) WITHIN GROUP (ORDER BY gap_min) AS p25, percentile_cont(0.75) WITHIN GROUP (ORDER BY gap_min) AS p75
  FROM route_legs
  WHERE from_city IS NOT NULL AND to_city IS NOT NULL AND done AND prev_done AND gap_min BETWEEN 2 AND 120
  GROUP BY 1, 2;
-- On-site minutes by price band (service-time calibration; price is the only size signal ops gives).
CREATE OR REPLACE VIEW service_minutes WITH (security_invoker = true) AS
  SELECT (price / 100) * 100 AS price_band, kind, COUNT(*) AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY departed - arrived) AS median_min
  FROM route_stops_latest WHERE done AND departed - arrived BETWEEN 3 AND 240 GROUP BY 1, 2;
-- Retention (run by the owner in the SQL editor, which bypasses RLS; the public key cannot delete):
--   1. keep superseded revisions 14 days, then drop them
-- DELETE FROM route_stops s USING (SELECT day, MAX(captured_at) m FROM route_stops GROUP BY day) l
--   WHERE s.day = l.day AND s.captured_at < l.m AND s.captured_at < NOW() - INTERVAL '14 days';
--   2. keep the latest revision of each day 18 months
-- DELETE FROM route_stops WHERE day < CURRENT_DATE - INTERVAL '18 months';
