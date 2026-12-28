import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  getEffectiveRole,
  verifyLocalSessionToken,
  type EffectiveRole,
} from '../lib/localAuth.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';

export interface AuthUserIdentity {
  uid: string;
  email: string;
  name?: string;
  picture?: string;
  userId?: number;
  username?: string | null;
  effectiveRole?: EffectiveRole;
}

export interface AuthRequest extends Request {
  user?: (DecodedIdToken | AuthUserIdentity) & {
    uid: string;
    email?: string;
    name?: string;
    picture?: string;
  };
  dbUser?: typeof users.$inferSelect;
  effectiveRole?: EffectiveRole;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing bearer token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty bearer token' });
    return;
  }

  // 1. Check HMAC-signed local session token (Master Admin / Username signup)
  const localPayload = verifyLocalSessionToken(token);
  if (localPayload) {
    try {
      const [dbUser] = await db
        .select()
        .from(users)
        .where(eq(users.id, localPayload.userId))
        .limit(1);

      if (!dbUser) {
        res.status(401).json({ error: 'Unauthorized: Account not found.' });
        return;
      }
      if (dbUser.accountStatus === 'suspended' && !dbUser.isDesignatedMasterAdmin) {
        res.status(403).json({
          error: 'Account suspended. Contact a Master Admin for assistance.',
        });
        return;
      }
      const role = getEffectiveRole(dbUser);
      req.dbUser = dbUser;
      req.effectiveRole = role;
      req.user = {
        uid: dbUser.uid,
        email: dbUser.email,
        name: dbUser.displayName ?? undefined,
        picture: dbUser.photoUrl ?? undefined,
        userId: dbUser.id,
        username: dbUser.username,
        effectiveRole: role,
      };
      next();
      return;
    } catch (err) {
      console.error('Error verifying local session user:', err);
      res.status(500).json({ error: 'Authentication verification failed.' });
      return;
    }
  }

  // 2. Fallback to existing Firebase Google Sign-In ID token
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    const [existing] = await db
      .select()
      .from(users)
      .where(eq(users.uid, decoded.uid))
      .limit(1);
    if (existing) {
      if (existing.accountStatus === 'suspended' && !existing.isDesignatedMasterAdmin) {
        res.status(403).json({
          error: 'Account suspended. Contact a Master Admin for assistance.',
        });
        return;
      }
      req.dbUser = existing;
      req.effectiveRole = getEffectiveRole(existing);
    } else {
      req.effectiveRole = 'user';
    }
    next();
    return;
  } catch (error) {
    console.error('Error verifying authentication token:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid token' });
    return;
  }
};

export const requireAdminOrMaster = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  const role = req.effectiveRole;
  if (role === 'master_admin' || role === 'administrator') {
    next();
    return;
  }
  res.status(403).json({
    error: 'Forbidden: Administrator or Master Admin access required.',
  });
};

export const requireMasterAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (req.effectiveRole === 'master_admin') {
    next();
    return;
  }
  res.status(403).json({
    error: 'Forbidden: Master Admin access required.',
  });
};
