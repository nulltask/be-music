export function decodeText(bytes: Uint8Array): string {
  return new TextDecoder('shift_jis').decode(bytes).replace(/^\ufeff/u, '');
}

/** The rows of a skin's text whose first column starts with `#`. A theme's CSV files hold thousands of other lines. */
export function parseRows(text: string): string[][] {
  const rows: string[][] = [];
  for (const line of text.split('\n')) {
    const content = stripComment(line).trim();
    // A row's columns can stand in quotes, its first one too.
    if (!content.startsWith('#') && !startsWithQuote(content)) continue;
    const row = parseRow(content);
    if (row[0]!.startsWith('#')) rows.push(row);
  }
  return rows;
}

export function parseRow(line: string): string[] {
  if (!line) {
    return [];
  }
  const values = line.split(line.includes('\t') ? '\t' : ',');
  for (let index = 0; index < values.length; index += 1) values[index] = unquote(values[index]!.trim());
  return values;
}

export function stripComment(line: string): string {
  const index = line.indexOf('//');
  return index >= 0 ? line.slice(0, index) : line;
}

/** A value without the quote at its start and the one at its end, either of which can stand alone. */
function unquote(value: string): string {
  const start = startsWithQuote(value) ? 1 : 0;
  const end = value.length > start && (value.endsWith('"') || value.endsWith("'")) ? value.length - 1 : value.length;
  return start === 0 && end === value.length ? value : value.slice(start, end);
}

function startsWithQuote(value: string): boolean {
  return value.startsWith('"') || value.startsWith("'");
}
