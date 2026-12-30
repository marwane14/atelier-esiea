import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { Folder, FolderScope } from '@atelier/shared';
import { db } from '../db';
import { requireProjectMember } from '../auth/middleware';
import { emitProjectEvent } from '../realtime';

type ProjectParams = { projectId: string };
type FolderParams = { projectId: string; folderId: string };

const router = Router({ mergeParams: true });
router.use(requireProjectMember);

const scopeEnum = z.enum(['notes', 'boards']);

const createFolderSchema = z.object({
  scope: scopeEnum,
  name: z
    .string()
    .trim()
    .min(1, 'Le nom du dossier est requis.')
    .max(120, 'Le nom du dossier est trop long.'),
  parentId: z.string().trim().min(1).nullable().optional().default(null),
  position: z.number().int().min(0).optional(),
});

const updateFolderSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Le nom du dossier est requis.')
    .max(120, 'Le nom du dossier est trop long.')
    .optional(),
  parentId: z.string().trim().min(1).nullable().optional(),
  position: z.number().int().min(0).optional(),
});

interface FolderRow {
  id: string;
  project_id: string;
  scope: FolderScope;
  parent_id: string | null;
  name: string;
  position: number;
}

function mapFolderRow(row: FolderRow): Folder {
  return {
    id: row.id,
    projectId: row.project_id,
    scope: row.scope,
    parentId: row.parent_id,
    name: row.name,
    position: row.position,
  };
}

function getFolderRow(projectId: string, folderId: string): FolderRow | undefined {
  return db
    .prepare(
      `SELECT id, project_id, scope, parent_id, name, position
       FROM folders
       WHERE id = ? AND project_id = ?`
    )
    .get(folderId, projectId) as FolderRow | undefined;
}

function wouldCreateCycle(projectId: string, folderId: string, targetParentId: string): boolean {
  if (folderId === targetParentId) return true;

  const visited = new Set<string>([folderId]);
  let currentId: string | null = targetParentId;

  const stmt = db.prepare('SELECT parent_id FROM folders WHERE id = ? AND project_id = ?');
  while (currentId) {
    if (visited.has(currentId)) {
      return true;
    }
    visited.add(currentId);
    const row = stmt.get(currentId, projectId) as { parent_id: string | null } | undefined;
    currentId = row?.parent_id ?? null;
  }

  return false;
}

router.get<ProjectParams>('/', (req, res) => {
  const rawScope = req.query.scope;
  let scope: FolderScope | null = null;

  if (rawScope !== undefined) {
    const parsedScope = scopeEnum.safeParse(rawScope);
    if (!parsedScope.success) {
      res.status(400).json({ error: "Paramètre 'scope' invalide ('notes' ou 'boards' attendu)." });
      return;
    }
    scope = parsedScope.data;
  }

  const rows = scope
    ? (db
        .prepare(
          `SELECT id, project_id, scope, parent_id, name, position
           FROM folders
           WHERE project_id = ? AND scope = ?
           ORDER BY position ASC, name ASC`
        )
        .all(req.params.projectId, scope) as unknown as FolderRow[])
    : (db
        .prepare(
          `SELECT id, project_id, scope, parent_id, name, position
           FROM folders
           WHERE project_id = ?
           ORDER BY scope ASC, position ASC, name ASC`
        )
        .all(req.params.projectId) as unknown as FolderRow[]);

  res.json({ folders: rows.map(mapFolderRow) });
});

router.post<ProjectParams>('/', (req, res) => {
  const parsed = createFolderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const { scope, name, parentId } = parsed.data;

  if (parentId !== null) {
    const parent = getFolderRow(req.params.projectId, parentId);
    if (!parent || parent.scope !== scope) {
      res.status(400).json({ error: 'Dossier parent introuvable dans cette section.' });
      return;
    }
  }

  let position = parsed.data.position;
  if (position === undefined) {
    const maxRow =
      parentId === null
        ? (db
            .prepare(
              `SELECT COALESCE(MAX(position), -1) AS max_pos
               FROM folders
               WHERE project_id = ? AND scope = ? AND parent_id IS NULL`
            )
            .get(req.params.projectId, scope) as { max_pos: number })
        : (db
            .prepare(
              `SELECT COALESCE(MAX(position), -1) AS max_pos
               FROM folders
               WHERE project_id = ? AND scope = ? AND parent_id = ?`
            )
            .get(req.params.projectId, scope, parentId) as { max_pos: number });
    position = Number(maxRow.max_pos) + 1;
  }

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO folders (id, project_id, scope, parent_id, name, position)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, req.params.projectId, scope, parentId, name, position);

  const folder: Folder = {
    id,
    projectId: req.params.projectId,
    scope,
    parentId,
    name,
    position,
  };

  emitProjectEvent(req.params.projectId, 'folders:updated', {
    actorUserId: req.user!.id,
    reason: 'created',
  });

  res.status(201).json({ folder });
});

router.patch<FolderParams>('/:folderId', (req, res) => {
  const parsed = updateFolderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const current = getFolderRow(req.params.projectId, req.params.folderId);
  if (!current) {
    res.status(404).json({ error: 'Dossier introuvable.' });
    return;
  }

  let nextParentId = current.parent_id;
  if (parsed.data.parentId !== undefined) {
    if (parsed.data.parentId === null) {
      nextParentId = null;
    } else {
      if (parsed.data.parentId === current.id) {
        res.status(400).json({ error: 'Un dossier ne peut pas être déplacé dans lui-même.' });
        return;
      }

      const targetParent = getFolderRow(req.params.projectId, parsed.data.parentId);
      if (!targetParent || targetParent.scope !== current.scope) {
        res.status(400).json({ error: 'Dossier parent cible introuvable dans cette section.' });
        return;
      }

      if (wouldCreateCycle(req.params.projectId, current.id, targetParent.id)) {
        res.status(400).json({
          error: "Déplacement impossible : cela créerait une boucle dans l'arborescence.",
        });
        return;
      }

      nextParentId = targetParent.id;
    }
  }

  const nextName = parsed.data.name ?? current.name;
  const nextPosition = parsed.data.position ?? current.position;

  db.prepare(
    `UPDATE folders
     SET name = ?, parent_id = ?, position = ?
     WHERE id = ? AND project_id = ?`
  ).run(nextName, nextParentId, nextPosition, current.id, req.params.projectId);

  const folder: Folder = {
    id: current.id,
    projectId: current.project_id,
    scope: current.scope,
    parentId: nextParentId,
    name: nextName,
    position: nextPosition,
  };

  emitProjectEvent(req.params.projectId, 'folders:updated', {
    actorUserId: req.user!.id,
    reason: 'updated',
  });

  res.json({ folder });
});

router.delete<FolderParams>('/:folderId', (req, res) => {
  const current = getFolderRow(req.params.projectId, req.params.folderId);
  if (!current) {
    res.status(404).json({ error: 'Dossier introuvable.' });
    return;
  }

  db.prepare('DELETE FROM folders WHERE id = ? AND project_id = ?').run(
    current.id,
    req.params.projectId
  );

  emitProjectEvent(req.params.projectId, 'folders:updated', {
    actorUserId: req.user!.id,
    reason: 'deleted',
  });

  // Les éléments contenus passent automatiquement à folder_id = NULL (ON DELETE SET NULL)
  emitProjectEvent(
    req.params.projectId,
    current.scope === 'notes' ? 'notes:updated' : 'boards:updated',
    {
      actorUserId: req.user!.id,
      reason: 'folder_deleted',
    }
  );

  res.json({ ok: true });
});

export default router;
