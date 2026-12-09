export const getNotificationLink = (notification) => {
  if (!notification) return null;
  if (notification.link) {
    if (notification.link.startsWith('/tasks/')) {
      const taskId = notification.link.split('/')[2];
      if (taskId) {
        return `/task-board?highlight=${taskId}&action=view`;
      }
    }
    if (notification.link === '/timesheets' && notification.type === 'TIMESHEET_SUBMITTED') {
      return '/timesheets?tab=team-logs';
    }
    if (notification.link === '/timesheets' && notification.type === 'LEAVE_SUBMITTED') {
      return '/timesheets?tab=leave-logs';
    }
    return notification.link;
  }
  switch (notification.type) {
    case 'TIMESHEET_SUBMITTED':
      return '/timesheets?tab=team-logs';
    case 'LEAVE_SUBMITTED':
      return '/timesheets?tab=leave-logs';
    case 'WORKLOG_SUBMITTED':
    case 'TIMESHEET_APPROVED':
    case 'TIMESHEET_REJECTED':
    case 'LEAVE_APPROVED':
    case 'LEAVE_REJECTED':
      return '/timesheets';
    case 'TASK_ASSIGNED':
    case 'TASK_STATUS_UPDATED':
    case 'TASK_APPROVED':
    case 'TASK_REJECTED':
    case 'TASK_OVERDUE':
    case 'TASK_DUE_24H':
    case 'TASK_DUE_48H':
    case 'TASK_APPROVAL_REQUEST':
      return '/task-board';
    case 'PROJECT_ASSIGNED':
    case 'PROJECT_DUE_7D':
    case 'PROJECT_DUE_48H':
    case 'PROJECT_DUE_24H':
    case 'PROJECT_OVERDUE':
      return '/projects';
    case 'CHAT_MESSAGE':
      return '/chat';
    case 'NEW_ORG_SIGNUP':
      return '/superadmin/orgs';
    case 'PLAN_RENEWED':
    case 'PAYMENT_FAILED':
      return '/billing';
    case 'ORG_PLAN_RENEWED':
    case 'ORG_PAYMENT_FAILED':
      return '/superadmin/billing';
    case 'TICKET_CREATED':
    case 'TICKET_STATUS_UPDATED':
    case 'TICKET_COMMENT':
      return notification.link || '/tickets';
    default:
      return null;
  }
};

const isFeatureEnabled = (user, feature) => {
  if (!feature) return true;
  const activeFeatures = user?.activeFeatures || user?.organization?.activeFeatures;
  if (!activeFeatures || typeof activeFeatures !== 'object') return true;
  const normalized = {};
  Object.keys(activeFeatures).forEach((k) => {
    normalized[k.toLowerCase()] = activeFeatures[k];
  });
  return normalized[feature.toLowerCase()] !== false;
};

const hasPerm = (user, permKey) => {
  if (!permKey) return true;
  if (user?.role === 'ADMIN' || user?.role === 'SUPERADMIN') return true;
  if (!user?.permissions) return true;
  const keys = permKey.split(',');
  return keys.some((key) => user.permissions[key] !== false);
};

export const hasRouteAccess = (link, user) => {
  if (!link || !user) return true;
  const path = String(link).split('?')[0];

  if (path.startsWith('/superadmin')) {
    return user.role === 'SUPERADMIN';
  }
  if (user.role === 'SUPERADMIN') {
    return path.startsWith('/superadmin');
  }
  if (path.startsWith('/billing') || path.startsWith('/organization')) {
    return user.role === 'ADMIN';
  }
  if (path.startsWith('/dashboard')) {
    return hasPerm(user, 'dashboard.view');
  }
  if (path.startsWith('/projects')) {
    return isFeatureEnabled(user, 'projects') && hasPerm(user, 'projects.view');
  }
  if (path.startsWith('/kanban') || path.startsWith('/task-board')) {
    return isFeatureEnabled(user, 'kanban') && hasPerm(user, 'kanban.view');
  }
  if (path.startsWith('/tasks')) {
    return isFeatureEnabled(user, 'tasks') && hasPerm(user, 'tasks.view');
  }
  if (path.startsWith('/documents')) {
    return (user.role !== 'CLIENT' || user?.permissions?.['documents.view'] === true) && hasPerm(user, 'documents.view');
  }
  if (path.startsWith('/team')) {
    return isFeatureEnabled(user, 'team') && hasPerm(user, 'team.view');
  }
  if (path.startsWith('/timesheets')) {
    return isFeatureEnabled(user, 'timesheets') && hasPerm(user, 'timesheets.view');
  }
  if (path.startsWith('/performance')) {
    return isFeatureEnabled(user, 'performance') && hasPerm(user, 'performance.viewOwn,performance.viewAll');
  }
  if (path.startsWith('/chat')) {
    return (user.role !== 'CLIENT' || user?.permissions?.['chat.view'] === true) && isFeatureEnabled(user, 'chat') && hasPerm(user, 'chat.view');
  }
  if (path === '/tickets/new') {
    return isFeatureEnabled(user, 'tickets') && hasPerm(user, 'tickets.create');
  }
  if (path.startsWith('/tickets')) {
    return isFeatureEnabled(user, 'tickets') && hasPerm(user, 'tickets.view');
  }
  if (path.startsWith('/integrations')) {
    return (['ADMIN', 'MANAGER', 'MEMBER'].includes(user.role) || user?.permissions?.['integrations.view'] === true) && isFeatureEnabled(user, 'github') && hasPerm(user, 'integrations.view');
  }
  return true;
};

export const hasNotificationAccess = (notification, user) => {
  if (!notification || !user) return true;
  const link = getNotificationLink(notification);
  if (link) {
    return hasRouteAccess(link, user);
  }
  if (['INTEGRATION_CONNECTED', 'INTEGRATION_DISCONNECTED', 'REPO_LINKED', 'REPO_UNLINKED'].includes(notification.type)) {
    return hasRouteAccess('/integrations', user);
  }
  return true;
};

export const getDashboardFallbackRoute = (user) => {
  if (!user) return '/dashboard';
  if (user.role === 'SUPERADMIN') return '/superadmin';
  if (user.role === 'ADMIN' || user.permissions?.['dashboard.view'] !== false) return '/dashboard';
  if (hasRouteAccess('/projects', user)) return '/projects';
  if (hasRouteAccess('/tasks', user)) return '/tasks';
  if (hasRouteAccess('/task-board', user)) return '/task-board';
  if (hasRouteAccess('/tickets', user)) return '/tickets';
  return '/settings';
};
