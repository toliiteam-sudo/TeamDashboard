import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  hasRichHtml,
  isRichTextEmpty,
  normalizeDescriptionForEditor,
  plainTextToHtml,
  prepareDescriptionForDisplay,
  sanitizeRichHtml,
} from '../../utils/richText';
import './RichTextEditor.css';

function insertHtmlAtSelection(editorEl, html) {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || !editorEl.contains(selection.anchorNode)) {
    editorEl.focus();
    const fallbackRange = document.createRange();
    fallbackRange.selectNodeContents(editorEl);
    fallbackRange.collapse(false);
    selection?.removeAllRanges();
    selection?.addRange(fallbackRange);
  }

  if (typeof document.execCommand === 'function') {
    const inserted = document.execCommand('insertHTML', false, html);
    if (inserted) return;
  }

  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) {
    editorEl.insertAdjacentHTML('beforeend', html);
    return;
  }

  const range = sel.getRangeAt(0);
  range.deleteContents();
  const temp = document.createElement('div');
  temp.innerHTML = html;
  const frag = document.createDocumentFragment();
  let lastNode = null;
  while (temp.firstChild) {
    lastNode = frag.appendChild(temp.firstChild);
  }
  range.insertNode(frag);
  if (lastNode) {
    const newRange = document.createRange();
    newRange.setStartAfter(lastNode);
    newRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(newRange);
  }
}

export function RichTextEditor({
  label,
  required = false,
  error = '',
  value = '',
  onChange,
  placeholder = 'Describe the issue or change, including context and impact.',
  minHeight = 120,
  className = '',
}) {
  const editorRef = useRef(null);
  const lastEmittedRef = useRef('');
  const [empty, setEmpty] = useState(() => isRichTextEmpty(value));
  const [activeFormats, setActiveFormats] = useState({
    bold: false,
    italic: false,
    underline: false,
    ul: false,
    ol: false,
  });

  const syncEmptyState = useCallback((html) => {
    setEmpty(isRichTextEmpty(html));
  }, []);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;

    const normalizedIncoming = normalizeDescriptionForEditor(value);
    if (value === lastEmittedRef.current) {
      return;
    }

    if (el.innerHTML !== normalizedIncoming) {
      el.innerHTML = normalizedIncoming;
    }
    lastEmittedRef.current = value || '';
    syncEmptyState(normalizedIncoming);
  }, [value, syncEmptyState]);

  const refreshActiveFormats = useCallback(() => {
    const el = editorRef.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) {
      return;
    }
    try {
      setActiveFormats({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        ul: document.queryCommandState('insertUnorderedList'),
        ol: document.queryCommandState('insertOrderedList'),
      });
    } catch {
      // Ignore queryCommandState errors in unsupported contexts
    }
  }, []);

  const emitChange = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const cleaned = sanitizeRichHtml(el.innerHTML);
    const nextValue = isRichTextEmpty(cleaned) ? '' : cleaned;
    lastEmittedRef.current = nextValue;
    syncEmptyState(nextValue);
    onChange?.(nextValue);
    refreshActiveFormats();
  }, [onChange, refreshActiveFormats, syncEmptyState]);

  const handleFocus = () => {
    try {
      document.execCommand('defaultParagraphSeparator', false, 'p');
    } catch {
      // Ignore if unsupported
    }
    refreshActiveFormats();
  };

  const handlePaste = (e) => {
    const clipboard = e.clipboardData;
    if (!clipboard) return;

    const rawHtml = clipboard.getData('text/html');
    const rawPlain = clipboard.getData('text/plain');

    if (!rawHtml && !rawPlain) return;

    e.preventDefault();

    let htmlToInsert = '';
    if (rawHtml && hasRichHtml(rawHtml)) {
      htmlToInsert = sanitizeRichHtml(rawHtml);
    }
    if (!htmlToInsert && rawPlain) {
      htmlToInsert = plainTextToHtml(rawPlain);
    }
    if (!htmlToInsert) return;

    const el = editorRef.current;
    if (!el) return;

    insertHtmlAtSelection(el, htmlToInsert);
    emitChange();
  };

  const applyCommand = (command, commandValue = null) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    try {
      document.execCommand(command, false, commandValue);
    } catch {
      // Ignore unsupported commands
    }
    emitChange();
  };

  return (
    <div className={`tolii-field ${className}`}>
      {label && (
        <label className="tolii-field__label">
          {label}
          {required && <span className="tolii-field__req"> *</span>}
        </label>
      )}
      <div className={`tolii-rte ${error ? 'tolii-rte--error' : ''}`}>
        <div className="tolii-rte__toolbar" role="toolbar" aria-label="Description formatting">
          <button
            type="button"
            className="tolii-rte__btn"
            title="Heading 2"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyCommand('formatBlock', '<h2>')}
          >
            H2
          </button>
          <button
            type="button"
            className="tolii-rte__btn"
            title="Heading 3"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyCommand('formatBlock', '<h3>')}
          >
            H3
          </button>
          <button
            type="button"
            className="tolii-rte__btn"
            title="Normal paragraph"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyCommand('formatBlock', '<p>')}
          >
            P
          </button>
          <span className="tolii-rte__sep" aria-hidden="true" />
          <button
            type="button"
            className={`tolii-rte__btn ${activeFormats.bold ? 'tolii-rte__btn--active' : ''}`}
            title="Bold (Ctrl+B)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyCommand('bold')}
          >
            <strong>B</strong>
          </button>
          <button
            type="button"
            className={`tolii-rte__btn ${activeFormats.italic ? 'tolii-rte__btn--active' : ''}`}
            title="Italic (Ctrl+I)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyCommand('italic')}
          >
            <em>I</em>
          </button>
          <button
            type="button"
            className={`tolii-rte__btn ${activeFormats.underline ? 'tolii-rte__btn--active' : ''}`}
            title="Underline (Ctrl+U)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyCommand('underline')}
          >
            <u>U</u>
          </button>
          <span className="tolii-rte__sep" aria-hidden="true" />
          <button
            type="button"
            className={`tolii-rte__btn ${activeFormats.ul ? 'tolii-rte__btn--active' : ''}`}
            title="Bullet list"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyCommand('insertUnorderedList')}
          >
            • List
          </button>
          <button
            type="button"
            className={`tolii-rte__btn ${activeFormats.ol ? 'tolii-rte__btn--active' : ''}`}
            title="Numbered list"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyCommand('insertOrderedList')}
          >
            1. List
          </button>
          <span className="tolii-rte__sep" aria-hidden="true" />
          <button
            type="button"
            className="tolii-rte__btn"
            title="Clear formatting"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyCommand('removeFormat')}
          >
            Clear
          </button>
        </div>

        <div
          ref={editorRef}
          className={`tolii-rte__editor tolii-rich-content${empty ? ' tolii-rte__editor--empty' : ''}`}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label={label || 'Description'}
          data-placeholder={placeholder}
          style={{ minHeight: `${minHeight}px` }}
          onFocus={handleFocus}
          onInput={emitChange}
          onBlur={emitChange}
          onKeyUp={refreshActiveFormats}
          onMouseUp={refreshActiveFormats}
          onPaste={handlePaste}
        />
      </div>
      {error && <span className="tolii-field__error">{error}</span>}
    </div>
  );
}

export function RichTextContent({ content = '', className = '' }) {
  const safeHtml = prepareDescriptionForDisplay(content);
  if (!safeHtml) return null;
  return (
    <div
      className={`tolii-rich-content ${className}`.trim()}
      dangerouslySetInnerHTML={{ __html: safeHtml }}
    />
  );
}
