// CSV download (UTF-8 with BOM and ";" separator so Excel in Spanish opens it correctly).

/** Numbers with a decimal comma and at most 4 decimals, so Excel in Spanish reads them as numbers. */
const cell = (v) => (typeof v === "number" ? (Number.isFinite(v) ? String(Number(v.toFixed(4))).replace(".", ",") : "") : v);

export function toCsv(columns, rows) {
  const esc = (v) => {
    if (v === null || v === undefined) return "";
    let s = Array.isArray(v) ? v.join(", ") : String(v);
    // Titles and seller names come from other sites: Excel must not run one that looks like a formula.
    if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d.,\s]+[%€]?$/.test(s)) s = "'" + s;
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map((c) => esc(c.label)).join(";")];
  for (const r of rows) lines.push(columns.map((c) => esc(cell(typeof c.value === "function" ? c.value(r) : r[c.key]))).join(";"));
  return "﻿" + lines.join("\r\n");
}

export function downloadCsv(filename, columns, rows) {
  const blob = new Blob([toCsv(columns, rows)], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
}
