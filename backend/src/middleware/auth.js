import jwt from 'jsonwebtoken';
import prisma from '../lib/prisma.js';
import { getActiveFeatures, computeIsOrgExpired } from '../controllers/authController.js';

/**
 * Authentication middleware
 * 
 * Verifies JWT token and looks up user in the MAIN database.
 * The MAIN DB stores all user auth records (email, passwordHash, role, organizationId).
 */
export const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const token = authHeader.substring(7);
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    
    // Look up user in MAIN DB (auth lookup table)
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      include: {
        organization: true,
      },
    });

    if (!user) {
      return res.status(401).json({ error: 'User not found' });
    }

    // Resolve active features for the organization
    const activeFeatures = await getActiveFeatures(user.organization);
    user.activeFeatures = activeFeatures;

    if (user.role !== 'SUPERADMIN' && computeIsOrgExpired(user.organization)) {
      const url = req.originalUrl || '';
      const isAllowedWhenExpired =
        url.startsWith('/api/auth/') ||
        url.startsWith('/api/billing/') ||
        url.startsWith('/api/organizations/public');

      if (!isAllowedWhenExpired) {
        return res.status(403).json({
          error: 'Your organization plan has expired. Please renew your subscription to regain access.',
          code: 'PLAN_EXPIRED'
        });
      }
    }

    req.user = user;
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
    next(error);
  }
};

export const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    next();
  };
};

const defaultPermissions = {
  'timesheets.view': { MANAGER: true, MEMBER: true, CLIENT: false },
  'timesheets.viewAll': { MANAGER: true, MEMBER: false, CLIENT: false },
  'timesheets.create': { MANAGER: true, MEMBER: true, CLIENT: false },
  'timesheets.approve': { MANAGER: true, MEMBER: false, CLIENT: false },
  'timesheets.export': { MANAGER: true, MEMBER: false, CLIENT: false },
};

export const hasPermission = (user, permissionKey) => {
  if (!user) return false;
  if (user.role === 'SUPERADMIN' || user.role === 'ADMIN') return true;
  
  const role = user.role;
  const permissions = user.organization?.rolePermissions;
  
  if (permissions && permissions[role] && typeof permissions[role][permissionKey] === 'boolean') {
    return permissions[role][permissionKey];
  }
  
  if (defaultPermissions[permissionKey] && typeof defaultPermissions[permissionKey][role] === 'boolean') {
    return defaultPermissions[permissionKey][role];
  }
  
  return false;
};

export const requirePermission = (permissionKey) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    if (!hasPermission(req.user, permissionKey)) {
      return res.status(403).json({ error: `Insufficient permissions. Requires: ${permissionKey}` });
    }

    next();
  };
};
