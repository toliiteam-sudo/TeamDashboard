import React, { useEffect, useState } from 'react';
import './Avatar.css';

export function Avatar({ initial = 'K', tone = 'green', size = 'md', src = null, className = '' }) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [src]);

  const showImage = Boolean(src) && !imgError;

  return (
    <span
      className={`tolii-avatar tolii-avatar--${tone} tolii-avatar--${size} ${className}`}
      aria-hidden="true"
    >
      {showImage ? (
        <img
          src={src}
          alt=""
          className="tolii-avatar__img"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
        />
      ) : (
        initial
      )}
    </span>
  );
}
