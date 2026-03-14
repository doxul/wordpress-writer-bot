

## False Positive Duplicate Detection — Too Aggressive Matching

### Root Cause
The duplicate detection has two problems causing false skips:

1. **WordPress search API returns loose matches** — searching for `"best rca to hdmi converter for gaming"` returns posts like `"best hdmi switch for gaming"` (post 384) because WordPress search matches any overlapping words.

2. **80% word overlap threshold is too low** — the `isWordMatch` function counts how many words from the topic appear in the WordPress title. Common words like "best", "gaming", "keyboard", "mouse", "for", "headset" inflate the match count. For a 6-word topic, matching 5 common words (83%) triggers a false duplicate even though the actual subjects differ.

**Example from logs:**
- Topic: `"best rca to hdmi converter for gaming"` → matched `"best hdmi switch for gaming"` (shares "best", "hdmi", "for", "gaming" = 4/5 significant words after filtering = 80%)
- Topic: `"best pc gaming headphones no mic"` → matched post 247 which is likely `"best headset for gaming no mic"`

### Fix — Two changes in `supabase/functions/bulk-generate/index.ts`

#### 1. Filter out stop words before word matching
Add a stop word list to exclude common filler words from the word overlap calculation:
```typescript
const stopWords = new Set(['best', 'for', 'the', 'with', 'and', 'in', 'on', 'of', 'to', 'a', 'an', 'is', 'it', 'by', 'no', 'vs']);
```

Only count meaningful/subject words when computing overlap percentage.

#### 2. Raise the word match threshold from 80% to 90%
After filtering stop words, require 90% of remaining significant words to match. This ensures only truly matching topics are skipped.

#### 3. Require minimum significant word count
If a topic has fewer than 2 significant words (after removing stop words), fall back to exact substring matching only — don't use word overlap at all.

### Updated `isWordMatch` function
```typescript
const stopWords = new Set(['best', 'for', 'the', 'with', 'and', 'in', 'on', 'of', 'to', 'a', 'an', 'is', 'it', 'by', 'no', 'vs', 'or', 'at', 'its', 'your', 'my', 'top']);

const isWordMatch = (topicNorm: string, titleNorm: string): boolean => {
  const topicWords = topicNorm.split(' ').filter(w => w.length > 1 && !stopWords.has(w));
  if (topicWords.length < 2) return false; // Too few significant words — use substring only
  const titleWords = new Set(titleNorm.split(' '));
  const matchCount = topicWords.filter(w => titleWords.has(w)).length;
  return matchCount / topicWords.length >= 0.9;
};
```

### Impact
Using the log example `"best rca to hdmi converter for gaming"`:
- **Before**: significant words = `["rca", "hdmi", "converter", "gaming"]` (after length>1 filter), matched 2/4 = 50% → but old code included "best","for" making it 4/5 = 80% ✓ false positive
- **After**: significant words = `["rca", "hdmi", "converter", "gaming"]`, needs 90% = 3.6 → needs 4/4 match → `"hdmi switch"` only matches "hdmi" + "gaming" = 2/4 = 50% ✗ correctly rejected

