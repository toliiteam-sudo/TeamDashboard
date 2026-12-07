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

const DROP_WITH_CONTENT = new Set([
  'script',
  'style',
  'noscript',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
  'template',
  'head',
  'meta',
  'link',
  'title',
  'form',
  'input',
  'button',
  'textarea',
  'select',
]);

const BLOCK_TAGS = new Set([
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'div',
  'section',
  'article',
  'header',
  'footer',
  'hr',
]);

const RICH_HTML_TAG_REGEX =
  /<\/?(p|br|h[1-6]|ul|ol|li|strong|b|em|i|u|blockquote|pre|code|div|span|a|hr)\b[^>]*>/i;

export function hasRichHtml(value) {
  if (typeof value !== 'string') return false;
  return RICH_HTML_TAG_REGEX.test(value);
}

export function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function plainTextToHtml(text) {
  const normalized = String(text || '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return '';

  const paragraphs = normalized.split(/\n{2,}/);
  return paragraphs
    .map((para) => {
      const lines = para.split('\n').map((line) => escapeHtml(line));
      return `<p>${lines.join('<br>')}</p>`;
    })
    .join('');
}

function isSafeHref(href) {
  if (!href) return false;
  const cleaned = href.replace(/[\u0000-\u001F\u007F\s]+/g, '').toLowerCase();
  return (
    cleaned.startsWith('http://') ||
    cleaned.startsWith('https://') ||
    cleaned.startsWith('mailto:')
  );
}

function parseInlineFormatting(el) {
  const styleAttr = (el.getAttribute('style') || '').toLowerCase();
  const fontWeightMatch = styleAttr.match(/font-weight\s*:\s*([^;]+)/i);
  const fontStyleMatch = styleAttr.match(/font-style\s*:\s*([^;]+)/i);
  const textDecMatch = styleAttr.match(/text-decoration(?:-line)?\s*:\s*([^;]+)/i);

  const fontWeightVal = fontWeightMatch ? fontWeightMatch[1].trim() : '';
  const numericWeight = Number.parseInt(fontWeightVal, 10);
  const isNormalWeight =
    fontWeightVal === 'normal' ||
    fontWeightVal === '400' ||
    (!Number.isNaN(numericWeight) && numericWeight < 600);
  const isBold =
    fontWeightVal === 'bold' ||
    fontWeightVal === 'bolder' ||
    (!Number.isNaN(numericWeight) && numericWeight >= 600);

  const isItalic = fontStyleMatch ? fontStyleMatch[1].includes('italic') : false;
  const isUnderline = textDecMatch ? textDecMatch[1].includes('underline') : false;

  return { isNormalWeight, isBold, isItalic, isUnderline };
}

function hasBlockChild(el) {
  return Array.from(el.childNodes).some(
    (child) =>
      child.nodeType === 1 && BLOCK_TAGS.has(child.tagName.toLowerCase())
  );
}

function sanitizeNode(node, doc) {
  if (node.nodeType === 3) {
    return doc.createTextNode(node.nodeValue || '');
  }
  if (node.nodeType !== 1) {
    return null;
  }

  const rawTag = node.tagName.toLowerCase();
  if (DROP_WITH_CONTENT.has(rawTag)) {
    return null;
  }

  const fragment = doc.createDocumentFragment();
  for (const child of Array.from(node.childNodes)) {
    const cleanChild = sanitizeNode(child, doc);
    if (cleanChild) {
      fragment.appendChild(cleanChild);
    }
  }

  const { isNormalWeight, isBold, isItalic, isUnderline } = parseInlineFormatting(node);

  // Google Docs wraps pasted content in <b style="font-weight:normal">...</b>
  if (rawTag === 'b' && isNormalWeight) {
    return fragment;
  }

  let targetTag = rawTag;
  if (rawTag === 'b') targetTag = 'strong';
  if (rawTag === 'i') targetTag = 'em';

  if (rawTag === 'div') {
    if (hasBlockChild(node)) {
      return fragment;
    }
    if (!fragment.textContent?.trim() && !fragment.querySelector?.('br')) {
      return null;
    }
    targetTag = 'p';
  }

  if (rawTag === 'span') {
    let wrapped = fragment;
    if (isUnderline) {
      const u = doc.createElement('u');
      u.appendChild(wrapped);
      wrapped = u;
    }
    if (isItalic) {
      const em = doc.createElement('em');
      em.appendChild(wrapped);
      wrapped = em;
    }
    if (isBold) {
      const strong = doc.createElement('strong');
      strong.appendChild(wrapped);
      wrapped = strong;
    }
    return wrapped;
  }

  if (!ALLOWED_TAGS.has(targetTag)) {
    return fragment;
  }

  if (targetTag === 'a') {
    const href = (node.getAttribute('href') || '').trim();
    if (!isSafeHref(href)) {
      return fragment;
    }
    const anchor = doc.createElement('a');
    anchor.setAttribute('href', href);
    anchor.setAttribute('target', '_blank');
    anchor.setAttribute('rel', 'noopener noreferrer');
    anchor.appendChild(fragment);
    return anchor;
  }

  const cleanEl = doc.createElement(targetTag);
  cleanEl.appendChild(fragment);

  if ((targetTag === 'strong' || targetTag === 'em' || targetTag === 'u') && !cleanEl.textContent) {
    return fragment;
  }

  return cleanEl;
}

export function sanitizeRichHtml(dirtyHtml) {
  if (typeof dirtyHtml !== 'string' || !dirtyHtml.trim()) {
    return '';
  }

  if (typeof DOMParser === 'undefined') {
    return dirtyHtml
      .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, '')
      .trim();
  }

  const parser = new DOMParser();
  const parsed = parser.parseFromString(dirtyHtml, 'text/html');
  const outDoc = parsed.implementation.createHTMLDocument('');
  const container = outDoc.createElement('div');

  for (const child of Array.from(parsed.body.childNodes)) {
    const clean = sanitizeNode(child, outDoc);
    if (clean) {
      container.appendChild(clean);
    }
  }

  // Wrap stray top-level text nodes or inline elements if mixed with blocks? Keep clean HTML
  return container.innerHTML.trim();
}

export function stripHtmlToText(html) {
  if (typeof html !== 'string') return '';
  if (typeof DOMParser !== 'undefined') {
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    return (parsed.body.textContent || '').replace(/\u00A0/g, ' ').trim();
  }
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isRichTextEmpty(value) {
  return stripHtmlToText(value).length === 0;
}

export function normalizeDescriptionForEditor(value) {
  if (!value || typeof value !== 'string') return '';
  if (hasRichHtml(value)) {
    return sanitizeRichHtml(value);
  }
  return plainTextToHtml(value);
}

export function prepareDescriptionForDisplay(value) {
  if (!value || typeof value !== 'string') return '';
  if (hasRichHtml(value)) {
    return sanitizeRichHtml(value);
  }
  return plainTextToHtml(value);
}
