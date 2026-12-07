import crypto from 'crypto';
import { asc, eq } from 'drizzle-orm';
import { db, isCloudSqlConfigured } from '../db/index.ts';
import { users, workspaceAuth } from '../db/schema.ts';
import { getOrCreateUser } from '../db/users.ts';
import { AppError } from './errors.ts';
import {
  isSupabaseConfigured,
  isSupabaseTableMissingError,
  SupabaseHttpError,
  supabaseFetch,
} from './supabaseInventory.ts';

const FALLBACK_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export interface SessionUser {
  uid: string;
  email: string;
  displayName: string | null;
}

export interface AuthStatusResult {
  configured: boolean;
  mode: 'passcode' | 'claimed' | 'setup';
  emailHint: string | null;
}

interface StoredWorkspaceAuth {
  email: string;
  displayName: string | null;
  passwordHash: string;
  ownerUid: string;
}

interface SupabaseWorkspaceAuthRow {
  id: number;
  email: string;
  display_name: string | null;
  password_hash: string;
  owner_uid: string;
}

interface SupabaseAppUserRow {
  uid: string;
  email: string;
  display_name: string | null;
}

let memoryClaimedAuth: StoredWorkspaceAuth | null = null;
let cachedDbSessionSecret: string | null = null;

async function getSessionSecret(): Promise<string> {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret) return envSecret;
  if (cachedDbSessionSecret) return cachedDbSessionSecret;

  if (isCloudSqlConfigured()) {
    try {
      const existing = await db
        .select({ passwordHash: workspaceAuth.passwordHash })
        .from(workspaceAuth)
        .where(eq(workspaceAuth.id, 2))
        .limit(1);

      if (existing[0]?.passwordHash) {
        cachedDbSessionSecret = existing[0].passwordHash;
        return cachedDbSessionSecret;
      }

      const generated = crypto.randomBytes(32).toString('hex');
      await db
        .insert(workspaceAuth)
        .values({
          id: 2,
          email: 'session@internal',
          displayName: 'Session Key',
          passwordHash: generated,
          ownerUid: 'session-secret',
        })
        .onConflictDoNothing();

      const reloaded = await db
        .select({ passwordHash: workspaceAuth.passwordHash })
        .from(workspaceAuth)
        .where(eq(workspaceAuth.id, 2))
        .limit(1);

      cachedDbSessionSecret = reloaded[0]?.passwordHash || FALLBACK_SESSION_SECRET;
      return cachedDbSessionSecret;
    } catch {
      return FALLBACK_SESSION_SECRET;
    }
  }

  if (isSupabaseConfigured()) {
    try {
      const existing = await supabaseFetch<SupabaseWorkspaceAuthRow[]>(
        'workspace_auth?id=eq.2&limit=1'
      );
      if (existing[0]?.password_hash) {
        cachedDbSessionSecret = existing[0].password_hash;
        return cachedDbSessionSecret;
      }

      const generated = crypto.randomBytes(32).toString('hex');
      await supabaseFetch<SupabaseWorkspaceAuthRow[]>(
        'workspace_auth?on_conflict=id',
        {
          method: 'POST',
          headers: { Prefer: 'resolution=ignore-duplicates' },
          body: JSON.stringify({
            id: 2,
            email: 'session@internal',
            display_name: 'Session Key',
            password_hash: generated,
            owner_uid: 'session-secret',
          }),
        }
      );

      const reloaded = await supabaseFetch<SupabaseWorkspaceAuthRow[]>(
        'workspace_auth?id=eq.2&limit=1'
      );
      cachedDbSessionSecret =
        reloaded[0]?.password_hash || FALLBACK_SESSION_SECRET;
      return cachedDbSessionSecret;
    } catch {
      return FALLBACK_SESSION_SECRET;
    }
  }

  return FALLBACK_SESSION_SECRET;
}

function getEnvPasscode(): string | null {
  const val = process.env.ADMIN_PASSCODE?.trim();
  return val && val.length > 0 ? val : null;
}

export function isEmailAllowed(email: string | undefined): boolean {
  const raw = process.env.ALLOWED_USER_EMAILS?.trim();
  if (!raw) return true;
  const allowlist = raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  if (allowlist.length === 0) return true;
  return Boolean(email && allowlist.includes(email.trim().toLowerCase()));
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, storedHex] = parts;
  if (!salt || !storedHex) return false;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(storedHex, 'hex');
  if (derivedBuf.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, storedBuf);
}

function verifyEnvPasscode(candidate: string, expected: string): boolean {
  const candidateDigest = crypto.createHash('sha256').update(candidate).digest();
  const expectedDigest = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(candidateDigest, expectedDigest);
}

export async function createSessionToken(user: SessionUser): Promise<string> {
  const secret = await getSessionSecret();
  const payload = {
    uid: user.uid,
    email: user.email,
    name: user.displayName,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const signature = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export async function verifySessionToken(
  token: string
): Promise<SessionUser | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  const secret = await getSessionSecret();
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const decoded = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as {
      uid?: string;
      email?: string;
      name?: string | null;
      exp?: number;
    };
    if (
      !decoded.uid ||
      typeof decoded.exp !== 'number' ||
      decoded.exp <= Date.now()
    ) {
      return null;
    }
    return {
      uid: decoded.uid,
      email: decoded.email || '',
      displayName: decoded.name ?? null,
    };
  } catch {
    return null;
  }
}

async function resolveDefaultWorkspaceOwner(): Promise<{
  uid: string;
  email: string;
  displayName: string | null;
}> {
  if (isCloudSqlConfigured()) {
    const existing = await db
      .select({
        uid: users.uid,
        email: users.email,
        displayName: users.displayName,
      })
      .from(users)
      .orderBy(asc(users.createdAt))
      .limit(1);

    if (existing[0]) {
      return existing[0];
    }
    return {
      uid: 'workspace-admin',
      email: 'admin@samaki.local',
      displayName: 'Workspace Admin',
    };
  }

  if (isSupabaseConfigured()) {
    try {
      const rows = await supabaseFetch<SupabaseAppUserRow[]>(
        'app_users?select=uid,email,display_name&order=created_at.asc&limit=1'
      );
      if (rows[0]) {
        return {
          uid: rows[0].uid,
          email: rows[0].email,
          displayName: rows[0].display_name ?? null,
        };
      }
    } catch (error) {
      if (!isSupabaseTableMissingError(error)) {
        throw error;
      }
    }
  }

  return {
    uid: 'workspace-admin',
    email: 'admin@samaki.local',
    displayName: 'Workspace Admin',
  };
}

async function getStoredWorkspaceAuth(): Promise<StoredWorkspaceAuth | null> {
  if (isCloudSqlConfigured()) {
    const [row] = await db
      .select()
      .from(workspaceAuth)
      .where(eq(workspaceAuth.id, 1))
      .limit(1);
    if (!row) return null;
    return {
      email: row.email,
      displayName: row.displayName ?? null,
      passwordHash: row.passwordHash,
      ownerUid: row.ownerUid,
    };
  }

  if (isSupabaseConfigured()) {
    try {
      const rows = await supabaseFetch<SupabaseWorkspaceAuthRow[]>(
        'workspace_auth?id=eq.1&limit=1'
      );
      if (rows[0]) {
        return {
          email: rows[0].email,
          displayName: rows[0].display_name ?? null,
          passwordHash: rows[0].password_hash,
          ownerUid: rows[0].owner_uid,
        };
      }
      return memoryClaimedAuth;
    } catch (error) {
      if (isSupabaseTableMissingError(error)) {
        return memoryClaimedAuth;
      }
      throw error;
    }
  }

  return memoryClaimedAuth;
}

export async function getAuthStatus(): Promise<AuthStatusResult> {
  const envPasscode = getEnvPasscode();
  const owner = await resolveDefaultWorkspaceOwner();

  if (envPasscode) {
    return {
      configured: true,
      mode: 'passcode',
      emailHint: owner.email !== 'admin@samaki.local' ? owner.email : null,
    };
  }

  const stored = await getStoredWorkspaceAuth();
  if (stored) {
    return {
      configured: true,
      mode: 'claimed',
      emailHint: stored.email,
    };
  }

  return {
    configured: false,
    mode: 'setup',
    emailHint: owner.email !== 'admin@samaki.local' ? owner.email : null,
  };
}

export async function claimFirstRunAdmin(input: {
  email?: string;
  displayName?: string;
  password: string;
}): Promise<{ token: string; user: SessionUser }> {
  if (getEnvPasscode()) {
    throw new AppError(
      403,
      'A workspace passcode is already configured on the server. Please sign in instead.'
    );
  }

  const password = input.password?.trim() ?? '';
  if (password.length < 8 || password.length > 128) {
    throw new AppError(
      400,
      'Workspace password must be between 8 and 128 characters.'
    );
  }

  const owner = await resolveDefaultWorkspaceOwner();
  const email = (input.email?.trim() || owner.email).toLowerCase();
  if (!email || !email.includes('@') || email.length > 160) {
    throw new AppError(400, 'Please enter a valid workspace email address.');
  }
  if (!isEmailAllowed(email)) {
    throw new AppError(
      403,
      'Access denied: This email is not authorized for this workspace.'
    );
  }

  const displayName =
    input.displayName?.trim().slice(0, 100) ||
    owner.displayName ||
    email.split('@')[0];
  const passwordHash = hashPassword(password);

  if (isCloudSqlConfigured()) {
    const inserted = await db
      .insert(workspaceAuth)
      .values({
        id: 1,
        email,
        displayName,
        passwordHash,
        ownerUid: owner.uid,
      })
      .onConflictDoNothing()
      .returning();

    if (inserted.length === 0) {
      throw new AppError(
        409,
        'This workspace has already been claimed. Please sign in with your password.'
      );
    }
  } else if (isSupabaseConfigured()) {
    try {
      await supabaseFetch<SupabaseWorkspaceAuthRow[]>('workspace_auth', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          id: 1,
          email,
          display_name: displayName,
          password_hash: passwordHash,
          owner_uid: owner.uid,
        }),
      });
    } catch (error) {
      if (
        error instanceof SupabaseHttpError &&
        (error.status === 409 || error.body.includes('23505'))
      ) {
        throw new AppError(
          409,
          'This workspace has already been claimed. Please sign in with your password.'
        );
      }
      if (isSupabaseTableMissingError(error)) {
        if (memoryClaimedAuth) {
          throw new AppError(
            409,
            'This workspace has already been claimed. Please sign in with your password.'
          );
        }
        memoryClaimedAuth = {
          email,
          displayName,
          passwordHash,
          ownerUid: owner.uid,
        };
      } else {
        throw error;
      }
    }
  } else {
    if (memoryClaimedAuth) {
      throw new AppError(
        409,
        'This workspace has already been claimed. Please sign in with your password.'
      );
    }
    memoryClaimedAuth = {
      email,
      displayName,
      passwordHash,
      ownerUid: owner.uid,
    };
  }

  await getOrCreateUser(owner.uid, email, displayName, null);

  const user: SessionUser = {
    uid: owner.uid,
    email,
    displayName,
  };
  return {
    token: await createSessionToken(user),
    user,
  };
}

export async function loginWithPasscode(input: {
  passcode: string;
  email?: string;
}): Promise<{ token: string; user: SessionUser }> {
  const passcode = input.passcode ?? '';
  if (!passcode.trim()) {
    throw new AppError(400, 'Please enter your workspace password or passcode.');
  }

  const envPasscode = getEnvPasscode();
  if (envPasscode) {
    if (!verifyEnvPasscode(passcode.trim(), envPasscode)) {
      throw new AppError(401, 'Invalid workspace passcode.');
    }

    const owner = await resolveDefaultWorkspaceOwner();
    const email = (input.email?.trim() || owner.email).toLowerCase();
    if (!isEmailAllowed(email)) {
      throw new AppError(
        403,
        'Access denied: Your email is not authorized for this workspace.'
      );
    }
    const displayName = owner.displayName || email.split('@')[0];
    await getOrCreateUser(owner.uid, email, displayName, null);

    const user: SessionUser = {
      uid: owner.uid,
      email,
      displayName,
    };
    return {
      token: await createSessionToken(user),
      user,
    };
  }

  const stored = await getStoredWorkspaceAuth();
  if (!stored) {
    throw new AppError(
      400,
      'Workspace password has not been set up yet. Please create an admin password first.'
    );
  }

  if (!verifyPassword(passcode.trim(), stored.passwordHash)) {
    throw new AppError(401, 'Invalid workspace password.');
  }

  if (!isEmailAllowed(stored.email)) {
    throw new AppError(
      403,
      'Access denied: Your email is not authorized for this workspace.'
    );
  }

  await getOrCreateUser(stored.ownerUid, stored.email, stored.displayName, null);

  const user: SessionUser = {
    uid: stored.ownerUid,
    email: stored.email,
    displayName: stored.displayName,
  };
  return {
    token: await createSessionToken(user),
    user,
  };
}
