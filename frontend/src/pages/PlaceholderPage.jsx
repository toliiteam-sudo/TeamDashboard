import React from 'react';
import { AppShell } from '../components/layout/AppShell';
import { Card } from '../components/ui/Card';

export function PlaceholderPage({ title }) {
  return (
    <AppShell breadcrumb={title}>
      <div className="tolii-page-header">
        <div>
          <h1 className="tolii-page-title">{title}</h1>
          <p className="tolii-page-subtitle">
            Reference screenshot for this screen will be implemented in the next batch.
          </p>
        </div>
      </div>

      <Card>
        <div className="tolii-state-message">
          Ready for the <strong>{title}</strong> reference screenshot.
        </div>
      </Card>
    </AppShell>
  );
}
