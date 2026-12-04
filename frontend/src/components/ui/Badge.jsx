import React from 'react';
import './Badge.css';

const STATUS_MAP = {
  TODO: 'todo',
  'IN PROGRESS': 'progress',
  DONE: 'done',
  VERIFIED: 'verified',
  DRAFT: 'todo',
};

const PRIORITY_MAP = {
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  CRITICAL: 'critical',
};

export function StatusBadge({ status }) {
  const key = STATUS_MAP[status] || 'todo';
  return <span className={`tolii-badge tolii-badge--status-${key}`}>{status}</span>;
}

export function PriorityBadge({ priority }) {
  const upper = String(priority || 'LOW').toUpperCase();
  const key = PRIORITY_MAP[upper] || 'low';
  return <span className={`tolii-badge tolii-badge--priority-${key}`}>{upper}</span>;
}

export function ReleaseStatusBadge({ status }) {
  const isCurrent = status === 'Current';
  return (
    <span className={`tolii-release-badge ${isCurrent ? 'tolii-release-badge--current' : 'tolii-release-badge--archived'}`}>
      {isCurrent && <span className="tolii-release-badge__dot" />}
      <span>{status}</span>
    </span>
  );
}
