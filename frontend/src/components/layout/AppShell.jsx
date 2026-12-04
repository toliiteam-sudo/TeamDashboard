import React, { useState } from 'react';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import './AppShell.css';

export function AppShell({ breadcrumb, children }) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="tolii-shell">
      <Sidebar mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />
      <div className="tolii-shell__main">
        <Topbar breadcrumb={breadcrumb} onOpenMobileNav={() => setMobileOpen(true)} />
        <main className="tolii-shell__content">{children}</main>
      </div>
    </div>
  );
}
