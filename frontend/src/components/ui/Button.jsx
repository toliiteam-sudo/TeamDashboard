import React from 'react';
import './Button.css';

export function Button({
  variant = 'primary',
  danger = false,
  size = 'md',
  loading = false,
  disabled = false,
  fullWidth = false,
  align = 'center',
  className = '',
  children,
  type = 'button',
  ...props
}) {
  const classes = [
    'tolii-btn',
    `tolii-btn--${variant}`,
    `tolii-btn--${size}`,
    danger ? 'tolii-btn--danger' : '',
    fullWidth ? 'tolii-btn--full' : '',
    align === 'left' ? 'tolii-btn--align-left' : '',
    loading ? 'tolii-btn--loading' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <span className="tolii-btn__spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}
