import React from 'react';
import './Select.css';

export function Select({
  label,
  required = false,
  options = [],
  value,
  onChange,
  placeholder = '',
  compact = false,
  className = '',
  ...props
}) {
  return (
    <div className={`tolii-select-field ${compact ? 'tolii-select-field--compact' : ''} ${className}`}>
      {label && (
        <label className="tolii-field__label">
          {label}
          {required && <span className="tolii-field__req"> *</span>}
        </label>
      )}
      <div className="tolii-select-wrap">
        <select
          className="tolii-select"
          value={value}
          onChange={onChange}
          {...props}
        >
          {placeholder && <option value="">{placeholder}</option>}
          {options.map((opt) => {
            const val = typeof opt === 'string' ? opt : opt.value;
            const lbl = typeof opt === 'string' ? opt : opt.label;
            const optDisabled = typeof opt === 'object' ? Boolean(opt.disabled) : false;
            return (
              <option key={val} value={val} disabled={optDisabled}>
                {lbl}
              </option>
            );
          })}
        </select>
        <span className="tolii-select-wrap__caret" aria-hidden="true">▾</span>
      </div>
    </div>
  );
}
