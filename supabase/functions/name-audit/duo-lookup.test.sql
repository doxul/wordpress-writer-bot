-- Read-only regression tests for indexed duo protection; every row must pass.
WITH fixtures(name, target, keys, arrays, expected) AS (
  VALUES
    ('protect two established people', ARRAY['logan','jake','paul'], ARRAY['logan paul','jake paul'], ARRAY[['logan','paul'],['jake','paul']], true),
    ('one person alone is not a duo', ARRAY['kate','upton'], ARRAY['kate upton'], ARRAY[['kate','upton']], false),
    ('same key cannot pair with itself', ARRAY['kate','upton'], ARRAY['kate upton','kate upton'], ARRAY[['kate','upton'],['kate','upton']], false),
    ('unrelated person does not complete duo', ARRAY['kate','justin','upton'], ARRAY['kate upton','justin verlander'], ARRAY[['kate','upton'],['justin','verlander']], false),
    ('reversed stored words remain supported', ARRAY['logan','jake','paul'], ARRAY['paul logan','paul jake'], ARRAY[['paul','logan'],['paul','jake']], true),
    ('duplicate target words preserve cardinality rule', ARRAY['kate','kate','upton'], ARRAY['kate upton','upton kate'], ARRAY[['kate','upton'],['upton','kate']], false)
), results AS (
  SELECT f.name, f.expected,
    EXISTS (
      SELECT 1 FROM generate_subscripts(f.keys,1) a(i), generate_subscripts(f.keys,1) b(i)
      WHERE f.keys[a.i] <> f.keys[b.i]
      AND ARRAY[f.arrays[a.i][1], f.arrays[a.i][2]] <@ f.target
      AND ARRAY[f.arrays[b.i][1], f.arrays[b.i][2]] <@ f.target
      AND cardinality(ARRAY(SELECT unnest(ARRAY[f.arrays[a.i][1],f.arrays[a.i][2]]) UNION SELECT unnest(ARRAY[f.arrays[b.i][1],f.arrays[b.i][2]]))) = cardinality(f.target)
    ) AS original,
    EXISTS (
      SELECT 1 FROM generate_subscripts(f.keys,1) a(i), generate_subscripts(f.keys,1) b(i)
      WHERE f.keys[a.i] <> f.keys[b.i]
      AND EXISTS (SELECT 1 FROM unnest(f.target) x(t), unnest(f.target) y(t) WHERE ARRAY[x.t,y.t] = ARRAY[f.arrays[a.i][1],f.arrays[a.i][2]])
      AND EXISTS (SELECT 1 FROM unnest(f.target) x(t), unnest(f.target) y(t) WHERE ARRAY[x.t,y.t] = ARRAY[f.arrays[b.i][1],f.arrays[b.i][2]])
      AND cardinality(ARRAY(SELECT unnest(ARRAY[f.arrays[a.i][1],f.arrays[a.i][2]]) UNION SELECT unnest(ARRAY[f.arrays[b.i][1],f.arrays[b.i][2]]))) = cardinality(f.target)
    ) AS optimized
  FROM fixtures f
)
SELECT name, original = expected AND optimized = expected AS passed FROM results;