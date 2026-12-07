const columns = [
  'record_date',
  'normalized_value',
  'unit',
  'source_name',
  'source_time',
  'fetched_at',
  'source_url',
];

function csvField(value) {
  let field = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(field)) field = "'" + field;
  return /[",\r\n]/.test(field) ? '"' + field.replaceAll('"', '""') + '"' : field;
}

export function buildExport(rows) {
  if (rows.length === 0) return null;

  const ordered = [...rows].sort((a, b) => a.record_date.localeCompare(b.record_date));
  const lines = [
    columns.join(','),
    ...ordered.map(row => columns.map(column => csvField(row[column])).join(',')),
  ];
  const latestDate = ordered[ordered.length - 1].record_date;

  return {
    filename: `weather-records-${latestDate}.csv`,
    mime: 'text/csv;charset=utf-8',
    text: `\uFEFF${lines.join('\r\n')}\r\n`,
  };
}
