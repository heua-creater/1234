const columns = [
  'record_date',
  'normalized_value',
  'unit',
  'source_name',
  'source_time',
  'fetched_at',
  'source_url',
];

function field(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // 문자열 필드만 수식 방어 (숫자 값은 음수 기온 등을 그대로 유지)
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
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
