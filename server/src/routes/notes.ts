import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { NOTE_TEMPLATES, type Note } from '@atelier/shared';
import { db } from '../db';
import { requireProjectMember } from '../auth/middleware';
import { emitProjectEvent, getIO } from '../realtime';
import {
  encodeInitialYjsState,
  evictDeletedNoteDoc,
  flushNoteDoc,
  flushProjectNotes,
  setNoteMarkdownFromRest,
} from '../realtime/notesYjs';

type ProjectParams = { projectId: string };
type NoteParams = { projectId: string; noteId: string };

const router = Router({ mergeParams: true });
router.use(requireProjectMember);

const templateIdEnum = z.enum(['blank', 'interview', 'idea_rse', 'user_test', 'pitch']);

const createNoteSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  folderId: z.string().trim().min(1).nullable().optional().default(null),
  templateId: templateIdEnum.optional(),
  contentMd: z.string().max(500_000).optional(),
});

const updateNoteSchema = z.object({
  title: z.string().trim().min(1, 'Le titre est requis.').max(160).optional(),
  folderId: z.string().trim().min(1).nullable().optional(),
  contentMd: z.string().max(500_000).optional(),
});

interface NoteRow {
  id: string;
  project_id: string;
  folder_id: string | null;
  title: string;
  content_md: string;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

function mapNoteRow(row: NoteRow): Note {
  return {
    id: row.id,
    projectId: row.project_id,
    folderId: row.folder_id,
    title: row.title,
    contentMd: row.content_md,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateNoteFolder(projectId: string, folderId: string | null): boolean {
  if (folderId === null) return true;
  const row = db
    .prepare("SELECT id FROM folders WHERE id = ? AND project_id = ? AND scope = 'notes'")
    .get(folderId, projectId) as { id: string } | undefined;
  return Boolean(row);
}

router.get<ProjectParams>('/', (req, res) => {
  flushProjectNotes(req.params.projectId);

  const rawFolderId = req.query.folderId;
  let rows: NoteRow[];

  if (typeof rawFolderId === 'string' && rawFolderId.length > 0) {
    if (rawFolderId === 'root') {
      rows = db
        .prepare(
          `SELECT id, project_id, folder_id, title, content_md, created_by, updated_by, created_at, updated_at
           FROM notes
           WHERE project_id = ? AND folder_id IS NULL
           ORDER BY updated_at DESC, title ASC`
        )
        .all(req.params.projectId) as unknown as NoteRow[];
    } else {
      rows = db
        .prepare(
          `SELECT id, project_id, folder_id, title, content_md, created_by, updated_by, created_at, updated_at
           FROM notes
           WHERE project_id = ? AND folder_id = ?
           ORDER BY updated_at DESC, title ASC`
        )
        .all(req.params.projectId, rawFolderId) as unknown as NoteRow[];
    }
  } else {
    rows = db
      .prepare(
        `SELECT id, project_id, folder_id, title, content_md, created_by, updated_by, created_at, updated_at
         FROM notes
         WHERE project_id = ?
         ORDER BY updated_at DESC, title ASC`
      )
      .all(req.params.projectId) as unknown as NoteRow[];
  }

  res.json({ notes: rows.map(mapNoteRow) });
});

router.get<NoteParams>('/:noteId', (req, res) => {
  flushNoteDoc(req.params.noteId);

  const row = db
    .prepare(
      `SELECT id, project_id, folder_id, title, content_md, created_by, updated_by, created_at, updated_at
       FROM notes
       WHERE id = ? AND project_id = ?`
    )
    .get(req.params.noteId, req.params.projectId) as NoteRow | undefined;

  if (!row) {
    res.status(404).json({ error: 'Note introuvable.' });
    return;
  }

  res.json({ note: mapNoteRow(row) });
});

router.post<ProjectParams>('/', (req, res) => {
  const parsed = createNoteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const { folderId, templateId } = parsed.data;
  if (!validateNoteFolder(req.params.projectId, folderId)) {
    res.status(400).json({ error: 'Dossier cible introuvable dans Notes.' });
    return;
  }

  const template = templateId ? NOTE_TEMPLATES.find((t) => t.id === templateId) : undefined;
  const title = parsed.data.title ?? template?.defaultTitle ?? 'Nouvelle note';
  const contentMd = parsed.data.contentMd ?? template?.contentMd ?? '# Titre de la note\n\n';
  const yjsState = encodeInitialYjsState(contentMd);

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO notes (
      id, project_id, folder_id, title, content_md, yjs_state,
      created_by, updated_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    req.params.projectId,
    folderId,
    title,
    contentMd,
    yjsState,
    req.user!.id,
    req.user!.id,
    now,
    now
  );

  const note: Note = {
    id,
    projectId: req.params.projectId,
    folderId,
    title,
    contentMd,
    createdBy: req.user!.id,
    updatedBy: req.user!.id,
    createdAt: now,
    updatedAt: now,
  };

  emitProjectEvent(req.params.projectId, 'notes:updated', {
    actorUserId: req.user!.id,
    reason: 'created',
  });

  res.status(201).json({ note });
});

router.patch<NoteParams>('/:noteId', (req, res) => {
  const parsed = updateNoteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const current = db
    .prepare(
      `SELECT id, project_id, folder_id, title, content_md, created_by, updated_by, created_at, updated_at
       FROM notes
       WHERE id = ? AND project_id = ?`
    )
    .get(req.params.noteId, req.params.projectId) as NoteRow | undefined;

  if (!current) {
    res.status(404).json({ error: 'Note introuvable.' });
    return;
  }

  if (parsed.data.folderId !== undefined && !validateNoteFolder(req.params.projectId, parsed.data.folderId)) {
    res.status(400).json({ error: 'Dossier cible introuvable dans Notes.' });
    return;
  }

  const nextTitle = parsed.data.title ?? current.title;
  const nextFolderId = parsed.data.folderId === undefined ? current.folder_id : parsed.data.folderId;
  const now = new Date().toISOString();

  if (parsed.data.title !== undefined || parsed.data.folderId !== undefined) {
    db.prepare(
      `UPDATE notes
       SET title = ?, folder_id = ?, updated_by = ?, updated_at = ?
       WHERE id = ? AND project_id = ?`
    ).run(nextTitle, nextFolderId, req.user!.id, now, current.id, req.params.projectId);
  }

  if (parsed.data.contentMd !== undefined) {
    setNoteMarkdownFromRest(getIO(), current.id, req.params.projectId, parsed.data.contentMd, req.user!.id);
  }

  const updated = db
    .prepare(
      `SELECT id, project_id, folder_id, title, content_md, created_by, updated_by, created_at, updated_at
       FROM notes
       WHERE id = ? AND project_id = ?`
    )
    .get(current.id, req.params.projectId) as unknown as NoteRow;

  emitProjectEvent(req.params.projectId, 'notes:updated', {
    actorUserId: req.user!.id,
    reason: 'updated',
  });

  res.json({ note: mapNoteRow(updated) });
});

router.delete<NoteParams>('/:noteId', (req, res) => {
  const result = db
    .prepare('DELETE FROM notes WHERE id = ? AND project_id = ?')
    .run(req.params.noteId, req.params.projectId);

  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Note introuvable.' });
    return;
  }

  evictDeletedNoteDoc(getIO(), req.params.noteId);

  emitProjectEvent(req.params.projectId, 'notes:updated', {
    actorUserId: req.user!.id,
    reason: 'deleted',
  });

  res.json({ ok: true });
});

export default router;
