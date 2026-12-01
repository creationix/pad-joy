-- One row for each device that has played: its team name, as two numbers the
-- game turns into words, and the best it has done.
CREATE TABLE scores (
  owner TEXT PRIMARY KEY,
  a INTEGER NOT NULL,
  b INTEGER NOT NULL,
  wave INTEGER NOT NULL DEFAULT 0,
  stars INTEGER NOT NULL DEFAULT 0,
  updated TEXT NOT NULL DEFAULT (datetime('now'))
);
