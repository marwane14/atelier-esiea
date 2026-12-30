import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  DEFAULT_ESIEA_SPRINT_START_DATE,
  addDaysIso,
  diffDaysIso,
  isValidIsoDate,
  type CalendarHorizon,
  type ProjectCounts,
  type ProjectDetail,
  type ProjectMember,
  type ProjectSummary,
  type RseData,
} from '@atelier/shared';
import { db, runInTransaction } from '../db';
import { requireAuth, requireProjectMember } from '../auth/middleware';
import { emitProjectEvent } from '../realtime';
import { createProjectWithTemplate, generateInviteCode } from '../services/projectTemplate';
import {
  exportProjectBundle,
  importProjectBundle,
  parseRseData,
  projectExportBundleSchema,
  rseConstraintSchema,
  rseKpiSchema,
} from '../services/projectBackup';
import linksRoutes from './links';
import tasksRoutes from './tasks';
import foldersRoutes from './folders';
import notesRoutes from './notes';
import boardsRoutes from './boards';
import decisionsRoutes from './decisions';
import aiLogsRoutes from './aiLogs';
import journalRoutes from './journal';

const router = Router();
router.use(requireAuth);

const isoDateSchema = z
  .string()
  .trim()
  .refine(isValidIsoDate, 'Date invalide (format attendu : AAAA-MM-JJ).');

const createProjectSchema = z.object({
  name: z.string().trim().min(2, 'Le nom du projet doit contenir au moins 2 caractères.').max(120),
  description: z.string().trim().max(1000).optional().default(''),
  templateType: z.enum(['standard', 'esiea_sprint']),
  calendarStartDate: isoDateSchema.optional(),
  calendarHorizon: z.enum(['week', 'month']).optional(),
});

const joinProjectSchema = z.object({
  inviteCode: z.string().trim().min(3, "Code d'invitation invalide.").max(120),
});

const updateProjectSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).optional(),
  rseEnabled: z.boolean().optional(),
  journalEnabled: z.boolean().optional(),
  calendarStartDate: isoDateSchema.optional(),
  calendarHorizon: z.enum(['week', 'month']).optional(),
  shiftTaskDates: z.boolean().optional(),
});

const updateRseSchema = z.object({
  problemStatement: z.string().max(4000).optional(),
  oddIds: z.array(z.number().int().min(1).max(17)).optional(),
  constraints: z
    .array(
      rseConstraintSchema.extend({
        id: z.string().trim().optional(),
        label: z.string().trim().min(1, 'Le libellé de la contrainte est requis.').max(160),
        details: z.string().max(1000).default(''),
      })
    )
    .optional(),
  kpis: z
    .array(
      rseKpiSchema.extend({
        id: z.string().trim().optional(),
        label: z.string().trim().min(1, 'Le libellé du KPI est requis.').max(160),
        target: z.string().max(160).default(''),
        current: z.string().max(240).default(''),
        unit: z.string().max(40).optional(),
      })
    )
    .optional(),
});

function getProjectMembers(projectId: string): ProjectMember[] {
  const rows = db
    .prepare(
      `SELECT u.id as user_id, u.display_name, u.avatar_color, u.initials, pm.role, pm.joined_at
       FROM project_members pm
       JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id = ?
       ORDER BY pm.role DESC, pm.joined_at ASC`
    )
    .all(projectId) as Array<{
    user_id: string;
    display_name: string;
    avatar_color: string;
    initials: string;
    role: 'owner' | 'member';
    joined_at: string;
  }>;

  return rows.map((r) => ({
    userId: r.user_id,
    displayName: r.display_name,
    avatarColor: r.avatar_color,
    initials: r.initials,
    role: r.role,
    joinedAt: r.joined_at,
  }));
}

function getProjectCounts(projectId: string): ProjectCounts {
  const row = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM project_members WHERE project_id = ?) AS members,
        (SELECT COUNT(*) FROM tasks WHERE project_id = ?) AS tasks_total,
        (SELECT COUNT(*) FROM tasks WHERE project_id = ? AND status = 'done') AS tasks_done,
        (SELECT COUNT(*) FROM tasks WHERE project_id = ? AND status = 'in_progress') AS tasks_in_progress,
        (SELECT COALESCE(SUM(planned_minutes), 0) FROM tasks WHERE project_id = ?) AS planned_minutes_total,
        (SELECT COALESCE(SUM(logged_minutes), 0) FROM tasks WHERE project_id = ?) AS logged_minutes_total,
        (SELECT COUNT(*) FROM folders WHERE project_id = ? AND scope = 'notes') AS note_folders,
        (SELECT COUNT(*) FROM notes WHERE project_id = ?) AS notes,
        (SELECT COUNT(*) FROM folders WHERE project_id = ? AND scope = 'boards') AS board_folders,
        (SELECT COUNT(*) FROM whiteboards WHERE project_id = ?) AS boards,
        (SELECT COUNT(*) FROM decision_logs WHERE project_id = ?) AS decisions,
        (SELECT COUNT(*) FROM ai_transparency_logs WHERE project_id = ?) AS ai_logs,
        (SELECT COUNT(*) FROM pinned_links WHERE project_id = ?) AS pinned_links`
    )
    .get(
      projectId,
      projectId,
      projectId,
      projectId,
      projectId,
      projectId,
      projectId,
      projectId,
      projectId,
      projectId,
      projectId,
      projectId,
      projectId
    ) as {
    members: number;
    tasks_total: number;
    tasks_done: number;
    tasks_in_progress: number;
    planned_minutes_total: number;
    logged_minutes_total: number;
    note_folders: number;
    notes: number;
    board_folders: number;
    boards: number;
    decisions: number;
    ai_logs: number;
    pinned_links: number;
  };

  return {
    members: Number(row.members),
    tasksTotal: Number(row.tasks_total),
    tasksDone: Number(row.tasks_done),
    tasksInProgress: Number(row.tasks_in_progress),
    plannedMinutesTotal: Number(row.planned_minutes_total),
    loggedMinutesTotal: Number(row.logged_minutes_total),
    noteFolders: Number(row.note_folders),
    notes: Number(row.notes),
    boardFolders: Number(row.board_folders),
    boards: Number(row.boards),
    decisions: Number(row.decisions),
    aiLogs: Number(row.ai_logs),
    pinnedLinks: Number(row.pinned_links),
  };
}

function getProjectDetail(projectId: string, role: 'owner' | 'member'): ProjectDetail | null {
  const row = db
    .prepare(
      `SELECT id, name, description, template_type, invite_code,
              rse_enabled, journal_enabled, calendar_start_date, calendar_horizon,
              rse_data_json, created_by, created_at
       FROM projects WHERE id = ?`
    )
    .get(projectId) as
    | {
        id: string;
        name: string;
        description: string;
        template_type: 'standard' | 'esiea_sprint';
        invite_code: string;
        rse_enabled: number;
        journal_enabled: number;
        calendar_start_date: string | null;
        calendar_horizon: CalendarHorizon | null;
        rse_data_json: string;
        created_by: string;
        created_at: string;
      }
    | undefined;

  if (!row) return null;

  return {
    id: row.id,
    name: row.name,
    description: row.description,
    templateType: row.template_type,
    inviteCode: row.invite_code,
    rseEnabled: row.rse_enabled === 1,
    journalEnabled: row.journal_enabled === 1,
    calendarStartDate:
      row.calendar_start_date && isValidIsoDate(row.calendar_start_date)
        ? row.calendar_start_date
        : DEFAULT_ESIEA_SPRINT_START_DATE,
    calendarHorizon: row.calendar_horizon === 'month' ? 'month' : 'week',
    rseData: parseRseData(row.rse_data_json),
    createdBy: row.created_by,
    createdAt: row.created_at,
    role,
    counts: getProjectCounts(row.id),
    members: getProjectMembers(row.id),
  };
}

function extractInviteCode(input: string): string {
  const trimmed = input.trim();
  const joinMatch = trimmed.match(/\/join\/([A-Za-z0-9-]+)/);
  if (joinMatch) return joinMatch[1].toUpperCase();
  return trimmed.toUpperCase();
}

router.get('/', (req, res) => {
  const rows = db
    .prepare(
      `SELECT p.id, p.name, p.description, p.template_type, p.invite_code,
              p.rse_enabled, p.journal_enabled, p.calendar_start_date, p.calendar_horizon,
              p.created_by, p.created_at, pm.role
       FROM projects p
       JOIN project_members pm ON pm.project_id = p.id
       WHERE pm.user_id = ?
       ORDER BY p.created_at DESC`
    )
    .all(req.user!.id) as Array<{
    id: string;
    name: string;
    description: string;
    template_type: 'standard' | 'esiea_sprint';
    invite_code: string;
    rse_enabled: number;
    journal_enabled: number;
    calendar_start_date: string | null;
    calendar_horizon: CalendarHorizon | null;
    created_by: string;
    created_at: string;
    role: 'owner' | 'member';
  }>;

  const projects: ProjectSummary[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    templateType: row.template_type,
    inviteCode: row.invite_code,
    rseEnabled: row.rse_enabled === 1,
    journalEnabled: row.journal_enabled === 1,
    calendarStartDate:
      row.calendar_start_date && isValidIsoDate(row.calendar_start_date)
        ? row.calendar_start_date
        : DEFAULT_ESIEA_SPRINT_START_DATE,
    calendarHorizon: row.calendar_horizon === 'month' ? 'month' : 'week',
    createdBy: row.created_by,
    createdAt: row.created_at,
    role: row.role,
    counts: getProjectCounts(row.id),
    members: getProjectMembers(row.id),
  }));

  res.json({ projects });
});

router.post('/', (req, res) => {
  const parsed = createProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const projectId = createProjectWithTemplate({
    name: parsed.data.name,
    description: parsed.data.description,
    templateType: parsed.data.templateType,
    ownerUserId: req.user!.id,
    calendarStartDate: parsed.data.calendarStartDate,
    calendarHorizon: parsed.data.calendarHorizon,
  });

  const project = getProjectDetail(projectId, 'owner');
  res.status(201).json({ project });
});

router.post('/join', (req, res) => {
  const parsed = joinProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Code invalide.' });
    return;
  }

  const code = extractInviteCode(parsed.data.inviteCode);
  const projectRow = db
    .prepare('SELECT id FROM projects WHERE invite_code = ?')
    .get(code) as { id: string } | undefined;

  if (!projectRow) {
    res.status(404).json({ error: "Aucun projet ne correspond à ce code d'invitation." });
    return;
  }

  const existing = db
    .prepare('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?')
    .get(projectRow.id, req.user!.id) as { role: 'owner' | 'member' } | undefined;

  let role: 'owner' | 'member' = 'member';
  if (existing) {
    role = existing.role;
  } else {
    db.prepare(
      `INSERT INTO project_members (project_id, user_id, role, joined_at)
       VALUES (?, ?, 'member', ?)`
    ).run(projectRow.id, req.user!.id, new Date().toISOString());
    emitProjectEvent(projectRow.id, 'project:updated', {
      actorUserId: req.user!.id,
      reason: 'member_joined',
    });
  }

  const project = getProjectDetail(projectRow.id, role);
  res.json({ project, alreadyMember: Boolean(existing) });
});

router.post('/import-json', (req, res) => {
  const parsed = projectExportBundleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Format de sauvegarde JSON invalide ou version non prise en charge.",
    });
    return;
  }

  const newProjectId = importProjectBundle(parsed.data, req.user!.id);
  const project = getProjectDetail(newProjectId, 'owner');
  res.status(201).json({ project });
});

router.get('/:projectId', requireProjectMember, (req, res) => {
  const project = getProjectDetail(req.params.projectId, req.projectRole!);
  if (!project) {
    res.status(404).json({ error: 'Projet introuvable.' });
    return;
  }
  res.json({ project });
});

router.patch('/:projectId', requireProjectMember, (req, res) => {
  const parsed = updateProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const current = db
    .prepare(
      `SELECT name, description, rse_enabled, journal_enabled, calendar_start_date, calendar_horizon
       FROM projects WHERE id = ?`
    )
    .get(req.params.projectId) as
    | {
        name: string;
        description: string;
        rse_enabled: number;
        journal_enabled: number;
        calendar_start_date: string | null;
        calendar_horizon: CalendarHorizon | null;
      }
    | undefined;

  if (!current) {
    res.status(404).json({ error: 'Projet introuvable.' });
    return;
  }

  const currentStartDate =
    current.calendar_start_date && isValidIsoDate(current.calendar_start_date)
      ? current.calendar_start_date
      : DEFAULT_ESIEA_SPRINT_START_DATE;
  const currentHorizon: CalendarHorizon =
    current.calendar_horizon === 'month' ? 'month' : 'week';

  const nextName = parsed.data.name ?? current.name;
  const nextDescription = parsed.data.description ?? current.description;
  const nextRse =
    parsed.data.rseEnabled === undefined ? current.rse_enabled : parsed.data.rseEnabled ? 1 : 0;
  const nextJournal =
    parsed.data.journalEnabled === undefined
      ? current.journal_enabled
      : parsed.data.journalEnabled
        ? 1
        : 0;
  const nextStartDate = parsed.data.calendarStartDate ?? currentStartDate;
  const nextHorizon = parsed.data.calendarHorizon ?? currentHorizon;
  const shouldShiftTasks =
    Boolean(parsed.data.shiftTaskDates) && nextStartDate !== currentStartDate;

  runInTransaction(() => {
    db.prepare(
      `UPDATE projects
       SET name = ?, description = ?, rse_enabled = ?, journal_enabled = ?,
           calendar_start_date = ?, calendar_horizon = ?
       WHERE id = ?`
    ).run(
      nextName,
      nextDescription,
      nextRse,
      nextJournal,
      nextStartDate,
      nextHorizon,
      req.params.projectId
    );

    if (shouldShiftTasks) {
      const deltaDays = diffDaysIso(nextStartDate, currentStartDate);
      const taskRows = db
        .prepare('SELECT id, day_index, task_date FROM tasks WHERE project_id = ?')
        .all(req.params.projectId) as Array<{
        id: string;
        day_index: number;
        task_date: string | null;
      }>;
      const updateTask = db.prepare(
        'UPDATE tasks SET task_date = ?, updated_at = ? WHERE id = ?'
      );
      const now = new Date().toISOString();
      for (const task of taskRows) {
        const baseDate =
          task.task_date && isValidIsoDate(task.task_date)
            ? task.task_date
            : addDaysIso(currentStartDate, Math.max(0, Number(task.day_index) - 1));
        updateTask.run(addDaysIso(baseDate, deltaDays), now, task.id);
      }
    }
  });

  const project = getProjectDetail(req.params.projectId, req.projectRole!);
  emitProjectEvent(req.params.projectId, 'project:updated', {
    actorUserId: req.user!.id,
    reason: 'settings',
  });
  if (shouldShiftTasks) {
    emitProjectEvent(req.params.projectId, 'tasks:updated', {
      actorUserId: req.user!.id,
      reason: 'calendar_shifted',
    });
  }
  res.json({ project });
});

router.patch('/:projectId/rse', requireProjectMember, (req, res) => {
  const parsed = updateRseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données RSE invalides.' });
    return;
  }

  const currentRow = db
    .prepare('SELECT rse_data_json FROM projects WHERE id = ?')
    .get(req.params.projectId) as { rse_data_json: string } | undefined;

  if (!currentRow) {
    res.status(404).json({ error: 'Projet introuvable.' });
    return;
  }

  const currentRse = parseRseData(currentRow.rse_data_json);
  const nextRseData: RseData = {
    problemStatement:
      parsed.data.problemStatement !== undefined
        ? parsed.data.problemStatement
        : currentRse.problemStatement,
    oddIds:
      parsed.data.oddIds !== undefined
        ? Array.from(new Set(parsed.data.oddIds)).sort((a, b) => a - b)
        : currentRse.oddIds,
    constraints:
      parsed.data.constraints !== undefined
        ? parsed.data.constraints.map((c) => ({
            id: c.id && c.id.length > 0 ? c.id : crypto.randomUUID(),
            category: c.category,
            label: c.label,
            details: c.details,
            status: c.status,
          }))
        : currentRse.constraints,
    kpis:
      parsed.data.kpis !== undefined
        ? parsed.data.kpis.map((k) => ({
            id: k.id && k.id.length > 0 ? k.id : crypto.randomUUID(),
            label: k.label,
            target: k.target,
            current: k.current,
            unit: k.unit?.trim() || undefined,
          }))
        : currentRse.kpis,
  };

  db.prepare('UPDATE projects SET rse_data_json = ? WHERE id = ?').run(
    JSON.stringify(nextRseData),
    req.params.projectId
  );

  const project = getProjectDetail(req.params.projectId, req.projectRole!);
  emitProjectEvent(req.params.projectId, 'project:updated', {
    actorUserId: req.user!.id,
    reason: 'rse',
  });

  res.json({ rseData: nextRseData, project });
});

router.delete('/:projectId', requireProjectMember, (req, res) => {
  if (req.projectRole !== 'owner') {
    res.status(403).json({ error: 'Seul le créateur du projet peut le supprimer.' });
    return;
  }

  db.prepare('DELETE FROM projects WHERE id = ?').run(req.params.projectId);
  res.json({ ok: true });
});

router.post('/:projectId/regenerate-invite', requireProjectMember, (req, res) => {
  if (req.projectRole !== 'owner') {
    res.status(403).json({ error: 'Seul le créateur du projet peut régénérer le code.' });
    return;
  }

  const row = db
    .prepare('SELECT template_type FROM projects WHERE id = ?')
    .get(req.params.projectId) as { template_type: 'standard' | 'esiea_sprint' } | undefined;

  if (!row) {
    res.status(404).json({ error: 'Projet introuvable.' });
    return;
  }

  const newCode = generateInviteCode(row.template_type === 'esiea_sprint' ? 'ESIEA' : 'ATEL');
  db.prepare('UPDATE projects SET invite_code = ? WHERE id = ?').run(newCode, req.params.projectId);

  emitProjectEvent(req.params.projectId, 'project:updated', {
    actorUserId: req.user!.id,
    reason: 'invite_regenerated',
  });

  res.json({ inviteCode: newCode });
});

router.use('/:projectId/links', linksRoutes);
router.use('/:projectId/tasks', tasksRoutes);
router.use('/:projectId/folders', foldersRoutes);
router.use('/:projectId/notes', notesRoutes);
router.use('/:projectId/boards', boardsRoutes);
router.use('/:projectId/decisions', decisionsRoutes);
router.use('/:projectId/ai-logs', aiLogsRoutes);
router.use('/:projectId/journal', journalRoutes);

router.get('/:projectId/export-json', requireProjectMember, (req, res) => {
  const bundle = exportProjectBundle(req.params.projectId);
  if (!bundle) {
    res.status(404).json({ error: 'Projet introuvable.' });
    return;
  }

  const slug = bundle.project.name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || 'projet';
  const datePart = new Date().toISOString().slice(0, 10);

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="atelier-${slug}-${datePart}.json"`
  );
  res.send(JSON.stringify(bundle, null, 2));
});

export default router;
