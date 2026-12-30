import type { Server as SocketIOServer, Socket } from 'socket.io';
import * as Y from 'yjs';
import type { NoteCollaborator, User } from '@atelier/shared';
import { db } from '../db';
import { getProjectMemberRole } from '../auth/middleware';

const MAX_YJS_UPDATE_BYTES = 2 * 1024 * 1024; // 2 Mo
const SAVE_DEBOUNCE_MS = 600;

interface ActiveNoteDoc {
  noteId: string;
  projectId: string;
  doc: Y.Doc;
  sockets: Map<string, NoteCollaborator>;
  dirty: boolean;
  lastUpdatedBy: string | null;
  saveTimer: NodeJS.Timeout | null;
}

const activeNotes = new Map<string, ActiveNoteDoc>();

function toUint8Array(input: unknown): Uint8Array | null {
  if (input instanceof Uint8Array) {
    return input;
  }
  if (Buffer.isBuffer(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  if (input instanceof ArrayBuffer) {
    return new Uint8Array(input);
  }
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  if (Array.isArray(input) && input.every((v) => typeof v === 'number' && v >= 0 && v <= 255)) {
    return Uint8Array.from(input);
  }
  return null;
}

function getUniqueCollaborators(entry: ActiveNoteDoc): NoteCollaborator[] {
  const byUser = new Map<string, NoteCollaborator>();
  for (const member of entry.sockets.values()) {
    byUser.set(member.userId, member);
  }
  return Array.from(byUser.values());
}

/**
 * Calcule et applique un diff minimal préfixe/suffixe entre le texte Yjs actuel
 * et un nouveau texte complet fourni par REST.
 */
function applyMinimalTextDiff(doc: Y.Doc, yText: Y.Text, nextText: string): Uint8Array | null {
  const current = yText.toString();
  if (current === nextText) return null;

  let prefix = 0;
  const minLen = Math.min(current.length, nextText.length);
  while (prefix < minLen && current.charCodeAt(prefix) === nextText.charCodeAt(prefix)) {
    prefix += 1;
  }

  let suffix = 0;
  const maxSuffix = minLen - prefix;
  while (
    suffix < maxSuffix &&
    current.charCodeAt(current.length - 1 - suffix) ===
      nextText.charCodeAt(nextText.length - 1 - suffix)
  ) {
    suffix += 1;
  }

  const deleteCount = current.length - prefix - suffix;
  const insertText = nextText.slice(prefix, nextText.length - suffix);

  let captured: Uint8Array | null = null;
  const handleUpdate = (update: Uint8Array) => {
    captured = captured ? Y.mergeUpdates([captured, update]) : update;
  };
  doc.on('update', handleUpdate);
  try {
    doc.transact(() => {
      if (deleteCount > 0) {
        yText.delete(prefix, deleteCount);
      }
      if (insertText.length > 0) {
        yText.insert(prefix, insertText);
      }
    }, 'rest');
  } finally {
    doc.off('update', handleUpdate);
  }

  return captured;
}

function persistNoteDoc(entry: ActiveNoteDoc): void {
  const yjsState = Y.encodeStateAsUpdate(entry.doc);
  const contentMd = entry.doc.getText('markdown').toString();
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE notes
     SET yjs_state = ?, content_md = ?, updated_by = COALESCE(?, updated_by), updated_at = ?
     WHERE id = ? AND project_id = ?`
  ).run(yjsState, contentMd, entry.lastUpdatedBy, now, entry.noteId, entry.projectId);

  entry.dirty = false;
}

export function flushNoteDoc(noteId: string): void {
  const entry = activeNotes.get(noteId);
  if (!entry) return;
  if (entry.saveTimer) {
    clearTimeout(entry.saveTimer);
    entry.saveTimer = null;
  }
  if (entry.dirty) {
    persistNoteDoc(entry);
  }
}

export function flushProjectNotes(projectId: string): void {
  for (const entry of activeNotes.values()) {
    if (entry.projectId === projectId) {
      flushNoteDoc(entry.noteId);
    }
  }
}

export function flushAllNotes(): void {
  for (const noteId of Array.from(activeNotes.keys())) {
    flushNoteDoc(noteId);
  }
}

function scheduleNoteSave(entry: ActiveNoteDoc, delayMs = SAVE_DEBOUNCE_MS): void {
  if (entry.saveTimer) {
    clearTimeout(entry.saveTimer);
  }
  entry.saveTimer = setTimeout(() => {
    entry.saveTimer = null;
    if (entry.dirty) {
      try {
        persistNoteDoc(entry);
      } catch (err) {
        console.error(`[Atelier] Échec de persistance Yjs pour la note ${entry.noteId}:`, err);
      }
    }
  }, delayMs);
}

function loadOrCreateNoteDoc(noteId: string, projectId: string): ActiveNoteDoc | null {
  const existing = activeNotes.get(noteId);
  if (existing) {
    return existing.projectId === projectId ? existing : null;
  }

  const row = db
    .prepare(
      `SELECT id, project_id, content_md, yjs_state
       FROM notes
       WHERE id = ? AND project_id = ?`
    )
    .get(noteId, projectId) as
    | {
        id: string;
        project_id: string;
        content_md: string;
        yjs_state: Uint8Array | Buffer | null;
      }
    | undefined;

  if (!row) return null;

  const doc = new Y.Doc();
  let needsHydration = false;

  const stateBytes = row.yjs_state ? toUint8Array(row.yjs_state) : null;
  if (stateBytes && stateBytes.byteLength > 0) {
    Y.applyUpdate(doc, stateBytes);
  } else {
    if (row.content_md) {
      doc.getText('markdown').insert(0, row.content_md);
    }
    needsHydration = true;
  }

  const entry: ActiveNoteDoc = {
    noteId: row.id,
    projectId: row.project_id,
    doc,
    sockets: new Map(),
    dirty: needsHydration,
    lastUpdatedBy: null,
    saveTimer: null,
  };

  activeNotes.set(noteId, entry);

  if (needsHydration) {
    persistNoteDoc(entry);
  }

  return entry;
}

/**
 * Encode un état Yjs initial pour une nouvelle note créée par REST.
 */
export function encodeInitialYjsState(contentMd: string): Uint8Array {
  const doc = new Y.Doc();
  try {
    if (contentMd.length > 0) {
      doc.getText('markdown').insert(0, contentMd);
    }
    return Y.encodeStateAsUpdate(doc);
  } finally {
    doc.destroy();
  }
}

/**
 * Met à jour le contenu Markdown d'une note depuis l'API REST en gardant Yjs et
 * les clients connectés parfaitement synchronisés.
 */
export function setNoteMarkdownFromRest(
  io: SocketIOServer | null,
  noteId: string,
  projectId: string,
  contentMd: string,
  userId: string
): void {
  const active = activeNotes.get(noteId);
  if (active && active.projectId === projectId) {
    const yText = active.doc.getText('markdown');
    const diffUpdate = applyMinimalTextDiff(active.doc, yText, contentMd);
    active.lastUpdatedBy = userId;
    active.dirty = true;
    flushNoteDoc(noteId);

    if (io && diffUpdate && diffUpdate.byteLength > 0) {
      io.to(`note:${noteId}`).emit('note:update', {
        noteId,
        update: Buffer.from(diffUpdate),
      });
    }
    return;
  }

  const yjsState = encodeInitialYjsState(contentMd);
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE notes
     SET yjs_state = ?, content_md = ?, updated_by = ?, updated_at = ?
     WHERE id = ? AND project_id = ?`
  ).run(yjsState, contentMd, userId, now, noteId, projectId);
}

export function evictDeletedNoteDoc(io: SocketIOServer | null, noteId: string): void {
  const entry = activeNotes.get(noteId);
  if (entry) {
    if (entry.saveTimer) {
      clearTimeout(entry.saveTimer);
      entry.saveTimer = null;
    }
    entry.dirty = false;
    activeNotes.delete(noteId);
    entry.doc.destroy();
  }

  if (io) {
    io.to(`note:${noteId}`).emit('note:deleted', { noteId });
    io.in(`note:${noteId}`).socketsLeave(`note:${noteId}`);
  }
}

export function registerNoteSocketHandlers(
  io: SocketIOServer,
  socket: Socket,
  user: User
): void {
  let activeNoteId: string | null = null;

  const leaveCurrentNote = () => {
    if (!activeNoteId) return;
    const noteId = activeNoteId;
    activeNoteId = null;

    const roomName = `note:${noteId}`;
    socket.leave(roomName);

    const entry = activeNotes.get(noteId);
    if (!entry) return;

    entry.sockets.delete(socket.id);
    if (entry.sockets.size > 0) {
      io.to(roomName).emit('note:collaborators', {
        noteId,
        collaborators: getUniqueCollaborators(entry),
      });
    } else {
      flushNoteDoc(noteId);
      activeNotes.delete(noteId);
      entry.doc.destroy();
    }
  };

  socket.on('note:join', (payload: { projectId?: string; noteId?: string }) => {
    const projectId = payload?.projectId;
    const noteId = payload?.noteId;
    if (typeof projectId !== 'string' || typeof noteId !== 'string' || !projectId || !noteId) {
      return;
    }

    const role = getProjectMemberRole(projectId, user.id);
    if (!role) {
      socket.emit('note:error', { noteId, error: 'Accès refusé à cette note.' });
      return;
    }

    if (activeNoteId && activeNoteId !== noteId) {
      leaveCurrentNote();
    }

    const entry = loadOrCreateNoteDoc(noteId, projectId);
    if (!entry) {
      socket.emit('note:error', { noteId, error: 'Note introuvable.' });
      return;
    }

    activeNoteId = noteId;
    const roomName = `note:${noteId}`;
    socket.join(roomName);

    entry.sockets.set(socket.id, {
      userId: user.id,
      displayName: user.displayName,
      avatarColor: user.avatarColor,
      initials: user.initials,
    });

    const collaborators = getUniqueCollaborators(entry);
    const snapshot = Y.encodeStateAsUpdate(entry.doc);

    socket.emit('note:sync', {
      noteId,
      update: Buffer.from(snapshot),
      collaborators,
    });

    io.to(roomName).emit('note:collaborators', { noteId, collaborators });
  });

  socket.on('note:update', (payload: { noteId?: string; update?: unknown }) => {
    const noteId = payload?.noteId;
    if (typeof noteId !== 'string' || activeNoteId !== noteId) return;

    const entry = activeNotes.get(noteId);
    if (!entry || !entry.sockets.has(socket.id)) return;

    const bytes = toUint8Array(payload?.update);
    if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_YJS_UPDATE_BYTES) {
      return;
    }

    try {
      Y.applyUpdate(entry.doc, bytes, socket.id);
    } catch {
      return;
    }

    entry.dirty = true;
    entry.lastUpdatedBy = user.id;
    scheduleNoteSave(entry);

    socket.to(`note:${noteId}`).emit('note:update', {
      noteId,
      update: Buffer.from(bytes),
    });
  });

  socket.on('note:leave', () => {
    leaveCurrentNote();
  });

  socket.on('disconnect', () => {
    leaveCurrentNote();
  });
}
