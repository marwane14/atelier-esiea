import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { AiOutcome, AiTransparencyLog } from '@atelier/shared';
import { db } from '../db';
import { requireProjectMember } from '../auth/middleware';
import { emitProjectEvent } from '../realtime';

type ProjectParams = { projectId: string };
type AiLogParams = { projectId: string; logId: string };

const router = Router({ mergeParams: true });
router.use(requireProjectMember);

const aiOutcomeEnum = z.enum(['kept', 'modified', 'rejected']);

const createAiLogSchema = z.object({
  stepLabel: z.string().trim().max(120).optional().default(''),
  entryDate: z.string().trim().min(1).max(40).optional(),
  memberId: z.string().trim().min(1).nullable().optional(),
  promptText: z
    .string()
    .trim()
    .min(1, 'Le prompt exact utilisé est requis.')
    .max(15000, 'Le prompt ne doit pas dépasser 15 000 caractères.'),
  aiFeedback: z
    .string()
    .trim()
    .max(15000, "Le retour de l'IA ne doit pas dépasser 15 000 caractères.")
    .optional()
    .default(''),
  teamOutcome: aiOutcomeEnum.optional().default('modified'),
  teamDecisionNote: z.string().trim().max(4000).optional().default(''),
});

const updateAiLogSchema = z.object({
  stepLabel: z.string().trim().max(120).optional(),
  entryDate: z.string().trim().min(1).max(40).optional(),
  memberId: z.string().trim().min(1).nullable().optional(),
  promptText: z
    .string()
    .trim()
    .min(1, 'Le prompt exact utilisé est requis.')
    .max(15000, 'Le prompt ne doit pas dépasser 15 000 caractères.')
    .optional(),
  aiFeedback: z
    .string()
    .trim()
    .max(15000, "Le retour de l'IA ne doit pas dépasser 15 000 caractères.")
    .optional(),
  teamOutcome: aiOutcomeEnum.optional(),
  teamDecisionNote: z.string().trim().max(4000).optional(),
});

interface AiLogRow {
  id: string;
  project_id: string;
  step_label: string;
  entry_date: string;
  member_id: string | null;
  member_name: string | null;
  prompt_text: string;
  ai_feedback: string;
  team_outcome: AiOutcome;
  team_decision_note: string;
  created_at: string;
  updated_at: string;
}

function mapAiLogRow(row: AiLogRow): AiTransparencyLog {
  return {
    id: row.id,
    projectId: row.project_id,
    stepLabel: row.step_label,
    entryDate: row.entry_date,
    memberId: row.member_id,
    memberName: row.member_name,
    promptText: row.prompt_text,
    aiFeedback: row.ai_feedback,
    teamOutcome: row.team_outcome,
    teamDecisionNote: row.team_decision_note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function isProjectMember(projectId: string, userId: string): boolean {
  const row = db
    .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
    .get(projectId, userId);
  return Boolean(row);
}

function getAiLogById(projectId: string, logId: string): AiTransparencyLog | null {
  const row = db
    .prepare(
      `SELECT a.id, a.project_id, a.step_label, a.entry_date, a.member_id,
              u.display_name AS member_name, a.prompt_text, a.ai_feedback,
              a.team_outcome, a.team_decision_note, a.created_at, a.updated_at
       FROM ai_transparency_logs a
       LEFT JOIN users u ON u.id = a.member_id
       WHERE a.id = ? AND a.project_id = ?`
    )
    .get(logId, projectId) as AiLogRow | undefined;

  return row ? mapAiLogRow(row) : null;
}

router.get<ProjectParams>('/', (req, res) => {
  const conditions: string[] = ['a.project_id = ?'];
  const params: string[] = [req.params.projectId];

  const stepLabel = typeof req.query.stepLabel === 'string' ? req.query.stepLabel.trim() : '';
  if (stepLabel.length > 0) {
    conditions.push('a.step_label = ?');
    params.push(stepLabel);
  }

  const memberId = typeof req.query.memberId === 'string' ? req.query.memberId.trim() : '';
  if (memberId === 'unassigned') {
    conditions.push('a.member_id IS NULL');
  } else if (memberId.length > 0) {
    conditions.push('a.member_id = ?');
    params.push(memberId);
  }

  const teamOutcome =
    typeof req.query.teamOutcome === 'string' ? req.query.teamOutcome.trim() : '';
  if (teamOutcome === 'kept' || teamOutcome === 'modified' || teamOutcome === 'rejected') {
    conditions.push('a.team_outcome = ?');
    params.push(teamOutcome);
  }

  const rows = db
    .prepare(
      `SELECT a.id, a.project_id, a.step_label, a.entry_date, a.member_id,
              u.display_name AS member_name, a.prompt_text, a.ai_feedback,
              a.team_outcome, a.team_decision_note, a.created_at, a.updated_at
       FROM ai_transparency_logs a
       LEFT JOIN users u ON u.id = a.member_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY a.entry_date ASC, a.created_at ASC`
    )
    .all(...params) as unknown as AiLogRow[];

  res.json({ aiLogs: rows.map(mapAiLogRow) });
});

router.post<ProjectParams>('/', (req, res) => {
  const parsed = createAiLogSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const memberId = parsed.data.memberId === undefined ? req.user!.id : parsed.data.memberId;
  if (memberId !== null && !isProjectMember(req.params.projectId, memberId)) {
    res.status(400).json({ error: "Le membre sélectionné n'appartient pas à ce projet." });
    return;
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const entryDate = parsed.data.entryDate ?? now.slice(0, 10);

  db.prepare(
    `INSERT INTO ai_transparency_logs (
      id, project_id, step_label, entry_date, member_id, prompt_text,
      ai_feedback, team_outcome, team_decision_note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    req.params.projectId,
    parsed.data.stepLabel,
    entryDate,
    memberId,
    parsed.data.promptText,
    parsed.data.aiFeedback,
    parsed.data.teamOutcome,
    parsed.data.teamDecisionNote,
    now,
    now
  );

  const aiLog = getAiLogById(req.params.projectId, id)!;

  emitProjectEvent(req.params.projectId, 'aiLogs:updated', {
    actorUserId: req.user!.id,
    reason: 'created',
  });

  res.status(201).json({ aiLog });
});

router.patch<AiLogParams>('/:logId', (req, res) => {
  const parsed = updateAiLogSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const current = db
    .prepare(
      `SELECT id, project_id, step_label, entry_date, member_id, prompt_text,
              ai_feedback, team_outcome, team_decision_note, created_at, updated_at
       FROM ai_transparency_logs
       WHERE id = ? AND project_id = ?`
    )
    .get(req.params.logId, req.params.projectId) as Omit<AiLogRow, 'member_name'> | undefined;

  if (!current) {
    res.status(404).json({ error: 'Entrée de transparence IA introuvable.' });
    return;
  }

  const nextMemberId =
    parsed.data.memberId === undefined ? current.member_id : parsed.data.memberId;
  if (nextMemberId !== null && !isProjectMember(req.params.projectId, nextMemberId)) {
    res.status(400).json({ error: "Le membre sélectionné n'appartient pas à ce projet." });
    return;
  }

  const now = new Date().toISOString();

  db.prepare(
    `UPDATE ai_transparency_logs
     SET step_label = ?, entry_date = ?, member_id = ?, prompt_text = ?,
         ai_feedback = ?, team_outcome = ?, team_decision_note = ?, updated_at = ?
     WHERE id = ? AND project_id = ?`
  ).run(
    parsed.data.stepLabel ?? current.step_label,
    parsed.data.entryDate ?? current.entry_date,
    nextMemberId,
    parsed.data.promptText ?? current.prompt_text,
    parsed.data.aiFeedback ?? current.ai_feedback,
    parsed.data.teamOutcome ?? current.team_outcome,
    parsed.data.teamDecisionNote ?? current.team_decision_note,
    now,
    req.params.logId,
    req.params.projectId
  );

  const aiLog = getAiLogById(req.params.projectId, req.params.logId)!;

  emitProjectEvent(req.params.projectId, 'aiLogs:updated', {
    actorUserId: req.user!.id,
    reason: 'updated',
  });

  res.json({ aiLog });
});

router.delete<AiLogParams>('/:logId', (req, res) => {
  const result = db
    .prepare('DELETE FROM ai_transparency_logs WHERE id = ? AND project_id = ?')
    .run(req.params.logId, req.params.projectId);

  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Entrée de transparence IA introuvable.' });
    return;
  }

  emitProjectEvent(req.params.projectId, 'aiLogs:updated', {
    actorUserId: req.user!.id,
    reason: 'deleted',
  });

  res.json({ ok: true });
});

export default router;
