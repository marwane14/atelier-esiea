import type http from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import type { PresenceMember, User, WorkspaceTab } from '@atelier/shared';
import { SERVER_CONFIG } from '../config';
import { parseCookieValue, verifySessionToken } from '../auth/jwt';
import { getProjectMemberRole, getUserById } from '../auth/middleware';

interface SocketPresence extends PresenceMember {
  socketId: string;
}

const VALID_TABS = new Set<WorkspaceTab>(['dashboard', 'calendar', 'notes', 'boards', 'journal']);

// Map<projectId, Map<socketId, SocketPresence>>
const projectPresence = new Map<string, Map<string, SocketPresence>>();

function getBroadcastList(projectId: string): PresenceMember[] {
  const roomMap = projectPresence.get(projectId);
  if (!roomMap) return [];

  // Dédupliquer par userId (si un utilisateur a plusieurs onglets ouverts)
  const byUser = new Map<string, PresenceMember>();
  for (const entry of roomMap.values()) {
    const { socketId: _s, ...member } = entry;
    byUser.set(entry.userId, member);
  }
  return Array.from(byUser.values());
}

export function attachRealtime(httpServer: http.Server): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    path: '/socket.io',
    cors: SERVER_CONFIG.appOrigin
      ? { origin: SERVER_CONFIG.appOrigin, credentials: true }
      : { origin: true, credentials: true },
  });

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

    socket.on('project:join', (payload: { projectId?: string; activeTab?: WorkspaceTab }) => {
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
        connectedAt: new Date().toISOString(),
      });
      projectPresence.set(projectId, roomMap);

      io.to(roomName).emit('presence:state', getBroadcastList(projectId));
    });

    socket.on('project:leave', () => {
      leaveCurrentProject();
    });

    socket.on(
      'presence:update',
      (payload: { activeTab?: WorkspaceTab; activeItemTitle?: string }) => {
        if (!activeProjectId) return;
        const roomMap = projectPresence.get(activeProjectId);
        const current = roomMap?.get(socket.id);
        if (!current) return;

        if (payload.activeTab && VALID_TABS.has(payload.activeTab)) {
          current.activeTab = payload.activeTab;
        }
        current.activeItemTitle =
          typeof payload.activeItemTitle === 'string'
            ? payload.activeItemTitle.slice(0, 80)
            : undefined;

        io.to(`project:${activeProjectId}`).emit(
          'presence:state',
          getBroadcastList(activeProjectId)
        );
      }
    );

    socket.on('disconnect', () => {
      leaveCurrentProject();
    });
  });

  return io;
}
