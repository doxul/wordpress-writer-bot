# Cluster 25,760 Browens Gifts keywords

Report only. No keywords are removed and nothing changes in the app or on WordPress.

## What you get
One Excel file, plus a CSV copy, saved to Files:
- **Clusters sheet:** every keyword with its search volume, its cluster name and its group. Rows are sorted by cluster, with the biggest-volume clusters first and the biggest keywords first inside each cluster. Cluster rows are shaded in alternating colours so each cluster is easy to spot.
- **Summary sheet:** one row per cluster, showing the cluster name, the main keyword, the number of keywords and the total volume.
- **Check:** the file will still have all 25,760 rows. The first row of your file ("gifts for dad", 550,000) is included as a keyword too.

## How keywords are grouped
1. **Recipient groups** (dad, mom, him, her, grandpa, teacher, coach, nurse, boyfriend and so on). Close variants are merged, for example dad/father/daddy and mom/mother/mum.
2. **Clusters inside each group,** based on the occasion or interest (birthday, Christmas, Mother's Day, anniversary, fishing, golf, gardening and so on). Word order and plurals don't matter, so "fishing gifts for dad" and "dad gifts for fishing" land in the same cluster.
3. **Similar wording** is matched to catch near-identical phrasings.
4. Keywords with no clear recipient go into an occasion or interest group. Anything left goes into "Other / general" rather than being dropped.

## Technical details
- Python with pandas and scikit-learn. Grouping uses normalised tokens (lowercased, singular, synonym map, stopwords like gift/gifts/for/best/ideas removed). Clusters use recipient + topic keys, then TF-IDF character n-grams with agglomerative clustering to merge leftovers.
- The script runs in /tmp. Output files are saved to /mnt/documents.
