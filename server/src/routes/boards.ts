import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { Whiteboard, WhiteboardSummary } from '@atelier/shared';
import { db } from '../db';
import { requireProjectMember } from '../auth/middleware';
import { emitProjectEvent, getIO } from '../realtime';
import {
  applyBoardRestUpdate,
  evictDeletedBoardState,
  flushBoardState,
  flushProjectBoards,
  parseAppStateJson,
  parseElementsJson,
} from '../realtime/boardsSync';

type ProjectParams = { projectId: string };
type BoardParams = { projectId: string; boardId: string };

const router = Router({ mergeParams: true });
router.use(requireProjectMember);

const createBoardSchema = z.object({
  title: z.string().trim().min(1, 'Le titre du tableau est requis.').max(160),
  folderId: z.string().trim().min(1).nullable().optional().default(null),
  elementsJson: z.string().max(4_000_000).optional(),
  appStateJson: z.string().max(100_000).optional(),
});

const updateBoardSchema = z.object({
  title: z.string().trim().min(1, 'Le titre du tableau est requis.').max(160).optional(),
  folderId: z.string().trim().min(1).nullable().optional(),
  elementsJson: z.string().max(4_000_000).optional(),
  appStateJson: z.string().max(100_000).optional(),
});

interface BoardRow {
  id: string;
  project_id: string;
  folder_id: string | null;
  title: string;
  elements_json: string;
  app_state_json: string;
  created_by: string | null;
  updated_by: string | null;
  updated_at: string;
}

function mapBoardRow(row: BoardRow): Whiteboard {
  return {
    id: row.id,
    projectId: row.project_id,
    folderId: row.folder_id,
    title: row.title,
    elementsJson: row.elements_json,
    appStateJson: row.app_state_json,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  };
}

function mapBoardSummary(row: BoardRow): WhiteboardSummary {
  const elements = parseElementsJson(row.elements_json);
  const elementCount = elements.filter((el) => el.isDeleted !== true).length;
  return {
    id: row.id,
    projectId: row.project_id,
    folderId: row.folder_id,
    title: row.title,
    elementCount,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  };
}

function validateBoardFolder(projectId: string, folderId: string | null): boolean {
  if (folderId === null) return true;
  const row = db
    .prepare("SELECT id FROM folders WHERE id = ? AND project_id = ? AND scope = 'boards'")
    .get(folderId, projectId) as { id: string } | undefined;
  return Boolean(row);
}

function isValidJsonArray(raw: string): boolean {
  try {
    return Array.isArray(JSON.parse(raw));
  } catch {
    return false;
  }
}

function isValidJsonObject(raw: string): boolean {
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

router.get<ProjectParams>('/', (req, res) => {
  flushProjectBoards(req.params.projectId);

  const rawFolderId = req.query.folderId;
  let rows: BoardRow[];

  if (typeof rawFolderId === 'string' && rawFolderId.length > 0) {
    if (rawFolderId === 'root') {
      rows = db
        .prepare(
          `SELECT id, project_id, folder_id, title, elements_json, app_state_json,
                  created_by, updated_by, updated_at
           FROM whiteboards
           WHERE project_id = ? AND folder_id IS NULL
           ORDER BY updated_at DESC, title ASC`
        )
        .all(req.params.projectId) as unknown as BoardRow[];
    } else {
      rows = db
        .prepare(
          `SELECT id, project_id, folder_id, title, elements_json, app_state_json,
                  created_by, updated_by, updated_at
           FROM whiteboards
           WHERE project_id = ? AND folder_id = ?
           ORDER BY updated_at DESC, title ASC`
        )
        .all(req.params.projectId, rawFolderId) as unknown as BoardRow[];
    }
  } else {
    rows = db
      .prepare(
        `SELECT id, project_id, folder_id, title, elements_json, app_state_json,
                created_by, updated_by, updated_at
         FROM whiteboards
         WHERE project_id = ?
         ORDER BY updated_at DESC, title ASC`
      )
      .all(req.params.projectId) as unknown as BoardRow[];
  }

  res.json({ boards: rows.map(mapBoardSummary) });
});

router.get<BoardParams>('/:boardId', (req, res) => {
  flushBoardState(req.params.boardId, false);

  const row = db
    .prepare(
      `SELECT id, project_id, folder_id, title, elements_json, app_state_json,
              created_by, updated_by, updated_at
       FROM whiteboards
       WHERE id = ? AND project_id = ?`
    )
    .get(req.params.boardId, req.params.projectId) as BoardRow | undefined;

  if (!row) {
    res.status(404).json({ error: 'Tableau blanc introuvable.' });
    return;
  }

  res.json({ board: mapBoardRow(row) });
});

router.post<ProjectParams>('/', (req, res) => {
  const parsed = createBoardSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const { title, folderId } = parsed.data;
  if (!validateBoardFolder(req.params.projectId, folderId)) {
    res.status(400).json({ error: 'Dossier cible introuvable dans Tableaux blancs.' });
    return;
  }

  const elementsJson = parsed.data.elementsJson ?? '[]';
  if (!isValidJsonArray(elementsJson)) {
    res.status(400).json({ error: 'Le champ elementsJson doit être un tableau JSON valide.' });
    return;
  }

  const rawAppState = parsed.data.appStateJson ?? '{}';
  if (!isValidJsonObject(rawAppState)) {
    res.status(400).json({ error: 'Le champ appStateJson doit être un objet JSON valide.' });
    return;
  }
  const safeAppStateJson = JSON.stringify(parseAppStateJson(rawAppState));

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO whiteboards (
      id, project_id, folder_id, title, elements_json, app_state_json,
      created_by, updated_by, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    req.params.projectId,
    folderId,
    title,
    elementsJson,
    safeAppStateJson,
    req.user!.id,
    req.user!.id,
    now
  );

  const board: Whiteboard = {
    id,
    projectId: req.params.projectId,
    folderId,
    title,
    elementsJson,
    appStateJson: safeAppStateJson,
    createdBy: req.user!.id,
    updatedBy: req.user!.id,
    updatedAt: now,
  };

  emitProjectEvent(req.params.projectId, 'boards:updated', {
    actorUserId: req.user!.id,
    reason: 'created',
  });

  res.status(201).json({ board });
});

router.patch<BoardParams>('/:boardId', (req, res) => {
  const parsed = updateBoardSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const current = db
    .prepare(
      `SELECT id, project_id, folder_id, title, elements_json, app_state_json,
              created_by, updated_by, updated_at
       FROM whiteboards
       WHERE id = ? AND project_id = ?`
    )
    .get(req.params.boardId, req.params.projectId) as BoardRow | undefined;

  if (!current) {
    res.status(404).json({ error: 'Tableau blanc introuvable.' });
    return;
  }

  if (
    parsed.data.folderId !== undefined &&
    !validateBoardFolder(req.params.projectId, parsed.data.folderId)
  ) {
    res.status(400).json({ error: 'Dossier cible introuvable dans Tableaux blancs.' });
    return;
  }

  if (parsed.data.elementsJson !== undefined && !isValidJsonArray(parsed.data.elementsJson)) {
    res.status(400).json({ error: 'Le champ elementsJson doit être un tableau JSON valide.' });
    return;
  }

  if (parsed.data.appStateJson !== undefined && !isValidJsonObject(parsed.data.appStateJson)) {
    res.status(400).json({ error: 'Le champ appStateJson doit être un objet JSON valide.' });
    return;
  }

  const nextTitle = parsed.data.title ?? current.title;
  const nextFolderId = parsed.data.folderId === undefined ? current.folder_id : parsed.data.folderId;
  const now = new Date().toISOString();

  if (parsed.data.title !== undefined || parsed.data.folderId !== undefined) {
    db.prepare(
      `UPDATE whiteboards
       SET title = ?, folder_id = ?, updated_by = ?, updated_at = ?
       WHERE id = ? AND project_id = ?`
    ).run(nextTitle, nextFolderId, req.user!.id, now, current.id, req.params.projectId);
  }

  if (parsed.data.elementsJson !== undefined || parsed.data.appStateJson !== undefined) {
    applyBoardRestUpdate(
      getIO(),
      current.id,
      req.params.projectId,
      parsed.data.elementsJson,
      parsed.data.appStateJson,
      req.user!.id
    );
  }

  const updated = db
    .prepare(
      `SELECT id, project_id, folder_id, title, elements_json, app_state_json,
              created_by, updated_by, updated_at
       FROM whiteboards
       WHERE id = ? AND project_id = ?`
    )
    .get(current.id, req.params.projectId) as unknown as BoardRow;

  emitProjectEvent(req.params.projectId, 'boards:updated', {
    actorUserId: req.user!.id,
    reason: 'updated',
  });

  res.json({ board: mapBoardRow(updated) });
});

router.delete<BoardParams>('/:boardId', (req, res) => {
  const result = db
    .prepare('DELETE FROM whiteboards WHERE id = ? AND project_id = ?')
    .run(req.params.boardId, req.params.projectId);

  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Tableau blanc introuvable.' });
    return;
  }

  evictDeletedBoardState(getIO(), req.params.boardId);

  emitProjectEvent(req.params.projectId, 'boards:updated', {
    actorUserId: req.user!.id,
    reason: 'deleted',
  });

  res.json({ ok: true });
});

export default router;
