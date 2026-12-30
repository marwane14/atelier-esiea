import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { APP_CONFIG, AVATAR_COLORS, type AuthConfig } from '@atelier/shared';
import { SERVER_CONFIG } from '../config';
import { db } from '../db';
import { clearSessionCookie, setSessionCookie, signSessionToken } from '../auth/jwt';
import { mapUserRow, requireAuth, verifySignupCode } from '../auth/middleware';
import { hashPassword, verifyPassword } from '../auth/password';

const router = Router();

const hexColorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Couleur hexadécimale invalide.');

const registerSchema = z.object({
  email: z.string().trim().email('Adresse email invalide.').max(200),
  password: z.string().min(8, 'Le mot de passe doit contenir au moins 8 caractères.').max(128),
  displayName: z.string().trim().min(2, 'Le prénom ou pseudo doit contenir au moins 2 caractères.').max(40),
  avatarColor: hexColorSchema.optional(),
  initials: z.string().trim().min(1).max(3).optional(),
  signupCode: z.string().optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email('Adresse email invalide.'),
  password: z.string().min(1, 'Mot de passe requis.'),
});

const updateProfileSchema = z.object({
  displayName: z.string().trim().min(2).max(40).optional(),
  avatarColor: hexColorSchema.optional(),
  initials: z.string().trim().min(1).max(3).optional(),
});

function computeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

router.get('/config', (_req, res) => {
  const config: AuthConfig = {
    appName: APP_CONFIG.name,
    tagline: APP_CONFIG.tagline,
    signupCodeRequired: SERVER_CONFIG.signupCode !== null,
  };
  res.json(config);
});

router.post('/register', (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const { email, password, displayName, avatarColor, initials, signupCode } = parsed.data;

  if (!verifySignupCode(signupCode)) {
    res.status(403).json({ error: "Code d'accès d'inscription invalide." });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email.toLowerCase());
  if (existing) {
    res.status(409).json({ error: 'Un compte existe déjà avec cette adresse email.' });
    return;
  }

  const userId = crypto.randomUUID();
  const now = new Date().toISOString();
  const passwordHash = hashPassword(password);
  const finalColor = avatarColor ?? AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)].hex;
  const finalInitials = (initials ? initials.toUpperCase() : computeInitials(displayName)).slice(0, 2);

  db.prepare(
    `INSERT INTO users (id, email, password_hash, display_name, avatar_color, initials, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(userId, email.toLowerCase(), passwordHash, displayName, finalColor, finalInitials, now);

  const token = signSessionToken(userId);
  setSessionCookie(req, res, token);

  res.status(201).json({
    user: {
      id: userId,
      email: email.toLowerCase(),
      displayName,
      avatarColor: finalColor,
      initials: finalInitials,
      createdAt: now,
    },
  });
});

router.post('/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Identifiants invalides.' });
    return;
  }

  const { email, password } = parsed.data;
  const row = db
    .prepare(
      `SELECT id, email, password_hash, display_name, avatar_color, initials, created_at
       FROM users WHERE email = ?`
    )
    .get(email.toLowerCase()) as
    | {
        id: string;
        email: string;
        password_hash: string;
        display_name: string;
        avatar_color: string;
        initials: string;
        created_at: string;
      }
    | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    res.status(401).json({ error: 'Email ou mot de passe incorrect.' });
    return;
  }

  const token = signSessionToken(row.id);
  setSessionCookie(req, res, token);
  res.json({ user: mapUserRow(row) });
});

router.post('/logout', (req, res) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.patch('/me', requireAuth, (req, res) => {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const current = req.user!;
  const nextDisplayName = parsed.data.displayName ?? current.displayName;
  const nextColor = parsed.data.avatarColor ?? current.avatarColor;
  const nextInitials = parsed.data.initials
    ? parsed.data.initials.toUpperCase().slice(0, 2)
    : current.initials;

  db.prepare(
    'UPDATE users SET display_name = ?, avatar_color = ?, initials = ? WHERE id = ?'
  ).run(nextDisplayName, nextColor, nextInitials, current.id);

  res.json({
    user: {
      ...current,
      displayName: nextDisplayName,
      avatarColor: nextColor,
      initials: nextInitials,
    },
  });
});

export default router;
