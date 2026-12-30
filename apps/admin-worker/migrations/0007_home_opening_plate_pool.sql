CREATE TABLE IF NOT EXISTS home_opening_plate_pool (
  sort_order INTEGER PRIMARY KEY CHECK (sort_order >= 0 AND sort_order < 5),
  commission_id INTEGER NOT NULL UNIQUE REFERENCES commissions(id) ON DELETE CASCADE,
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO home_opening_plate_pool (sort_order, commission_id, updated_at)
SELECT 0, commission_id, updated_at
FROM home_opening_plate
WHERE singleton_id = 1
  AND NOT EXISTS (SELECT 1 FROM home_opening_plate_pool);
