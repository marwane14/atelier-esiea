import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { ProjectRole, User } from '@atelier/shared';
import { SERVER_CONFIG } from '../config';
import { db } from '../db';
import { verifySessionToken } from './jwt';

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  avatar_color: string;
  initials: string;
  created_at: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: User;
      projectRole?: ProjectRole;
    }
  }
}

export function mapUserRow(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    avatarColor: row.avatar_color,
    initials: row.initials,
    createdAt: row.created_at,
  };
}

export function getUserById(userId: string): User | null {
  const row = db
    .prepare(
      'SELECT id, email, display_name, avatar_color, initials, created_at FROM users WHERE id = ?'
    )
    .get(userId) as UserRow | undefined;
  return row ? mapUserRow(row) : null;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = req.cookies?.[SERVER_CONFIG.cookieName];
  if (typeof token !== 'string' || token.length === 0) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expirée ou invalide.' });
    return;
  }

  const user = getUserById(payload.sub);
  if (!user) {
    res.status(401).json({ error: 'Compte utilisateur introuvable.' });
    return;
  }

  req.user = user;
  next();
}

export function getProjectMemberRole(projectId: string, userId: string): ProjectRole | null {
  const row = db
    .prepare('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?')
    .get(projectId, userId) as { role: ProjectRole } | undefined;
  return row ? row.role : null;
}

export function requireProjectMember(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }

  const projectId = req.params.projectId;
  if (!projectId) {
    res.status(400).json({ error: 'Identifiant de projet manquant.' });
    return;
  }

  const role = getProjectMemberRole(projectId, req.user.id);
  if (!role) {
    res.status(403).json({ error: "Vous n'avez pas accès à ce projet." });
    return;
  }

  req.projectRole = role;
  next();
}

export function verifySignupCode(candidate: string | undefined): boolean {
  const expected = SERVER_CONFIG.signupCode;
  if (!expected) return true;
  if (!candidate) return false;

  const hashExpected = crypto.createHash('sha256').update(expected).digest();
  const hashCandidate = crypto.createHash('sha256').update(candidate.trim()).digest();
  return crypto.timingSafeEqual(hashExpected, hashCandidate);
}
