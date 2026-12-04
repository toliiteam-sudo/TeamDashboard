import React from 'react';
import './Avatar.css';

export function Avatar({ initial = 'K', tone = 'green', size = 'md', className = '' }) {
  return (
    <span
      className={`tolii-avatar tolii-avatar--${tone} tolii-avatar--${size} ${className}`}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}
