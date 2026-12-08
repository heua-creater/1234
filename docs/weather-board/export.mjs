const columns = [
  'record_date',
  'normalized_value',
  'unit',
  'source_name',
  'source_time',
  'fetched_at',
  'source_url',
];

// Spreadsheet apps may evaluate text that starts with these characters as a formula.
const formulaStart = /^[=+\-@\t\r]/;

function field(value) {
  if (value === null || value === undefined) return '';
  // Numbers (e.g. negative temperatures) are data, not text, so they are left as-is.
  let text = String(value);
  if (typeof value === 'string' && formulaStart.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function buildExport(rows) {
  if (rows.length === 0) return null;

  const ordered = [...rows].sort((a, b) => a.record_date.localeCompare(b.record_date));
  const lines = [
    columns.join(','),
    ...ordered.map(row => columns.map(column => field(row[column])).join(',')),
  ];
  const latestDate = ordered[ordered.length - 1].record_date;

  return {
    filename: `weather-records-${latestDate}.csv`,
    mime: 'text/csv;charset=utf-8',
    text: `\uFEFF${lines.join('\r\n')}\r\n`,
  };
}
