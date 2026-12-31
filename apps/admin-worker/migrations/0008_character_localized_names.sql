CREATE TABLE IF NOT EXISTS character_aliases (
  character_name TEXT PRIMARY KEY,
  aliases TEXT NOT NULL
);

ALTER TABLE characters ADD COLUMN name_ja TEXT;
ALTER TABLE characters ADD COLUMN name_zh_tw TEXT;
ALTER TABLE characters ADD COLUMN search_aliases TEXT NOT NULL DEFAULT '[]';

-- Losslessly merge ALL legacy character_aliases rows matching each character under
-- JS-equivalent normalization (trim + collapse ECMAScript whitespace incl. NBSP/Unicode
-- spaces + ASCII and Latin-1 uppercase folding). Exact character_name = characters.name
-- rows determine spelling priority while unique aliases from every other matching row
-- (valid JSON arrays or fallback raw text, matching parseCharacterAliasesJson) are
-- preserved and duplicates matching characters.name are stripped.
WITH RECURSIVE
char_walk(id, name, pos, len, prev_space, key_val) AS (
  SELECT id, name, 1, LENGTH(name), 0, ''
  FROM characters
  WHERE search_aliases = '[]'
  UNION ALL
  SELECT
    id,
    name,
    pos + 1,
    len,
    CASE
      WHEN unicode(SUBSTR(name, pos, 1)) IN (9, 10, 11, 12, 13, 32, 160, 5760, 8232, 8233, 8239, 8287, 12288, 65279)
        OR (unicode(SUBSTR(name, pos, 1)) BETWEEN 8192 AND 8202)
        THEN 1
      ELSE 0
    END,
    CASE
      WHEN unicode(SUBSTR(name, pos, 1)) IN (9, 10, 11, 12, 13, 32, 160, 5760, 8232, 8233, 8239, 8287, 12288, 65279)
        OR (unicode(SUBSTR(name, pos, 1)) BETWEEN 8192 AND 8202)
        THEN key_val
      ELSE key_val
        || CASE WHEN key_val != '' AND prev_space = 1 THEN ' ' ELSE '' END
        || CASE
          WHEN (unicode(SUBSTR(name, pos, 1)) BETWEEN 65 AND 90)
            OR (unicode(SUBSTR(name, pos, 1)) BETWEEN 192 AND 214)
            OR (unicode(SUBSTR(name, pos, 1)) BETWEEN 216 AND 222)
            THEN CHAR(unicode(SUBSTR(name, pos, 1)) + 32)
          ELSE SUBSTR(name, pos, 1)
        END
    END
  FROM char_walk
  WHERE pos <= len
),
char_norm(id, name, norm_key) AS (
  SELECT id, name, key_val
  FROM char_walk
  WHERE pos = len + 1
),
ca_walk(character_name, aliases, pos, len, prev_space, key_val) AS (
  SELECT character_name, aliases, 1, LENGTH(character_name), 0, ''
  FROM character_aliases
  UNION ALL
  SELECT
    character_name,
    aliases,
    pos + 1,
    len,
    CASE
      WHEN unicode(SUBSTR(character_name, pos, 1)) IN (9, 10, 11, 12, 13, 32, 160, 5760, 8232, 8233, 8239, 8287, 12288, 65279)
        OR (unicode(SUBSTR(character_name, pos, 1)) BETWEEN 8192 AND 8202)
        THEN 1
      ELSE 0
    END,
    CASE
      WHEN unicode(SUBSTR(character_name, pos, 1)) IN (9, 10, 11, 12, 13, 32, 160, 5760, 8232, 8233, 8239, 8287, 12288, 65279)
        OR (unicode(SUBSTR(character_name, pos, 1)) BETWEEN 8192 AND 8202)
        THEN key_val
      ELSE key_val
        || CASE WHEN key_val != '' AND prev_space = 1 THEN ' ' ELSE '' END
        || CASE
          WHEN (unicode(SUBSTR(character_name, pos, 1)) BETWEEN 65 AND 90)
            OR (unicode(SUBSTR(character_name, pos, 1)) BETWEEN 192 AND 214)
            OR (unicode(SUBSTR(character_name, pos, 1)) BETWEEN 216 AND 222)
            THEN CHAR(unicode(SUBSTR(character_name, pos, 1)) + 32)
          ELSE SUBSTR(character_name, pos, 1)
        END
    END
  FROM ca_walk
  WHERE pos <= len
),
ca_norm(character_name, aliases, norm_key) AS (
  SELECT character_name, aliases, key_val
  FROM ca_walk
  WHERE pos = len + 1
),
matched_ca(character_id, char_norm_key, exact_rank, ca_name, aliases) AS (
  SELECT
    c.id,
    c.norm_key,
    CASE WHEN ca.character_name = c.name THEN 0 ELSE 1 END,
    ca.character_name,
    ca.aliases
  FROM char_norm c
  JOIN ca_norm ca ON ca.norm_key = c.norm_key
),
json_items(character_id, char_norm_key, exact_rank, ca_name, item_idx, raw_alias) AS (
  SELECT
    m.character_id,
    m.char_norm_key,
    m.exact_rank,
    m.ca_name,
    CAST(je.key AS INTEGER),
    je.value
  FROM matched_ca m,
    json_each(
      CASE
        WHEN json_valid(m.aliases) AND json_type(m.aliases) = 'array' THEN m.aliases
        ELSE '[]'
      END
    ) je
  WHERE je.type = 'text'
),
raw_split(character_id, char_norm_key, exact_rank, ca_name, item_idx, token, rest) AS (
  SELECT
    m.character_id,
    m.char_norm_key,
    m.exact_rank,
    m.ca_name,
    0,
    '',
    REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(m.aliases, CHAR(10), ','), '，', ','), '、', ','), ';', ','), '；', ',') || ','
  FROM matched_ca m
  WHERE NOT (json_valid(m.aliases) AND json_type(m.aliases) = 'array')
  UNION ALL
  SELECT
    character_id,
    char_norm_key,
    exact_rank,
    ca_name,
    item_idx + 1,
    SUBSTR(rest, 1, INSTR(rest, ',') - 1),
    SUBSTR(rest, INSTR(rest, ',') + 1)
  FROM raw_split
  WHERE INSTR(rest, ',') > 0
),
all_raw_items(character_id, char_norm_key, exact_rank, ca_name, item_idx, raw_alias) AS (
  SELECT character_id, char_norm_key, exact_rank, ca_name, item_idx, raw_alias
  FROM json_items
  UNION ALL
  SELECT character_id, char_norm_key, exact_rank, ca_name, item_idx, token
  FROM raw_split
  WHERE item_idx > 0
),
alias_walk(character_id, char_norm_key, exact_rank, ca_name, item_idx, raw_alias, pos, len, prev_space, clean_val, key_val) AS (
  SELECT character_id, char_norm_key, exact_rank, ca_name, item_idx, raw_alias, 1, LENGTH(raw_alias), 0, '', ''
  FROM all_raw_items
  UNION ALL
  SELECT
    character_id,
    char_norm_key,
    exact_rank,
    ca_name,
    item_idx,
    raw_alias,
    pos + 1,
    len,
    CASE
      WHEN unicode(SUBSTR(raw_alias, pos, 1)) IN (9, 10, 11, 12, 13, 32, 160, 5760, 8232, 8233, 8239, 8287, 12288, 65279)
        OR (unicode(SUBSTR(raw_alias, pos, 1)) BETWEEN 8192 AND 8202)
        THEN 1
      ELSE 0
    END,
    CASE
      WHEN unicode(SUBSTR(raw_alias, pos, 1)) IN (9, 10, 11, 12, 13, 32, 160, 5760, 8232, 8233, 8239, 8287, 12288, 65279)
        OR (unicode(SUBSTR(raw_alias, pos, 1)) BETWEEN 8192 AND 8202)
        THEN clean_val
      ELSE clean_val || CASE WHEN clean_val != '' AND prev_space = 1 THEN ' ' ELSE '' END || SUBSTR(raw_alias, pos, 1)
    END,
    CASE
      WHEN unicode(SUBSTR(raw_alias, pos, 1)) IN (9, 10, 11, 12, 13, 32, 160, 5760, 8232, 8233, 8239, 8287, 12288, 65279)
        OR (unicode(SUBSTR(raw_alias, pos, 1)) BETWEEN 8192 AND 8202)
        THEN key_val
      ELSE key_val
        || CASE WHEN key_val != '' AND prev_space = 1 THEN ' ' ELSE '' END
        || CASE
          WHEN (unicode(SUBSTR(raw_alias, pos, 1)) BETWEEN 65 AND 90)
            OR (unicode(SUBSTR(raw_alias, pos, 1)) BETWEEN 192 AND 214)
            OR (unicode(SUBSTR(raw_alias, pos, 1)) BETWEEN 216 AND 222)
            THEN CHAR(unicode(SUBSTR(raw_alias, pos, 1)) + 32)
          ELSE SUBSTR(raw_alias, pos, 1)
        END
    END
  FROM alias_walk
  WHERE pos <= len
),
deduped(character_id, exact_rank, ca_name, item_idx, clean_alias, dup_rn) AS (
  SELECT
    character_id,
    exact_rank,
    ca_name,
    item_idx,
    clean_val,
    ROW_NUMBER() OVER (
      PARTITION BY character_id, key_val
      ORDER BY exact_rank ASC, ca_name ASC, item_idx ASC
    )
  FROM alias_walk
  WHERE pos = len + 1
    AND clean_val != ''
    AND key_val != char_norm_key
),
merged(character_id, aliases_json) AS (
  SELECT
    character_id,
    json_group_array(clean_alias ORDER BY exact_rank ASC, ca_name ASC, item_idx ASC)
  FROM deduped
  WHERE dup_rn = 1
  GROUP BY character_id
)
UPDATE characters
SET search_aliases = (
  SELECT m.aliases_json
  FROM merged m
  WHERE m.character_id = characters.id
)
WHERE search_aliases = '[]'
  AND id IN (SELECT character_id FROM merged);
