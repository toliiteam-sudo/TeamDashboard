const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'code',
  'a',
  'hr',
]);

const DROP_WITH_CONTENT_PATTERN =
  /<\s*(script|style|noscript|iframe|object|embed|svg|math|template|head|meta|link|title|form|input|button|textarea|select)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;

const DROP_SELF_CLOSING_PATTERN =
  /<\s*(script|style|noscript|iframe|object|embed|svg|math|template|head|meta|link|title|form|input|button|textarea|select)\b[^>]*\/?\s*>/gi;

const ANY_TAG_PATTERN = /<\/?[a-z][\s\S]*?>/i;

function isSafeHref(href) {
  if (!href) return false;
  const cleaned = href.replace(/[\u0000-\u001F\u007F\s]+/g, '').toLowerCase();
  return (
    cleaned.startsWith('http://') ||
    cleaned.startsWith('https://') ||
    cleaned.startsWith('mailto:')
  );
}

function extractHref(attrString) {
  if (!attrString) return '';
  const doubleQuoted = attrString.match(/\bhref\s*=\s*"([^"]*)"/i);
  if (doubleQuoted) return doubleQuoted[1];
  const singleQuoted = attrString.match(/\bhref\s*=\s*'([^']*)'/i);
  if (singleQuoted) return singleQuoted[1];
  const unquoted = attrString.match(/\bhref\s*=\s*([^\s"'=<>`]+)/i);
  return unquoted ? unquoted[1] : '';
}

function sanitizeTicketHtml(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';

  // Legacy/plain-text descriptions without HTML tags are preserved as-is.
  if (!ANY_TAG_PATTERN.test(trimmed)) {
    return trimmed;
  }

  let cleaned = trimmed
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(DROP_WITH_CONTENT_PATTERN, '')
    .replace(DROP_SELF_CLOSING_PATTERN, '');

  let dropClosingAnchor = 0;
  cleaned = cleaned.replace(/<\s*(\/?)\s*([a-z0-9-]+)([^>]*)>/gi, (full, slash, rawTag, attrs) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      return '';
    }

    if (slash) {
      if (tag === 'br' || tag === 'hr') return '';
      if (tag === 'a' && dropClosingAnchor > 0) {
        dropClosingAnchor -= 1;
        return '';
      }
      return `</${tag}>`;
    }

    if (tag === 'br' || tag === 'hr') {
      return `<${tag}>`;
    }

    if (tag === 'a') {
      const href = extractHref(attrs).trim();
      if (!isSafeHref(href)) {
        dropClosingAnchor += 1;
        return '';
      }
      const escapedHref = href.replace(/"/g, '&quot;');
      return `<a href="${escapedHref}" target="_blank" rel="noopener noreferrer">`;
    }

    return `<${tag}>`;
  });

  return cleaned.trim();
}

function hasVisibleText(value) {
  if (typeof value !== 'string') return false;
  const plain = value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > 0;
}

module.exports = {
  sanitizeTicketHtml,
  hasVisibleText,
};
