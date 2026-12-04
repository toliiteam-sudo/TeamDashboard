import React from 'react';
import './Tabs.css';

export function Tabs({ tabs = [], activeKey, onChange }) {
  return (
    <div className="tolii-tabs" role="tablist">
      {tabs.map((tab) => {
        const isActive = tab.key === activeKey;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            className={`tolii-tab ${isActive ? 'tolii-tab--active' : ''}`}
            onClick={() => onChange(tab.key)}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
