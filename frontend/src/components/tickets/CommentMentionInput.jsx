import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Avatar } from '../ui/Avatar';
import './CommentMentionInput.css';

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Splits comment text into plain text and recognized @mention segments.
 * Ignores email addresses (e.g. user@example.com) by requiring start-of-string
 * or whitespace before `@` and a boundary after the name.
 */
export function splitCommentMentions(text = '', users = []) {
  if (!text) return [{ type: 'text', value: '' }];
  const names = [...new Set((users || []).map((u) => String(u.name || '').trim()).filter(Boolean))];
  if (names.length === 0) return [{ type: 'text', value: text }];

  // Sort longest names first so multi-word names match before shorter prefixes
  names.sort((a, b) => b.length - a.length);
  const firstNames = names
    .map((n) => n.split(/\s+/)[0])
    .filter(Boolean);
  const allTokens = [...new Set([...names, ...firstNames])].sort((a, b) => b.length - a.length);

  const pattern = new RegExp(
    `(^|\\s)(@(?:${allTokens.map(escapeRegExp).join('|')}))(?=$|[\\s,;:!?)\\]}]|\\.(?=\\s|$))`,
    'gi'
  );

  const segments = [];
  let lastIndex = 0;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const prefix = match[1];
    const mention = match[2];
    const mentionStart = match.index + prefix.length;

    if (mentionStart > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, mentionStart) });
    }
    segments.push({ type: 'mention', value: mention });
    lastIndex = mentionStart + mention.length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ type: 'text', value: text }];
}

function getActiveMentionQuery(value, cursorPos) {
  if (typeof cursorPos !== 'number' || cursorPos < 0) return null;
  const before = value.slice(0, cursorPos);
  const match = before.match(/(?:^|\s)@([^\s@\n]{0,30})$/);
  if (!match) return null;
  const query = match[1];
  const triggerStart = cursorPos - query.length - 1; // index of '@'
  return { query, triggerStart, cursorPos };
}

export function CommentMentionInput({
  label = 'Add a comment',
  placeholder = 'Write a comment... @ to mention',
  value = '',
  onChange,
  users = [],
  rows = 2,
}) {
  const containerRef = useRef(null);
  const textareaRef = useRef(null);
  const backdropRef = useRef(null);

  const [mentionState, setMentionState] = useState(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const filteredUsers = useMemo(() => {
    if (!mentionState) return [];
    const q = mentionState.query.toLowerCase();
    return (users || []).filter((u) => {
      const name = String(u.name || '').toLowerCase();
      return !q || name.includes(q);
    });
  }, [mentionState, users]);

  useEffect(() => {
    setActiveIndex(0);
  }, [mentionState?.query]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setMentionState(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const syncScroll = () => {
    if (backdropRef.current && textareaRef.current) {
      backdropRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  const updateMentionFromCursor = (nextVal, cursorPos) => {
    const active = getActiveMentionQuery(nextVal, cursorPos);
    setMentionState(active);
  };

  const handleChange = (e) => {
    const nextVal = e.target.value;
    const cursorPos = e.target.selectionStart;
    onChange(nextVal);
    updateMentionFromCursor(nextVal, cursorPos);
  };

  const insertMention = (member) => {
    if (!mentionState) return;
    const before = value.slice(0, mentionState.triggerStart);
    const after = value.slice(mentionState.cursorPos);
    const inserted = `@${member.name} `;
    const nextValue = `${before}${inserted}${after}`;
    const nextCursor = before.length + inserted.length;

    onChange(nextValue);
    setMentionState(null);

    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const handleKeyDown = (e) => {
    if (!mentionState || filteredUsers.length === 0) {
      if (e.key === 'Escape' && mentionState) {
        e.preventDefault();
        setMentionState(null);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setMentionState(null);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filteredUsers.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + filteredUsers.length) % filteredUsers.length);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      insertMention(filteredUsers[activeIndex] || filteredUsers[0]);
    }
  };

  const segments = useMemo(() => splitCommentMentions(value, users), [value, users]);

  return (
    <div className="tolii-field" ref={containerRef}>
      {label && <label className="tolii-field__label">{label}</label>}
      <div className="tolii-mention-box">
        <div className="tolii-mention-backdrop" ref={backdropRef} aria-hidden="true">
          <div className="tolii-mention-highlights">
            {segments.map((seg, idx) =>
              seg.type === 'mention' ? (
                <mark key={idx} className="tolii-mention-mark">
                  {seg.value}
                </mark>
              ) : (
                <React.Fragment key={idx}>{seg.value}</React.Fragment>
              )
            )}
            {value.endsWith('\n') ? '\n ' : ''}
          </div>
        </div>

        <textarea
          ref={textareaRef}
          rows={rows}
          className="tolii-textarea tolii-mention-textarea"
          placeholder={placeholder}
          value={value}
          onChange={handleChange}
          onScroll={syncScroll}
          onKeyDown={handleKeyDown}
          onClick={(e) => updateMentionFromCursor(value, e.target.selectionStart)}
        />

        {mentionState && filteredUsers.length > 0 && (
          <div className="tolii-mention-dropdown" role="listbox" aria-label="Mention a team member">
            {filteredUsers.map((u, idx) => (
              <button
                key={u._id}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                className={`tolii-mention-option ${idx === activeIndex ? 'is-active' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertMention(u);
                }}
              >
                <Avatar initial={u.avatarInitial} tone={u.avatarTone} size="sm" />
                <span className="tolii-mention-option__name">{u.name}</span>
                <span className="tolii-mention-option__role">{u.displayRole || u.role}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
