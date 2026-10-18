export interface TopicExportRow {
  name: string;
  keywords: string[];
  website: string;
}

export const topicExportHeaders = ['Topic', 'Keywords', 'Website'];

export function topicExportValues(row: TopicExportRow): string[] {
  return [row.name, row.keywords.join('; '), row.website];
}

export function createTopicsCsv(rows: TopicExportRow[]): string {
  const cell = (value: string) => {
    // Keep spreadsheet applications from interpreting user-entered text as formulas.
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return '\uFEFF' + [topicExportHeaders, ...rows.map(topicExportValues)]
    .map((row) => row.map(cell).join(','))
    .join('\r\n');
}

export async function deliverTopicExport(blob: Blob, filename: string) {
  const file = new File([blob], filename, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}