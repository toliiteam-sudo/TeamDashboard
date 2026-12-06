import React from 'react';
import './Input.css';

export function Input({
  label,
  required = false,
  error = '',
  icon = null,
  rightAction = null,
  readOnly = false,
  disabled = false,
  className = '',
  ...props
}) {
  const wrapClasses = [
    'tolii-input-wrap',
    icon ? 'tolii-input-wrap--has-icon' : '',
    rightAction ? 'tolii-input-wrap--has-right-action' : '',
    error ? 'tolii-input-wrap--error' : '',
    disabled ? 'tolii-input-wrap--disabled' : '',
    readOnly ? 'tolii-input-wrap--readonly' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="tolii-field">
      {label && (
        <label className="tolii-field__label">
          {label}
          {required && <span className="tolii-field__req"> *</span>}
        </label>
      )}
      <div className={wrapClasses}>
        {icon && <span className="tolii-input-wrap__icon">{icon}</span>}
        <input
          className="tolii-input"
          disabled={disabled}
          readOnly={readOnly}
          {...props}
        />
        {rightAction && <span className="tolii-input-wrap__right-action">{rightAction}</span>}
      </div>
      {error && <span className="tolii-field__error">{error}</span>}
    </div>
  );
}

export function Textarea({
  label,
  required = false,
  error = '',
  rows = 3,
  className = '',
  ...props
}) {
  return (
    <div className="tolii-field">
      {label && (
        <label className="tolii-field__label">
          {label}
          {required && <span className="tolii-field__req"> *</span>}
        </label>
      )}
      <textarea
        rows={rows}
        className={`tolii-textarea ${error ? 'tolii-textarea--error' : ''} ${className}`}
        {...props}
      />
      {error && <span className="tolii-field__error">{error}</span>}
    </div>
  );
}
