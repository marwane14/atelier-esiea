import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { APP_CONFIG } from '@atelier/shared';
import { SERVER_CONFIG } from './config';
import { db } from './db';
import authRoutes from './routes/auth';
import projectRoutes from './routes/projects';
import { attachRealtime } from './realtime';
import { flushAllNotes } from './realtime/notesYjs';
import { flushAllBoards } from './realtime/boardsSync';

const app = express();

// Nécessaire derrière Cloudflare Tunnel (reverse proxy) pour les cookies Secure et req.secure
app.set('trust proxy', 1);

// CSP désactivé volontairement pour compatibilité fluide avec Excalidraw et ses polices/canvas
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '10mb' }));
app.use(cookieParser());

// Expose l'horloge UTC serveur pour éviter tout chronomètre bloqué en cas de décalage horaire/NTP VM
app.use('/api', (_req, res, next) => {
  res.setHeader('X-Server-Now-Ms', String(Date.now()));
  next();
});

app.get('/api/health', (_req, res) => {
  try {
    db.prepare('SELECT 1 AS ok').get();
    res.json({
      status: 'ok',
      app: APP_CONFIG.name,
      version: APP_CONFIG.version,
      db: 'ok',
    });
  } catch (err) {
    res.status(500).json({ status: 'error', db: 'error', message: (err as Error).message });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);

// 404 propre pour les routes API inconnues
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Route API introuvable.' });
});

// Service du frontend React compilé (client/dist)
const clientDistCandidates = [
  path.resolve(__dirname, '..', '..', 'client', 'dist'),
  path.resolve(process.cwd(), 'client', 'dist'),
];
const clientDistDir = clientDistCandidates.find((p) => fs.existsSync(path.join(p, 'index.html')));

if (clientDistDir) {
  app.use(express.static(clientDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io')) {
      next();
      return;
    }
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

// Gestionnaire d'erreurs global
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[Atelier] Erreur serveur :', err);
  res.status(500).json({ error: 'Erreur interne du serveur.' });
});

const httpServer = http.createServer(app);
attachRealtime(httpServer);

httpServer.listen(SERVER_CONFIG.port, '0.0.0.0', () => {
  console.log(
    `[${APP_CONFIG.name}] Serveur démarré sur http://0.0.0.0:${SERVER_CONFIG.port} (${
      SERVER_CONFIG.isProd ? 'production' : 'development'
    })`
  );
  if (SERVER_CONFIG.signupCode) {
    console.log(`[${APP_CONFIG.name}] Protection SIGNUP_CODE active à l'inscription.`);
  }
});

let shuttingDown = false;
function gracefulShutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[${APP_CONFIG.name}] Signal ${signal} reçu, sauvegarde des sessions actives…`);
  try {
    flushAllNotes();
    flushAllBoards();
  } catch (err) {
    console.error(`[${APP_CONFIG.name}] Erreur lors du flush final :`, err);
  }
  httpServer.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
