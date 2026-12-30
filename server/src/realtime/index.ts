import type http from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import type {
  PresenceMember,
  ProjectRealtimeEvent,
  ProjectRealtimePayload,
  User,
  WorkspaceTab,
} from '@atelier/shared';
import { SERVER_CONFIG } from '../config';
import { parseCookieValue, verifySessionToken } from '../auth/jwt';
import { getProjectMemberRole, getUserById } from '../auth/middleware';
import { registerNoteSocketHandlers } from './notesYjs';
import { registerBoardSocketHandlers } from './boardsSync';

interface SocketPresence extends PresenceMember {
  socketId: string;
  updatedAt: number;
}

const VALID_TABS = new Set<WorkspaceTab>(['dashboard', 'calendar', 'notes', 'boards', 'journal']);

// Map<projectId, Map<socketId, SocketPresence>>
const projectPresence = new Map<string, Map<string, SocketPresence>>();
let ioInstance: SocketIOServer | null = null;

function sanitizeTitle(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 80) : undefined;
}

function sanitizeId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 80) : undefined;
}

function getBroadcastList(projectId: string): PresenceMember[] {
  const roomMap = projectPresence.get(projectId);
  if (!roomMap) return [];

  // Dédupliquer par userId en conservant l'onglet le plus récemment actif
  const byUser = new Map<string, SocketPresence>();
  for (const entry of roomMap.values()) {
    const existing = byUser.get(entry.userId);
    if (!existing || entry.updatedAt >= existing.updatedAt) {
      byUser.set(entry.userId, entry);
    }
  }
  return Array.from(byUser.values()).map(({ socketId: _s, updatedAt: _u, ...member }) => member);
}

/**
 * Diffuse un événement temps réel à tous les membres connectés à la room du projet.
 */
export function emitProjectEvent(
  projectId: string,
  event: ProjectRealtimeEvent,
  payload?: { actorUserId?: string; reason?: string }
): void {
  if (!ioInstance) return;
  const message: ProjectRealtimePayload = {
    projectId,
    actorUserId: payload?.actorUserId,
    reason: payload?.reason,
    timestamp: new Date().toISOString(),
  };
  ioInstance.to(`project:${projectId}`).emit(event, message);
}

export function getIO(): SocketIOServer | null {
  return ioInstance;
}

export function attachRealtime(httpServer: http.Server): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    path: '/socket.io',
    maxHttpBufferSize: 5e6,
    cors: SERVER_CONFIG.appOrigin
      ? { origin: SERVER_CONFIG.appOrigin, credentials: true }
      : { origin: true, credentials: true },
  });
  ioInstance = io;

  // Authentification Socket.IO via le même cookie HttpOnly que l'API REST
  io.use((socket, next) => {
    const cookieToken = parseCookieValue(
      socket.handshake.headers.cookie,
      SERVER_CONFIG.cookieName
    );
    if (!cookieToken) {
      next(new Error('UNAUTHORIZED'));
      return;
    }

    const payload = verifySessionToken(cookieToken);
    if (!payload) {
      next(new Error('UNAUTHORIZED'));
      return;
    }

    const user = getUserById(payload.sub);
    if (!user) {
      next(new Error('UNAUTHORIZED'));
      return;
    }

    socket.data.user = user;
    next();
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as User;
    let activeProjectId: string | null = null;

    const leaveCurrentProject = () => {
      if (!activeProjectId) return;
      const roomName = `project:${activeProjectId}`;
      socket.leave(roomName);
      const roomMap = projectPresence.get(activeProjectId);
      if (roomMap) {
        roomMap.delete(socket.id);
        if (roomMap.size === 0) {
          projectPresence.delete(activeProjectId);
        }
      }
      io.to(roomName).emit('presence:state', getBroadcastList(activeProjectId));
      activeProjectId = null;
    };

    socket.on(
      'project:join',
      (payload: {
        projectId?: string;
        activeTab?: WorkspaceTab;
        activeItemTitle?: string;
        activeTaskId?: string;
      }) => {
        const projectId = payload?.projectId;
        if (typeof projectId !== 'string' || projectId.length === 0) return;

        const role = getProjectMemberRole(projectId, user.id);
        if (!role) {
          socket.emit('project:error', { error: "Accès refusé à ce projet." });
          return;
        }

        if (activeProjectId && activeProjectId !== projectId) {
          leaveCurrentProject();
        }

        activeProjectId = projectId;
        const roomName = `project:${projectId}`;
        socket.join(roomName);

        const roomMap = projectPresence.get(projectId) ?? new Map<string, SocketPresence>();
        const tab: WorkspaceTab =
          payload.activeTab && VALID_TABS.has(payload.activeTab) ? payload.activeTab : 'dashboard';

        roomMap.set(socket.id, {
          socketId: socket.id,
          userId: user.id,
          displayName: user.displayName,
          avatarColor: user.avatarColor,
          initials: user.initials,
          activeTab: tab,
          activeItemTitle: sanitizeTitle(payload.activeItemTitle),
          activeTaskId: sanitizeId(payload.activeTaskId),
          connectedAt: new Date().toISOString(),
          updatedAt: Date.now(),
        });
        projectPresence.set(projectId, roomMap);

        io.to(roomName).emit('presence:state', getBroadcastList(projectId));
      }
    );

    socket.on('project:leave', () => {
      leaveCurrentProject();
    });

    socket.on(
      'presence:update',
      (payload: {
        activeTab?: WorkspaceTab;
        activeItemTitle?: string;
        activeTaskId?: string;
      }) => {
        if (!activeProjectId) return;
        const roomMap = projectPresence.get(activeProjectId);
        const current = roomMap?.get(socket.id);
        if (!current) return;

        if (payload.activeTab && VALID_TABS.has(payload.activeTab)) {
          current.activeTab = payload.activeTab;
        }
        current.activeItemTitle = sanitizeTitle(payload.activeItemTitle);
        current.activeTaskId = sanitizeId(payload.activeTaskId);
        current.updatedAt = Date.now();

        io.to(`project:${activeProjectId}`).emit(
          'presence:state',
          getBroadcastList(activeProjectId)
        );
      }
    );

    socket.on('disconnect', () => {
      leaveCurrentProject();
    });

    registerNoteSocketHandlers(io, socket, user);
    registerBoardSocketHandlers(io, socket, user);
  });

  return io;
}
