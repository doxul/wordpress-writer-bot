# src/components/bulk

- Bulk jobs snapshot `style_color`/`style_font` at start for every template via tested `src/lib/bulkJobStyle.ts`; Retry Failed (history) copies them — the worker reads the template live, so unsaved styles changed mid-run.
