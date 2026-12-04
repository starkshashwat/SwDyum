import DOMPurify from 'dompurify';

/**
 * Sanitizes untrusted HTML (e.g. email templates, rich-text previews)
 * before rendering or passing into dangerouslySetInnerHTML.
 */
export function sanitizeHtml(html, options = {}) {
  if (html === null || html === undefined) return '';
  return DOMPurify.sanitize(String(html), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus'],
    ...options,
  });
}

/**
 * Neutralizes CSV formula-injection payloads (=, +, -, @, tab, CR)
 * and safely quotes RFC-4180 CSV cells.
 */
export function escapeCsvCell(val) {
  if (val === null || val === undefined) return '';
  let str = String(val);
  const needsFormulaPrefix = /^[=+\-@\t\r]/.test(str);
  if (needsFormulaPrefix) {
    str = `'${str}`;
  }
  if (needsFormulaPrefix || /[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Builds a complete CSV string from header labels and row arrays.
 */
export function buildCsvContent(headers, rows) {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headerLine, ...bodyLines].join('\r\n');
}
