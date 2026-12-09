import { NOTIFICATION_CATEGORIES, DEFAULT_NOTIFICATION_PREFERENCES } from '../controllers/userController.js';
import prisma from '../lib/prisma.js';
import { getDefaultPermissions, applyCustomRolePermissions } from '../config/permissionDefaults.js';

const getNotificationAccessRequirement = (type, link) => {
  const path = link ? String(link).split('?')[0] : '';

  if (path.startsWith('/superadmin') || ['NEW_ORG_SIGNUP', 'ORG_PLAN_RENEWED', 'ORG_PAYMENT_FAILED'].includes(type)) {
    return { allowedRoles: ['SUPERADMIN'] };
  }
  if (path.startsWith('/billing') || path.startsWith('/organization') || ['PLAN_RENEWED', 'PAYMENT_FAILED'].includes(type)) {
    return { allowedRoles: ['ADMIN'] };
  }
  if (path.startsWith('/tasks/')) {
    // NotificationBell maps /tasks/:id -> /task-board?highlight=:id&action=view
    return { feature: 'kanban', permKeys: ['kanban.view'] };
  }
  if (path === '/tasks') {
    return { feature: 'tasks', permKeys: ['tasks.view'] };
  }
  if (path.startsWith('/task-board') || path.startsWith('/kanban')) {
    return { feature: 'kanban', permKeys: ['kanban.view'] };
  }
  if (path.startsWith('/projects')) {
    return { feature: 'projects', permKeys: ['projects.view'] };
  }
  if (path.startsWith('/documents')) {
    return { permKeys: ['documents.view'], disallowedRoles: ['CLIENT'] };
  }
  if (path.startsWith('/timesheets')) {
    return { feature: 'timesheets', permKeys: ['timesheets.view'] };
  }
  if (path.startsWith('/performance')) {
    return { feature: 'performance', permKeys: ['performance.viewOwn', 'performance.viewAll'] };
  }
  if (path.startsWith('/chat')) {
    return { feature: 'chat', permKeys: ['chat.view'], disallowedRoles: ['CLIENT'] };
  }
  if (path === '/tickets/new') {
    return { feature: 'tickets', permKeys: ['tickets.create'] };
  }
  if (path.startsWith('/tickets')) {
    return { feature: 'tickets', permKeys: ['tickets.view'] };
  }
  if (path.startsWith('/team')) {
    return { feature: 'team', permKeys: ['team.view'] };
  }
  if (path.startsWith('/integrations')) {
    return { feature: 'github', permKeys: ['integrations.view'], allowedRoles: ['ADMIN', 'MANAGER', 'MEMBER'] };
  }

  switch (type) {
    case 'TIMESHEET_SUBMITTED':
    case 'LEAVE_SUBMITTED':
    case 'WORKLOG_SUBMITTED':
    case 'TIMESHEET_APPROVED':
    case 'TIMESHEET_REJECTED':
    case 'LEAVE_APPROVED':
    case 'LEAVE_REJECTED':
      return { feature: 'timesheets', permKeys: ['timesheets.view'] };
    case 'TASK_ASSIGNED':
    case 'TASK_STATUS_UPDATED':
    case 'TASK_APPROVED':
    case 'TASK_REJECTED':
    case 'TASK_OVERDUE':
    case 'TASK_DUE_24H':
    case 'TASK_DUE_48H':
    case 'TASK_APPROVAL_REQUEST':
    case 'TASK_COMMENT':
      return { feature: 'kanban', permKeys: ['kanban.view'] };
    case 'PROJECT_ASSIGNED':
    case 'PROJECT_UPDATED':
    case 'PROJECT_DELETED':
    case 'PROJECT_DUE_7D':
    case 'PROJECT_DUE_48H':
    case 'PROJECT_DUE_24H':
    case 'PROJECT_OVERDUE':
    case 'DOCUMENT_UPLOADED':
      return { feature: 'projects', permKeys: ['projects.view'] };
    case 'CHAT_MESSAGE':
      return { feature: 'chat', permKeys: ['chat.view'], disallowedRoles: ['CLIENT'] };
    case 'TICKET_CREATED':
    case 'TICKET_STATUS_UPDATED':
    case 'TICKET_COMMENT':
      return { feature: 'tickets', permKeys: ['tickets.view'] };
    case 'TEAM_ASSIGNED':
      return { feature: 'team', permKeys: ['team.view'] };
    case 'INTEGRATION_CONNECTED':
    case 'INTEGRATION_DISCONNECTED':
    case 'REPO_LINKED':
    case 'REPO_UNLINKED':
      return { feature: 'github', permKeys: ['integrations.view'], allowedRoles: ['ADMIN', 'MANAGER', 'MEMBER'] };
    default:
      return null;
  }
};

const userHasNotificationAccess = async (req, userId, type, link) => {
  const reqs = getNotificationAccessRequirement(type, link);
  if (!reqs || !req?.db || !userId) return true;

  try {
    const tenantUser = await req.db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        customRoles: { select: { permissions: true } },
      },
    });

    if (!tenantUser) return true;

    if (reqs.allowedRoles && !reqs.allowedRoles.includes(tenantUser.role)) {
      return false;
    }
    if (reqs.disallowedRoles && reqs.disallowedRoles.includes(tenantUser.role)) {
      return false;
    }

    if (tenantUser.role === 'SUPERADMIN' || tenantUser.role === 'ADMIN') {
      return true;
    }

    const orgId = req.user?.organizationId || req.organization?.id;
    let org = req.organization;
    if (!org && orgId) {
      org = await prisma.organization.findUnique({
        where: { id: orgId },
        select: { rolePermissions: true, activeFeatures: true, customFeatures: true },
      }).catch(() => null);
    }

    const activeFeatures = org?.activeFeatures || org?.customFeatures;
    if (reqs.feature && activeFeatures && typeof activeFeatures === 'object') {
      const normalized = {};
      Object.keys(activeFeatures).forEach((k) => {
        normalized[k.toLowerCase()] = activeFeatures[k];
      });
      if (normalized[reqs.feature.toLowerCase()] === false) {
        return false;
      }
    }

    if (reqs.permKeys && reqs.permKeys.length > 0) {
      const defaults = getDefaultPermissions();
      const orgPermissions = org?.rolePermissions || {};
      let resolvedPermissions = defaults[tenantUser.role]
        ? { ...defaults[tenantUser.role], ...(orgPermissions[tenantUser.role] || {}) }
        : {};

      resolvedPermissions = applyCustomRolePermissions(resolvedPermissions, tenantUser.customRoles);
      const hasAnyAccess = reqs.permKeys.some((key) => resolvedPermissions[key] !== false);
      if (!hasAnyAccess) {
        return false;
      }
    }

    return true;
  } catch (err) {
    console.error('[Notification] Access check error:', err.message);
    return true;
  }
};

const safeSendPush = async (userId, title, message) => {
  try {
    const mod = await import('./firebasePush.js').catch(() => null);
    if (mod && mod.sendPushNotification) {
      await mod.sendPushNotification(userId, title, message);
    }
  } catch (err) {
    // Graceful fallback if firebasePush is missing or not configured
  }
};

/** Fetch user's notification preferences from DB */
const getUserNotificationPrefs = async (db, userId) => {
  try {
    const result = await db.$queryRawUnsafe(
      'SELECT "notificationPreferences" FROM "User" WHERE "id" = $1 LIMIT 1',
      userId
    );
    return result?.[0]?.notificationPreferences || DEFAULT_NOTIFICATION_PREFERENCES;
  } catch {
    // Column might not exist yet — return defaults (all enabled)
    return DEFAULT_NOTIFICATION_PREFERENCES;
  }
};

/** Create and emit an internal notification (respects user preferences & page access) */
export const createNotification = async (req, { userId, title, message, type, link }) => {
    try {
      // Skip notification if user does not have access to the target page/tab
      const hasAccess = await userHasNotificationAccess(req, userId, type, link);
      if (!hasAccess) {
        console.log(`[Notification] Skipped for ${userId} — restricted page/tab for type "${type}" (link: "${link || ''}")`);
        return null;
      }

      // Fetch user preferences
      const prefs = await getUserNotificationPrefs(req.db, userId);
      const category = NOTIFICATION_CATEGORIES[type];
      
      let inAppEnabled = true;
      let pushEnabled = true;

      if (category) {
        if (prefs?.inApp?.[type] !== undefined) {
          inAppEnabled = prefs.inApp[type];
        } else if (prefs?.inApp?.[category] !== undefined) {
          inAppEnabled = prefs.inApp[category];
        }

        if (prefs?.push?.[type] !== undefined) {
          pushEnabled = prefs.push[type];
        } else if (prefs?.push?.[category] !== undefined) {
          pushEnabled = prefs.push[category];
        }
      }

      // 1. In-App Notification (Database & WebSocket)
      if (inAppEnabled) {
        const notification = await req.db.notification.create({
          data: {
            userId,
            title,
            message,
            type,
            link: link || null,
            organizationId: req.user.organizationId,
          },
        });
    
        console.log(`[Notification Debug] Created DB record for ${userId}. Emitting to org-${req.user.organizationId}`);
  
        if (req.io) {
          const room = `org-${req.user.organizationId}`;
          const payload = {
            ...notification,
            actorId: req.user?.id || req.user?.userId
          };
          req.io.to(room).emit('new-notification', payload);
          console.log(`[Notification Debug] Socket emitted to room: ${room}`);
        }
      } else {
        console.log(`[Notification] Skipped in-app for ${userId} — type "${type}" disabled`);
      }

      // 2. Push Notification (Firebase)
      if (pushEnabled) {
        await safeSendPush(userId, title, message);
      }

      // Note: We return null here if inApp was skipped, but that's fine since most callers ignore the return value.
      return inAppEnabled ? { success: true } : null;
    } catch (error) {
      console.error('Failed to create internal notification:', error);
    }
  };

/** Check if a user has email notifications enabled for a given notification type */
export const shouldSendEmail = async (db, userId, notificationType) => {
  const category = NOTIFICATION_CATEGORIES[notificationType];
  if (!category) return true; // Unknown type — send by default

  try {
    const prefs = await getUserNotificationPrefs(db, userId);
    
    let isEnabled = true;
    if (prefs?.email?.[notificationType] !== undefined) {
      isEnabled = prefs.email[notificationType];
    } else if (prefs?.email?.[category] !== undefined) {
      isEnabled = prefs.email[category];
    }
    
    return isEnabled;
  } catch {
    return true; // On error, default to sending
  }
};
