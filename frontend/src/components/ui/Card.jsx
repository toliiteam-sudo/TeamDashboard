import React from 'react';
import './Card.css';

export function Card({ children, className = '', padding = 'md', tint = false, ...props }) {
  return (
    <div
      className={`tolii-card tolii-card--pad-${padding} ${tint ? 'tolii-card--tint' : ''} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
