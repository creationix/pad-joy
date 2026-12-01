-- The best few teams at the quest and in the dungeon. Among equals, whoever got there first is ahead.
-- It says which row is the caller's, and never gives out an owner's id.
SELECT 'quest' AS board, a, b, wave AS score, owner = $_visitor AS me, updated
FROM (SELECT * FROM scores WHERE wave > 0 ORDER BY wave DESC, updated ASC LIMIT 8)
UNION ALL
SELECT 'dungeon', a, b, stars, owner = $_visitor, updated
FROM (SELECT * FROM scores WHERE stars > 0 ORDER BY stars DESC, updated ASC LIMIT 8);
