import crypto from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';

export type EffectiveRole = 'master_admin' | 'administrator' | 'user';

export const DESIGNATED_MASTER_ADMINS = [
  {
    username: 'zernyaj',
    displayName: 'Zernyaj (Master Admin)',
    email: 'zernyaj@fieldmark.local',
    envPasswordVar: 'MASTER_ADMIN_ZERNYAJ_PASSWORD',
  },
  {
    username: 'just_in',
    displayName: 'Just In (Master Admin)',
    email: 'just_in@fieldmark.local',
    envPasswordVar: 'MASTER_ADMIN_JUST_IN_PASSWORD',
  },
] as const;

export const RESERVED_USERNAMES = new Set<string>(
  DESIGNATED_MASTER_ADMINS.map((m) => m.username),
);

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.AUTH_SESSION_SECRET?.trim() || EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export interface LocalTokenPayload {
  sub: string;
  userId: number;
  username: string | null;
  role: EffectiveRole;
  exp: number;
  typ: 'local';
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return Buffer.from(base64, 'base64').toString('utf8');
}

export function signLocalSessionToken(params: {
  uid: string;
  userId: number;
  username: string | null;
  role: EffectiveRole;
}): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload: LocalTokenPayload = {
    sub: params.uid,
    userId: params.userId,
    username: params.username,
    role: params.role,
    exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24, // 24 hours
    typ: 'local',
  };
  const body = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(`${header}.${body}`)
    .digest();
  return `${header}.${body}.${base64UrlEncode(sig)}`;
}

export function verifyLocalSessionToken(token: string): LocalTokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const expectedSig = base64UrlEncode(
      crypto
        .createHmac('sha256', getSessionSecret())
        .update(`${header}.${body}`)
        .digest(),
    );
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(base64UrlDecode(body)) as LocalTokenPayload;
    if (parsed.typ !== 'local') return null;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    if (!Number.isInteger(parsed.userId) || parsed.userId <= 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getEffectiveRole(user: {
  role: string;
  isDesignatedMasterAdmin?: boolean;
}): EffectiveRole {
  if (user.isDesignatedMasterAdmin || user.role === 'master_admin') {
    return 'master_admin';
  }
  if (user.role === 'administrator' || user.role === 'admin') {
    return 'administrator';
  }
  return 'user';
}

export function isValidUsername(username: string): boolean {
  return /^[a-zA-Z0-9_.-]{3,32}$/.test(username);
}

/**
 * Idempotently ensure both designated Master Admin accounts exist in PostgreSQL.
 * Never hardcodes plaintext passwords. If env password is set, hashes and stores it
 * automatically (overriding any unset/fallback hash). Otherwise leaves passwordHash null
 * until securely claimed via first-run Master Admin setup.
 */
export async function ensureMasterAdminAccounts(): Promise<void> {
  for (const def of DESIGNATED_MASTER_ADMINS) {
    const uid = `master:${def.username}`;
    const envPassword = process.env[def.envPasswordVar]?.trim() || '';

    const [existing] = await db
      .select()
      .from(users)
      .where(eq(sql`lower(${users.username})`, def.username.toLowerCase()))
      .limit(1);

    if (!existing) {
      await db
        .insert(users)
        .values({
          uid,
          username: def.username,
          email: def.email,
          displayName: def.displayName,
          role: 'master_admin',
          accountStatus: 'active',
          isDesignatedMasterAdmin: true,
          passwordHash: envPassword ? hashPassword(envPassword) : null,
          themePreference: 'dark',
        })
        .onConflictDoNothing();
      continue;
    }

    const updates: Partial<typeof users.$inferInsert> = {};
    if (existing.role !== 'master_admin') updates.role = 'master_admin';
    if (!existing.isDesignatedMasterAdmin) updates.isDesignatedMasterAdmin = true;
    if (existing.accountStatus !== 'active') updates.accountStatus = 'active';
    if (envPassword && !verifyPassword(envPassword, existing.passwordHash)) {
      updates.passwordHash = hashPassword(envPassword);
    }
    if (Object.keys(updates).length > 0) {
      updates.updatedAt = new Date();
      await db.update(users).set(updates).where(eq(users.id, existing.id));
    }
  }
}

export async function getPendingMasterAdminSetupUsernames(): Promise<string[]> {
  await ensureMasterAdminAccounts();
  const pending: string[] = [];
  for (const def of DESIGNATED_MASTER_ADMINS) {
    if (process.env[def.envPasswordVar]?.trim()) continue;
    const [row] = await db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(sql`lower(${users.username})`, def.username.toLowerCase()))
      .limit(1);
    if (row && !row.passwordHash) {
      pending.push(def.username);
    }
  }
  return pending;
}
