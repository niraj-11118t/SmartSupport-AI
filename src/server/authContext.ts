import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { WorkspaceRole } from '../types/support.ts';

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  return envSecret && envSecret.length >= 16
    ? envSecret
    : EPHEMERAL_FALLBACK_SECRET;
}

export interface SessionTokenPayload {
  role: WorkspaceRole;
  agentId?: string;
  agentName?: string;
  conversationIds: string[];
  iat: number;
  exp: number;
}

const TOKEN_TTL_MS = 12 * 3_600_000;

export function signSessionToken(input: {
  role: WorkspaceRole;
  agentId?: string;
  agentName?: string;
  conversationIds?: string[];
}): string {
  const now = Date.now();
  const payload: SessionTokenPayload = {
    role: input.role,
    agentId: input.agentId,
    agentName: input.agentName,
    conversationIds: Array.isArray(input.conversationIds)
      ? input.conversationIds.slice(0, 50)
      : [],
    iat: now,
    exp: now + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url',
  );
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as SessionTokenPayload;
    if (
      !parsed ||
      (parsed.role !== 'admin' &&
        parsed.role !== 'agent' &&
        parsed.role !== 'customer')
    ) {
      return null;
    }
    if (typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return {
      role: parsed.role,
      agentId: typeof parsed.agentId === 'string' ? parsed.agentId : undefined,
      agentName:
        typeof parsed.agentName === 'string' ? parsed.agentName : undefined,
      conversationIds: Array.isArray(parsed.conversationIds)
        ? parsed.conversationIds.filter((c) => typeof c === 'string')
        : [],
      iat: parsed.iat,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export interface RequestAuthContext {
  authenticated: boolean;
  role: WorkspaceRole;
  agentId?: string;
  agentName?: string;
  conversationIds: string[];
}

export function extractBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return undefined;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim();
}

export function resolveRequestAuth(req: Request): RequestAuthContext | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  const verified = verifySessionToken(token);
  if (!verified) return null;
  return {
    authenticated: true,
    role: verified.role,
    agentId: verified.agentId,
    agentName: verified.agentName,
    conversationIds: verified.conversationIds,
  };
}

export function requireRole(allowedRoles: WorkspaceRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const auth = resolveRequestAuth(req);
    if (!auth) {
      res.status(401).json({
        error: 'Authentication required for this workspace operation.',
        code: 'UNAUTHORIZED',
      });
      return;
    }
    if (!allowedRoles.includes(auth.role)) {
      res.status(403).json({
        error: `Access denied. This action requires ${allowedRoles.join(' or ')} permissions.`,
        code: 'FORBIDDEN',
      });
      return;
    }
    (req as Request & { authContext?: RequestAuthContext }).authContext = auth;
    next();
  };
}

export function getAuthContext(req: Request): RequestAuthContext | null {
  const cached = (req as Request & { authContext?: RequestAuthContext })
    .authContext;
  if (cached) return cached;
  return resolveRequestAuth(req);
}

export function canCustomerAccessConversation(
  auth: RequestAuthContext | null,
  conversationId: string,
): boolean {
  if (!auth) return false;
  if (auth.role === 'admin') return true;
  if (auth.role === 'customer') {
    return auth.conversationIds.includes(conversationId);
  }
  return false;
}
