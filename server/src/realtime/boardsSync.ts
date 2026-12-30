import type { Server as SocketIOServer, Socket } from 'socket.io';
import type { BoardCollaborator, User } from '@atelier/shared';
import { db } from '../db';
import { getProjectMemberRole } from '../auth/middleware';

const SAVE_DEBOUNCE_MS = 800;

export interface ExcalidrawElementLike {
  id: string;
  version?: number;
  versionNonce?: number;
  updated?: number;
  isDeleted?: boolean;
  [key: string]: unknown;
}

export interface PersistedAppState {
  viewBackgroundColor?: string;
  gridSize?: number | null;
  gridModeEnabled?: boolean;
}

interface ActiveBoardState {
  boardId: string;
  projectId: string;
  elementsMap: Map<string, ExcalidrawElementLike>;
  orderedIds: string[];
  appState: PersistedAppState;
  sockets: Map<string, BoardCollaborator>;
  dirty: boolean;
  lastUpdatedBy: string | null;
  saveTimer: NodeJS.Timeout | null;
}

const activeBoards = new Map<string, ActiveBoardState>();

function isValidElement(value: unknown): value is ExcalidrawElementLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof (value as { id: unknown }).id === 'string' &&
    (value as { id: string }).id.length > 0
  );
}

export function shouldReplaceElement(
  existing: ExcalidrawElementLike | undefined,
  incoming: ExcalidrawElementLike
): boolean {
  if (!existing) return true;

  const existingVersion = typeof existing.version === 'number' ? existing.version : 0;
  const incomingVersion = typeof incoming.version === 'number' ? incoming.version : 0;

  if (incomingVersion !== existingVersion) {
    return incomingVersion > existingVersion;
  }

  const existingNonce = typeof existing.versionNonce === 'number' ? existing.versionNonce : 0;
  const incomingNonce = typeof incoming.versionNonce === 'number' ? incoming.versionNonce : 0;

  if (incomingNonce !== existingNonce) {
    return incomingNonce > existingNonce;
  }

  const existingUpdated = typeof existing.updated === 'number' ? existing.updated : 0;
  const incomingUpdated = typeof incoming.updated === 'number' ? incoming.updated : 0;

  return incomingUpdated > existingUpdated;
}

/**
 * Conserve uniquement les propriétés d'appState sérialisables et sans risque
 * (exclut notamment `collaborators` qui doit rester une Map côté client).
 */
export function sanitizePersistedAppState(raw: unknown): PersistedAppState {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {};
  }

  const record = raw as Record<string, unknown>;
  const safe: PersistedAppState = {};

  if (typeof record.viewBackgroundColor === 'string') {
    safe.viewBackgroundColor = record.viewBackgroundColor;
  }
  if (typeof record.gridSize === 'number' || record.gridSize === null) {
    safe.gridSize = record.gridSize;
  }
  if (typeof record.gridModeEnabled === 'boolean') {
    safe.gridModeEnabled = record.gridModeEnabled;
  }

  return safe;
}

export function parseElementsJson(jsonText: string | null | undefined): ExcalidrawElementLike[] {
  if (!jsonText) return [];
  try {
    const parsed = JSON.parse(jsonText);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidElement);
  } catch {
    return [];
  }
}

export function parseAppStateJson(jsonText: string | null | undefined): PersistedAppState {
  if (!jsonText) return {};
  try {
    return sanitizePersistedAppState(JSON.parse(jsonText));
  } catch {
    return {};
  }
}

function getOrderedElements(entry: ActiveBoardState, pruneDeleted = false): ExcalidrawElementLike[] {
  const result: ExcalidrawElementLike[] = [];
  for (const id of entry.orderedIds) {
    const el = entry.elementsMap.get(id);
    if (!el) continue;
    if (pruneDeleted && el.isDeleted === true) continue;
    result.push(el);
  }
  return result;
}

function persistBoardState(entry: ActiveBoardState, pruneDeleted = false): void {
  const elements = getOrderedElements(entry, pruneDeleted);
  const elementsJson = JSON.stringify(elements);
  const appStateJson = JSON.stringify(entry.appState);
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE whiteboards
     SET elements_json = ?, app_state_json = ?, updated_by = COALESCE(?, updated_by), updated_at = ?
     WHERE id = ? AND project_id = ?`
  ).run(elementsJson, appStateJson, entry.lastUpdatedBy, now, entry.boardId, entry.projectId);

  entry.dirty = false;
}

export function flushBoardState(boardId: string, pruneDeleted = false): void {
  const entry = activeBoards.get(boardId);
  if (!entry) return;
  if (entry.saveTimer) {
    clearTimeout(entry.saveTimer);
    entry.saveTimer = null;
  }
  if (entry.dirty || pruneDeleted) {
    persistBoardState(entry, pruneDeleted);
  }
}

export function flushProjectBoards(projectId: string): void {
  for (const entry of activeBoards.values()) {
    if (entry.projectId === projectId) {
      flushBoardState(entry.boardId, false);
    }
  }
}

export function flushAllBoards(): void {
  for (const boardId of Array.from(activeBoards.keys())) {
    flushBoardState(boardId, true);
  }
}

function scheduleBoardSave(entry: ActiveBoardState, delayMs = SAVE_DEBOUNCE_MS): void {
  if (entry.saveTimer) {
    clearTimeout(entry.saveTimer);
  }
  entry.saveTimer = setTimeout(() => {
    entry.saveTimer = null;
    if (entry.dirty) {
      try {
        persistBoardState(entry, false);
      } catch (err) {
        console.error(
          `[Atelier] Échec de persistance pour le tableau ${entry.boardId}:`,
          err
        );
      }
    }
  }, delayMs);
}

function loadOrCreateBoardState(boardId: string, projectId: string): ActiveBoardState | null {
  const existing = activeBoards.get(boardId);
  if (existing) {
    return existing.projectId === projectId ? existing : null;
  }

  const row = db
    .prepare(
      `SELECT id, project_id, elements_json, app_state_json
       FROM whiteboards
       WHERE id = ? AND project_id = ?`
    )
    .get(boardId, projectId) as
    | {
        id: string;
        project_id: string;
        elements_json: string;
        app_state_json: string;
      }
    | undefined;

  if (!row) return null;

  const elements = parseElementsJson(row.elements_json);
  const elementsMap = new Map<string, ExcalidrawElementLike>();
  const orderedIds: string[] = [];

  for (const el of elements) {
    if (!elementsMap.has(el.id)) {
      orderedIds.push(el.id);
    }
    elementsMap.set(el.id, el);
  }

  const entry: ActiveBoardState = {
    boardId: row.id,
    projectId: row.project_id,
    elementsMap,
    orderedIds,
    appState: parseAppStateJson(row.app_state_json),
    sockets: new Map(),
    dirty: false,
    lastUpdatedBy: null,
    saveTimer: null,
  };

  activeBoards.set(boardId, entry);
  return entry;
}

export function applyBoardRestUpdate(
  io: SocketIOServer | null,
  boardId: string,
  projectId: string,
  elementsJson: string | undefined,
  appStateJson: string | undefined,
  userId: string
): void {
  const active = activeBoards.get(boardId);
  const now = new Date().toISOString();

  if (!active || active.projectId !== projectId) {
    if (elementsJson !== undefined) {
      db.prepare(
        `UPDATE whiteboards SET elements_json = ?, updated_by = ?, updated_at = ? WHERE id = ? AND project_id = ?`
      ).run(elementsJson, userId, now, boardId, projectId);
    }
    if (appStateJson !== undefined) {
      const safeAppState = JSON.stringify(parseAppStateJson(appStateJson));
      db.prepare(
        `UPDATE whiteboards SET app_state_json = ?, updated_by = ?, updated_at = ? WHERE id = ? AND project_id = ?`
      ).run(safeAppState, userId, now, boardId, projectId);
    }
    return;
  }

  let changedElements: ExcalidrawElementLike[] = [];
  let nextAppState: PersistedAppState | undefined;

  if (elementsJson !== undefined) {
    const incomingList = parseElementsJson(elementsJson);
    const nextMap = new Map<string, ExcalidrawElementLike>();
    const nextOrder: string[] = [];
    for (const el of incomingList) {
      if (!nextMap.has(el.id)) nextOrder.push(el.id);
      nextMap.set(el.id, el);
    }
    active.elementsMap = nextMap;
    active.orderedIds = nextOrder;
    changedElements = incomingList;
  }

  if (appStateJson !== undefined) {
    nextAppState = parseAppStateJson(appStateJson);
    active.appState = { ...active.appState, ...nextAppState };
  }

  active.lastUpdatedBy = userId;
  active.dirty = true;
  flushBoardState(boardId, false);

  if (io && (changedElements.length > 0 || nextAppState)) {
    io.to(`board:${boardId}`).emit('board:sync', {
      boardId,
      elements: getOrderedElements(active, false),
      appState: active.appState,
      collaborators: Array.from(active.sockets.values()),
    });
  }
}

export function evictDeletedBoardState(io: SocketIOServer | null, boardId: string): void {
  const entry = activeBoards.get(boardId);
  if (entry) {
    if (entry.saveTimer) {
      clearTimeout(entry.saveTimer);
      entry.saveTimer = null;
    }
    entry.dirty = false;
    activeBoards.delete(boardId);
  }

  if (io) {
    io.to(`board:${boardId}`).emit('board:deleted', { boardId });
    io.in(`board:${boardId}`).socketsLeave(`board:${boardId}`);
  }
}

function sanitizePointer(
  raw: unknown
): { x: number; y: number; tool?: 'pointer' | 'laser' } | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const p = raw as Record<string, unknown>;
  if (typeof p.x !== 'number' || typeof p.y !== 'number') return undefined;
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return undefined;
  return {
    x: p.x,
    y: p.y,
    tool: p.tool === 'laser' ? 'laser' : p.tool === 'pointer' ? 'pointer' : undefined,
  };
}

function sanitizeSelectedIds(raw: unknown): Record<string, true> | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const out: Record<string, true> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (val === true && key.length > 0 && key.length <= 128) {
      out[key] = true;
    }
  }
  return out;
}

export function registerBoardSocketHandlers(
  io: SocketIOServer,
  socket: Socket,
  user: User
): void {
  let activeBoardId: string | null = null;

  const leaveCurrentBoard = () => {
    if (!activeBoardId) return;
    const boardId = activeBoardId;
    activeBoardId = null;

    const roomName = `board:${boardId}`;
    socket.leave(roomName);

    const entry = activeBoards.get(boardId);
    if (!entry) return;

    entry.sockets.delete(socket.id);
    if (entry.sockets.size > 0) {
      io.to(roomName).emit('board:collaborators', {
        boardId,
        collaborators: Array.from(entry.sockets.values()),
      });
    } else {
      flushBoardState(boardId, true);
      activeBoards.delete(boardId);
    }
  };

  socket.on('board:join', (payload: { projectId?: string; boardId?: string }) => {
    const projectId = payload?.projectId;
    const boardId = payload?.boardId;
    if (typeof projectId !== 'string' || typeof boardId !== 'string' || !projectId || !boardId) {
      return;
    }

    const role = getProjectMemberRole(projectId, user.id);
    if (!role) {
      socket.emit('board:error', { boardId, error: 'Accès refusé à ce tableau blanc.' });
      return;
    }

    if (activeBoardId && activeBoardId !== boardId) {
      leaveCurrentBoard();
    }

    const entry = loadOrCreateBoardState(boardId, projectId);
    if (!entry) {
      socket.emit('board:error', { boardId, error: 'Tableau blanc introuvable.' });
      return;
    }

    activeBoardId = boardId;
    const roomName = `board:${boardId}`;
    socket.join(roomName);

    const collaborator: BoardCollaborator = {
      socketId: socket.id,
      userId: user.id,
      displayName: user.displayName,
      avatarColor: user.avatarColor,
      initials: user.initials,
    };
    entry.sockets.set(socket.id, collaborator);

    const collaborators = Array.from(entry.sockets.values());
    socket.emit('board:sync', {
      boardId,
      elements: getOrderedElements(entry, false),
      appState: entry.appState,
      collaborators,
    });

    io.to(roomName).emit('board:collaborators', { boardId, collaborators });
  });

  socket.on(
    'board:elements',
    (payload: { boardId?: string; elements?: unknown; appState?: unknown }) => {
      const boardId = payload?.boardId;
      if (typeof boardId !== 'string' || activeBoardId !== boardId) return;

      const entry = activeBoards.get(boardId);
      if (!entry || !entry.sockets.has(socket.id)) return;

      const changed: ExcalidrawElementLike[] = [];
      if (Array.isArray(payload.elements)) {
        for (const item of payload.elements) {
          if (!isValidElement(item)) continue;
          const existing = entry.elementsMap.get(item.id);
          if (shouldReplaceElement(existing, item)) {
            if (!existing) {
              entry.orderedIds.push(item.id);
            }
            entry.elementsMap.set(item.id, item);
            changed.push(item);
          }
        }
      }

      let safeAppState: PersistedAppState | undefined;
      let appStateChanged = false;
      if (payload.appState && typeof payload.appState === 'object') {
        const sanitized = sanitizePersistedAppState(payload.appState);
        if (Object.keys(sanitized).length > 0) {
          const prevJson = JSON.stringify(entry.appState);
          const merged = { ...entry.appState, ...sanitized };
          const nextJson = JSON.stringify(merged);
          if (nextJson !== prevJson) {
            entry.appState = merged;
            safeAppState = sanitized;
            appStateChanged = true;
          }
        }
      }

      if (changed.length > 0 || appStateChanged) {
        entry.dirty = true;
        entry.lastUpdatedBy = user.id;
        scheduleBoardSave(entry);

        socket.to(`board:${boardId}`).emit('board:elements', {
          boardId,
          elements: changed,
          appState: safeAppState,
          senderSocketId: socket.id,
        });
      }
    }
  );

  socket.on(
    'board:pointer',
    (payload: {
      boardId?: string;
      pointer?: unknown;
      button?: unknown;
      selectedElementIds?: unknown;
    }) => {
      const boardId = payload?.boardId;
      if (typeof boardId !== 'string' || activeBoardId !== boardId) return;

      const entry = activeBoards.get(boardId);
      const collaborator = entry?.sockets.get(socket.id);
      if (!entry || !collaborator) return;

      const pointer = sanitizePointer(payload.pointer);
      if (pointer) {
        collaborator.pointer = pointer;
      }
      if (payload.button === 'up' || payload.button === 'down') {
        collaborator.button = payload.button;
      }
      const selectedElementIds = sanitizeSelectedIds(payload.selectedElementIds);
      if (selectedElementIds !== undefined) {
        collaborator.selectedElementIds = selectedElementIds;
      }

      socket.to(`board:${boardId}`).emit('board:pointer', {
        boardId,
        collaborator: { ...collaborator },
      });
    }
  );

  socket.on('board:leave', () => {
    leaveCurrentBoard();
  });

  socket.on('disconnect', () => {
    leaveCurrentBoard();
  });
}
