import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { SERVER_CONFIG } from '../config';

export interface SessionPayload {
  sub: string;
}

export function signSessionToken(userId: string): string {
  const payload: SessionPayload = { sub: userId };
  return jwt.sign(payload, SERVER_CONFIG.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '30d',
  });
}

export function verifySessionToken(token: string): SessionPayload | null {
  try {
    const decoded = jwt.verify(token, SERVER_CONFIG.jwtSecret, {
      algorithms: ['HS256'],
    });
    if (typeof decoded === 'object' && decoded !== null && typeof decoded.sub === 'string') {
      return { sub: decoded.sub };
    }
    return null;
  } catch {
    return null;
  }
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  res.cookie(SERVER_CONFIG.cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure,
    maxAge: SERVER_CONFIG.cookieMaxAgeMs,
    path: '/',
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  res.clearCookie(SERVER_CONFIG.cookieName, {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure,
    path: '/',
  });
}

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return null;
}
