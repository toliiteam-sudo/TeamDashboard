export function getBreadcrumbs({
  pathname = '/',
  search = '',
  state = null,
  breadcrumb = '',
  rootLabel = 'Workspace',
}) {
  const root = { label: rootLabel, to: '/' };
  const currentUrl = `${pathname}${search || ''}`;

  if (pathname === '/') {
    return [root, { label: 'Dashboard', to: '/' }];
  }
  if (pathname === '/projects') {
    return [root, { label: 'Projects', to: '/projects' }];
  }
  if (pathname === '/kanban') {
    return [root, { label: 'Board / Calendar', to: currentUrl }];
  }
  if (pathname === '/tickets') {
    return [root, { label: 'Tickets', to: currentUrl }];
  }
  if (pathname === '/tickets/new') {
    return [
      root,
      { label: 'Tickets', to: '/tickets' },
      { label: 'Create Ticket', to: currentUrl },
    ];
  }
  if (pathname.startsWith('/tickets/')) {
    if (state?.from === 'board') {
      return [
        root,
        { label: 'Board', to: state.fromPath || '/kanban' },
        { label: 'Ticket Detail', to: currentUrl },
      ];
    }
    if (state?.from === 'my-tasks') {
      return [
        root,
        { label: 'My Tasks', to: state.fromPath || '/my-tasks' },
        { label: 'Ticket Detail', to: currentUrl },
      ];
    }
    return [
      root,
      { label: 'Tickets', to: state?.fromPath || '/tickets' },
      { label: 'Ticket Detail', to: currentUrl },
    ];
  }
  if (pathname === '/team') {
    return [root, { label: 'Team', to: currentUrl }];
  }
  if (pathname.startsWith('/team/')) {
    return [
      root,
      { label: 'Team', to: '/team' },
      { label: 'Member Workload', to: currentUrl },
    ];
  }
  if (pathname === '/releases') {
    return [root, { label: 'Releases', to: currentUrl }];
  }
  if (pathname.startsWith('/releases/')) {
    return [
      root,
      { label: 'Releases', to: '/releases' },
      { label: 'Release Details', to: currentUrl },
    ];
  }
  if (pathname === '/notifications') {
    return [root, { label: 'Notifications', to: currentUrl }];
  }
  if (pathname === '/my-tasks') {
    return [root, { label: 'My Tasks', to: currentUrl }];
  }
  if (pathname === '/settings') {
    return [root, { label: 'Settings', to: currentUrl }];
  }
  if (pathname === '/help') {
    return [root, { label: 'Help', to: currentUrl }];
  }

  return [root, { label: breadcrumb || 'Workspace', to: currentUrl }];
}
