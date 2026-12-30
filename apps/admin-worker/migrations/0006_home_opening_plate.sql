CREATE TABLE IF NOT EXISTS home_opening_plate (
  singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
  commission_id INTEGER NOT NULL REFERENCES commissions(id) ON DELETE CASCADE,
  updated_at TEXT NOT NULL
);
