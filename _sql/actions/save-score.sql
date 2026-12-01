-- A device's own row: its name, and its best quest wave and dungeon stars.
-- A score only ever goes up, and each number is kept within what the game can give.
INSERT INTO scores (owner, a, b, wave, stars)
VALUES (
  $_visitor,
  max(0, min(15, CAST(coalesce($a, 0) AS INTEGER))),
  max(0, min(23, CAST(coalesce($b, 0) AS INTEGER))),
  max(0, min(500, CAST(coalesce($wave, 0) AS INTEGER))),
  max(0, min(36, CAST(coalesce($stars, 0) AS INTEGER)))
)
ON CONFLICT (owner) DO UPDATE SET
  a = excluded.a,
  b = excluded.b,
  updated = CASE WHEN excluded.wave > wave OR excluded.stars > stars THEN datetime('now') ELSE updated END,
  wave = max(wave, excluded.wave),
  stars = max(stars, excluded.stars);
