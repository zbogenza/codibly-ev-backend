CREATE TABLE IF NOT EXISTS chargers (
  id SERIAL PRIMARY KEY,
  code VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  location VARCHAR(160) NOT NULL,
  power_kw INTEGER NOT NULL CHECK (power_kw > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reservations (
  id SERIAL PRIMARY KEY,
  charger_id INTEGER NOT NULL REFERENCES chargers(id) ON DELETE RESTRICT,
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  duration_hours SMALLINT NOT NULL CHECK (duration_hours BETWEEN 1 AND 6),
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CANCELLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT valid_time_range CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS idx_reservations_charger_time
  ON reservations (charger_id, start_time, end_time)
  WHERE status = 'ACTIVE';