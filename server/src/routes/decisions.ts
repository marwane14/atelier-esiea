import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { DecisionLog } from '@atelier/shared';
import { db } from '../db';
import { requireProjectMember } from '../auth/middleware';
import { emitProjectEvent } from '../realtime';

type ProjectParams = { projectId: string };
type DecisionParams = { projectId: string; decisionId: string };

const router = Router({ mergeParams: true });
router.use(requireProjectMember);

const createDecisionSchema = z.object({
  stepLabel: z.string().trim().max(120).optional().default(''),
  title: z
    .string()
    .trim()
    .min(1, 'Le titre de la décision est requis.')
    .max(200, 'Le titre ne doit pas dépasser 200 caractères.'),
  context: z.string().trim().max(4000).optional().default(''),
  decision: z
    .string()
    .trim()
    .min(1, 'La décision prise est requise.')
    .max(4000, 'La décision ne doit pas dépasser 4 000 caractères.'),
  authorId: z.string().trim().min(1).nullable().optional(),
  decidedAt: z.string().trim().min(1).max(64).optional(),
});

const updateDecisionSchema = z.object({
  stepLabel: z.string().trim().max(120).optional(),
  title: z
    .string()
    .trim()
    .min(1, 'Le titre de la décision est requis.')
    .max(200, 'Le titre ne doit pas dépasser 200 caractères.')
    .optional(),
  context: z.string().trim().max(4000).optional(),
  decision: z
    .string()
    .trim()
    .min(1, 'La décision prise est requise.')
    .max(4000, 'La décision ne doit pas dépasser 4 000 caractères.')
    .optional(),
  authorId: z.string().trim().min(1).nullable().optional(),
  decidedAt: z.string().trim().min(1).max(64).optional(),
});

interface DecisionRow {
  id: string;
  project_id: string;
  step_label: string;
  title: string;
  context: string;
  decision: string;
  author_id: string | null;
  author_name: string | null;
  decided_at: string;
}

function mapDecisionRow(row: DecisionRow): DecisionLog {
  return {
    id: row.id,
    projectId: row.project_id,
    stepLabel: row.step_label,
    title: row.title,
    context: row.context,
    decision: row.decision,
    authorId: row.author_id,
    authorName: row.author_name,
    decidedAt: row.decided_at,
  };
}

function isProjectMember(projectId: string, userId: string): boolean {
  const row = db
    .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
    .get(projectId, userId);
  return Boolean(row);
}

function getDecisionById(projectId: string, decisionId: string): DecisionLog | null {
  const row = db
    .prepare(
      `SELECT d.id, d.project_id, d.step_label, d.title, d.context, d.decision,
              d.author_id, u.display_name AS author_name, d.decided_at
       FROM decision_logs d
       LEFT JOIN users u ON u.id = d.author_id
       WHERE d.id = ? AND d.project_id = ?`
    )
    .get(decisionId, projectId) as DecisionRow | undefined;

  return row ? mapDecisionRow(row) : null;
}

router.get<ProjectParams>('/', (req, res) => {
  const rows = db
    .prepare(
      `SELECT d.id, d.project_id, d.step_label, d.title, d.context, d.decision,
              d.author_id, u.display_name AS author_name, d.decided_at
       FROM decision_logs d
       LEFT JOIN users u ON u.id = d.author_id
       WHERE d.project_id = ?
       ORDER BY d.decided_at ASC, d.rowid ASC`
    )
    .all(req.params.projectId) as unknown as DecisionRow[];

  res.json({ decisions: rows.map(mapDecisionRow) });
});

router.post<ProjectParams>('/', (req, res) => {
  const parsed = createDecisionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const authorId = parsed.data.authorId === undefined ? req.user!.id : parsed.data.authorId;
  if (authorId !== null && !isProjectMember(req.params.projectId, authorId)) {
    res.status(400).json({ error: "L'auteur sélectionné n'appartient pas à ce projet." });
    return;
  }

  const id = crypto.randomUUID();
  const decidedAt = parsed.data.decidedAt ?? new Date().toISOString();

  db.prepare(
    `INSERT INTO decision_logs (
      id, project_id, step_label, title, context, decision, author_id, decided_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    req.params.projectId,
    parsed.data.stepLabel,
    parsed.data.title,
    parsed.data.context,
    parsed.data.decision,
    authorId,
    decidedAt
  );

  const decision = getDecisionById(req.params.projectId, id)!;

  emitProjectEvent(req.params.projectId, 'decisions:updated', {
    actorUserId: req.user!.id,
    reason: 'created',
  });

  res.status(201).json({ decision });
});

router.patch<DecisionParams>('/:decisionId', (req, res) => {
  const parsed = updateDecisionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const current = db
    .prepare(
      `SELECT id, project_id, step_label, title, context, decision, author_id, decided_at
       FROM decision_logs
       WHERE id = ? AND project_id = ?`
    )
    .get(req.params.decisionId, req.params.projectId) as Omit<DecisionRow, 'author_name'> | undefined;

  if (!current) {
    res.status(404).json({ error: 'Décision introuvable.' });
    return;
  }

  const nextAuthorId =
    parsed.data.authorId === undefined ? current.author_id : parsed.data.authorId;
  if (nextAuthorId !== null && !isProjectMember(req.params.projectId, nextAuthorId)) {
    res.status(400).json({ error: "L'auteur sélectionné n'appartient pas à ce projet." });
    return;
  }

  db.prepare(
    `UPDATE decision_logs
     SET step_label = ?, title = ?, context = ?, decision = ?, author_id = ?, decided_at = ?
     WHERE id = ? AND project_id = ?`
  ).run(
    parsed.data.stepLabel ?? current.step_label,
    parsed.data.title ?? current.title,
    parsed.data.context ?? current.context,
    parsed.data.decision ?? current.decision,
    nextAuthorId,
    parsed.data.decidedAt ?? current.decided_at,
    req.params.decisionId,
    req.params.projectId
  );

  const decision = getDecisionById(req.params.projectId, req.params.decisionId)!;

  emitProjectEvent(req.params.projectId, 'decisions:updated', {
    actorUserId: req.user!.id,
    reason: 'updated',
  });

  res.json({ decision });
});

router.delete<DecisionParams>('/:decisionId', (req, res) => {
  const result = db
    .prepare('DELETE FROM decision_logs WHERE id = ? AND project_id = ?')
    .run(req.params.decisionId, req.params.projectId);

  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Décision introuvable.' });
    return;
  }

  emitProjectEvent(req.params.projectId, 'decisions:updated', {
    actorUserId: req.user!.id,
    reason: 'deleted',
  });

  res.json({ ok: true });
});

export default router;
