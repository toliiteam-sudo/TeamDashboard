import React, { useEffect } from 'react';
import './Modal.css';

export function Modal({ open, onClose, title, subtitle, children, width = 520 }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="tolii-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div
        className="tolii-modal"
        style={{ maxWidth: `${width}px` }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="tolii-modal__header">
          <div>
            <h3 className="tolii-modal__title">{title}</h3>
            {subtitle && <p className="tolii-modal__subtitle">{subtitle}</p>}
          </div>
          <button
            type="button"
            className="tolii-modal__close"
            onClick={onClose}
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>
        <div className="tolii-modal__body">{children}</div>
      </div>
    </div>
  );
}
