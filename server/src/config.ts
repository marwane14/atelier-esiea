import path from 'node:path';

const rawPort = Number(process.env.PORT ?? 3000);
const isProd = process.env.NODE_ENV === 'production';

const DEV_FALLBACK_SECRET = 'atelier-local-dev-secret-do-not-use-in-production';
const jwtSecret = process.env.JWT_SECRET?.trim() || DEV_FALLBACK_SECRET;

if (isProd && jwtSecret === DEV_FALLBACK_SECRET) {
  console.warn(
    '[Atelier] ATTENTION : JWT_SECRET utilise la valeur par défaut. Définissez un secret aléatoire fort dans .env en production.'
  );
}

const rawSignupCode = process.env.SIGNUP_CODE?.trim() ?? '';

export const SERVER_CONFIG = {
  port: Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 3000,
  isProd,
  dataDir: path.resolve(process.env.DATA_DIR?.trim() || path.join(process.cwd(), 'data')),
  jwtSecret,
  signupCode: rawSignupCode.length > 0 ? rawSignupCode : null,
  appOrigin: process.env.APP_ORIGIN?.trim() || '',
  cookieName: 'atelier_session',
  cookieMaxAgeMs: 1000 * 60 * 60 * 24 * 30, // 30 jours
} as const;
