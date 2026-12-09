export const PROFILE_TABS = [
  { key: 'dashboard.view', label: 'Dashboard' },
  { key: 'projects.view', label: 'Projects' },
  { key: 'kanban.view', label: 'Kanban Board' },
  { key: 'tasks.view', label: 'Tasks' },
  { key: 'documents.view', label: 'Documents' },
  { key: 'tickets.view', label: 'Tickets' },
  { key: 'team.view', label: 'Team' },
  { key: 'chat.view', label: 'Chat' },
  { key: 'performance.viewOwn', label: 'Performance' },
  { key: 'timesheets.view', label: 'Timesheets' },
  { key: 'integrations.view', label: 'Integrations' },
];

export const getDefaultProfileTabs = () => ({
  'dashboard.view': true,
  'projects.view': true,
  'kanban.view': true,
  'tasks.view': true,
  'documents.view': true,
  'tickets.view': false,
  'team.view': false,
  'chat.view': true,
  'performance.viewOwn': true,
  'timesheets.view': true,
  'integrations.view': false,
});
