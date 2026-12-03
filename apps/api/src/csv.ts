/**
 * A small, strict CSV reader (RFC 4180): commas, double-quoted fields with "" escapes, CRLF or LF line ends,
 * a UTF-8 byte-order mark at the start is ignored, and blank rows are skipped. Cell text is data only.
 */

export interface CsvRecord {
  /** Spreadsheet row number (the header is row 1). */
  row: number;
  values: Record<string, string>;
}

export interface CsvResult {
  headers: string[];
  records: CsvRecord[];
  /** File-level problems (no header, unclosed quote, row with too many cells). */
  errors: Array<{ row: number; column: string | null; message: string }>;
}

function splitRows(text: string): { rows: Array<{ line: number; cells: string[] }>; error?: string } {
  const rows: Array<{ line: number; cells: string[] }> = [];
  let cells: string[] = [];
  let cell = "";
  let inQuotes = false;
  let record = 1; // spreadsheet row of the record being read (a cell with line breaks is still one row; V2-06)
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else inQuotes = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === "") inQuotes = true;
    else if (ch === ",") { cells.push(cell); cell = ""; }
    else if (ch === "\r" && text[i + 1] === "\n") { /* handled by \n */ }
    else if (ch === "\n" || ch === "\r") {
      cells.push(cell); rows.push({ line: record, cells }); cells = []; cell = "";
      record++;
    } else cell += ch;
  }
  if (inQuotes) return { rows, error: `A quoted value starting on row ${record} is never closed` };
  if (cell !== "" || cells.length) { cells.push(cell); rows.push({ line: record, cells }); }
  return { rows };
}

export function parseCsv(input: string, maxRows: number): CsvResult {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const { rows, error } = splitRows(text);
  const errors: CsvResult["errors"] = [];
  if (error) errors.push({ row: 1, column: null, message: error });
  const nonBlank = rows.filter((r) => r.cells.some((c) => c.trim() !== ""));
  const head = nonBlank.shift();
  if (!head) return { headers: [], records: [], errors: [...errors, { row: 1, column: null, message: "The file is empty" }] };
  const headers = head.cells.map((h) => h.trim().toLowerCase());
  if (nonBlank.length > maxRows) {
    errors.push({ row: 1, column: null, message: `The file has ${nonBlank.length} rows; the limit is ${maxRows}` });
    return { headers, records: [], errors };
  }
  const records: CsvRecord[] = [];
  for (const r of nonBlank) {
    if (r.cells.length > headers.length && r.cells.slice(headers.length).some((c) => c.trim() !== "")) {
      errors.push({ row: r.line, column: null, message: `This row has ${r.cells.length} values but the header has ${headers.length} columns. If an amount has commas (e.g. 1,50,000), use digits and a dot, e.g. 150000.00` });
      continue;
    }
    const values: Record<string, string> = {};
    headers.forEach((h, i) => { if (h) values[h] = (r.cells[i] ?? "").trim(); });
    records.push({ row: r.line, values });
  }
  return { headers, records, errors };
}

/**
 * Escapes one value for CSV export, neutralising spreadsheet formulas (=, +, -, @, |, tab, CR, LF), also after
 * leading spaces, as the audit export does (security review 2026-12, S-05).
 */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^\s*[=+\-@|\t\r\n]/.test(s) && !/^-\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) || s.startsWith("'") ? `"${s.replace(/"/g, '""')}"` : s;
}
