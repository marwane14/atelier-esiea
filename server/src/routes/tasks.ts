import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  DEFAULT_ESIEA_SPRINT_START_DATE,
  addDaysIso,
  diffDaysIso,
  formatFrenchDayLabel,
  isValidIsoDate,
  type Task,
  type TaskStatus,
  type TimeEntry,
} from '@atelier/shared';
import { db, runInTransaction } from '../db';
import { requireProjectMember } from '../auth/middleware';
import { emitProjectEvent } from '../realtime';

type ProjectParams = { projectId: string };
type TaskParams = { projectId: string; taskId: string };

const router = Router({ mergeParams: true });
router.use(requireProjectMember);

const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;
const isoDateSchema = z
  .string()
  .trim()
  .refine(isValidIsoDate, 'Date invalide (format attendu : AAAA-MM-JJ).');

const createTaskSchema = z.object({
  title: z.string().trim().min(1, 'Le titre est requis.').max(160),
  description: z.string().trim().max(2000).optional().default(''),
  dayIndex: z.number().int().min(1).max(365).optional(),
  dayLabel: z.string().trim().min(1).max(80).optional(),
  taskDate: isoDateSchema.optional(),
  startTime: z.string().regex(timeRegex, 'Heure de début invalide (HH:MM).').optional().default('09:00'),
  endTime: z.string().regex(timeRegex, 'Heure de fin invalide (HH:MM).').optional().default('10:00'),
  status: z.enum(['todo', 'in_progress', 'done']).optional().default('todo'),
  plannedMinutes: z.number().int().min(0).max(1440).optional(),
  assigneeIds: z.array(z.string().min(1)).optional().default([]),
});

const updateTaskSchema = z.object({
  title: z.string().trim().min(1, 'Le titre est requis.').max(160).optional(),
  description: z.string().trim().max(2000).optional(),
  dayIndex: z.number().int().min(1).max(365).optional(),
  dayLabel: z.string().trim().min(1).max(80).optional(),
  taskDate: isoDateSchema.optional(),
  startTime: z.string().regex(timeRegex, 'Heure de début invalide (HH:MM).').optional(),
  endTime: z.string().regex(timeRegex, 'Heure de fin invalide (HH:MM).').optional(),
  status: z.enum(['todo', 'in_progress', 'done']).optional(),
  plannedMinutes: z.number().int().min(0).max(1440).optional(),
  position: z.number().int().min(0).optional(),
  assigneeIds: z.array(z.string().min(1)).optional(),
});

const stopTimerSchema = z.object({
  entryId: z.string().min(1).optional(),
});

const manualTimeEntrySchema = z.object({
  durationMinutes: z
    .number()
    .int()
    .min(1, 'La durée doit être d’au moins 1 minute.')
    .max(1440, 'La durée maximale par saisie est de 24 heures.'),
});

interface TaskRow {
  id: string;
  project_id: string;
  day_index: number;
  day_label: string;
  task_date: string | null;
  start_time: string;
  end_time: string;
  title: string;
  description: string;
  status: TaskStatus;
  planned_minutes: number;
  logged_minutes: number;
  position: number;
  updated_at: string;
}

function getProjectCalendarStartDate(projectId: string): string {
  const row = db
    .prepare('SELECT calendar_start_date FROM projects WHERE id = ?')
    .get(projectId) as { calendar_start_date: string | null } | undefined;
  return row?.calendar_start_date && isValidIsoDate(row.calendar_start_date)
    ? row.calendar_start_date
    : DEFAULT_ESIEA_SPRINT_START_DATE;
}

interface TimeEntryRow {
  id: string;
  task_id: string;
  user_id: string | null;
  started_at: string;
  ended_at: string | null;
  duration_minutes: number;
}

function mapTimeEntryRow(row: TimeEntryRow): TimeEntry {
  return {
    id: row.id,
    taskId: row.task_id,
    userId: row.user_id,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    durationMinutes: Number(row.duration_minutes),
  };
}

function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function getProjectMemberIdSet(projectId: string): Set<string> {
  const rows = db
    .prepare('SELECT user_id FROM project_members WHERE project_id = ?')
    .all(projectId) as Array<{ user_id: string }>;
  return new Set(rows.map((r) => r.user_id));
}

function validateAndDedupeAssignees(projectId: string, assigneeIds: string[]): string[] | null {
  const unique = Array.from(new Set(assigneeIds));
  if (unique.length === 0) return [];
  const memberIds = getProjectMemberIdSet(projectId);
  for (const id of unique) {
    if (!memberIds.has(id)) {
      return null;
    }
  }
  return unique;
}

function hydrateTasks(projectId: string, taskIdFilter?: string): Task[] {
  const projectStartDate = getProjectCalendarStartDate(projectId);
  const taskRows = taskIdFilter
    ? (db
        .prepare(
          `SELECT id, project_id, day_index, day_label, task_date, start_time, end_time,
                  title, description, status, planned_minutes, logged_minutes,
                  position, updated_at
           FROM tasks
           WHERE project_id = ? AND id = ?`
        )
        .all(projectId, taskIdFilter) as unknown as TaskRow[])
    : (db
        .prepare(
          `SELECT id, project_id, day_index, day_label, task_date, start_time, end_time,
                  title, description, status, planned_minutes, logged_minutes,
                  position, updated_at
           FROM tasks
           WHERE project_id = ?
           ORDER BY COALESCE(task_date, ''), day_index ASC, start_time ASC, position ASC`
        )
        .all(projectId) as unknown as TaskRow[]);

  if (taskRows.length === 0) return [];

  const assigneeRows = taskIdFilter
    ? (db
        .prepare(
          `SELECT ta.task_id, ta.user_id
           FROM task_assignees ta
           JOIN tasks t ON t.id = ta.task_id
           WHERE t.project_id = ? AND ta.task_id = ?`
        )
        .all(projectId, taskIdFilter) as Array<{ task_id: string; user_id: string }>)
    : (db
        .prepare(
          `SELECT ta.task_id, ta.user_id
           FROM task_assignees ta
           JOIN tasks t ON t.id = ta.task_id
           WHERE t.project_id = ?`
        )
        .all(projectId) as Array<{ task_id: string; user_id: string }>);

  const assigneesByTask = new Map<string, string[]>();
  for (const row of assigneeRows) {
    const list = assigneesByTask.get(row.task_id) ?? [];
    list.push(row.user_id);
    assigneesByTask.set(row.task_id, list);
  }

  const activeTimerRows = taskIdFilter
    ? (db
        .prepare(
          `SELECT te.id, te.task_id, te.user_id, te.started_at, te.ended_at, te.duration_minutes
           FROM time_entries te
           JOIN tasks t ON t.id = te.task_id
           WHERE t.project_id = ? AND te.task_id = ? AND te.ended_at IS NULL
           ORDER BY te.started_at ASC`
        )
        .all(projectId, taskIdFilter) as unknown as TimeEntryRow[])
    : (db
        .prepare(
          `SELECT te.id, te.task_id, te.user_id, te.started_at, te.ended_at, te.duration_minutes
           FROM time_entries te
           JOIN tasks t ON t.id = te.task_id
           WHERE t.project_id = ? AND te.ended_at IS NULL
           ORDER BY te.started_at ASC`
        )
        .all(projectId) as unknown as TimeEntryRow[]);

  const timersByTask = new Map<string, TimeEntry[]>();
  for (const row of activeTimerRows) {
    const list = timersByTask.get(row.task_id) ?? [];
    list.push(mapTimeEntryRow(row));
    timersByTask.set(row.task_id, list);
  }

  return taskRows.map((row) => ({
    id: row.id,
    projectId: row.project_id,
    dayIndex: Number(row.day_index),
    dayLabel: row.day_label,
    taskDate:
      row.task_date && isValidIsoDate(row.task_date)
        ? row.task_date
        : addDaysIso(projectStartDate, Math.max(0, Number(row.day_index) - 1)),
    startTime: row.start_time,
    endTime: row.end_time,
    title: row.title,
    description: row.description,
    status: row.status,
    plannedMinutes: Number(row.planned_minutes),
    loggedMinutes: Number(row.logged_minutes),
    position: Number(row.position),
    assigneeIds: assigneesByTask.get(row.id) ?? [],
    activeTimers: timersByTask.get(row.id) ?? [],
    updatedAt: row.updated_at,
  }));
}

function computeTasksSummary(tasks: Task[]) {
  let done = 0;
  let inProgress = 0;
  let todo = 0;
  let plannedMinutesTotal = 0;
  let loggedMinutesTotal = 0;
  let activeTimersCount = 0;

  for (const task of tasks) {
    if (task.status === 'done') done += 1;
    else if (task.status === 'in_progress') inProgress += 1;
    else todo += 1;

    plannedMinutesTotal += task.plannedMinutes;
    loggedMinutesTotal += task.loggedMinutes;
    activeTimersCount += task.activeTimers?.length ?? 0;
  }

  return {
    total: tasks.length,
    done,
    inProgress,
    todo,
    plannedMinutesTotal,
    loggedMinutesTotal,
    activeTimersCount,
  };
}

function stopEntryInTransaction(entry: TimeEntryRow, nowIso: string, nowMs: number): TimeEntry {
  const startedMs = Date.parse(entry.started_at);
  const elapsedMinutes = Number.isFinite(startedMs)
    ? Math.max(1, Math.round((nowMs - startedMs) / 60000))
    : 1;

  db.prepare(
    `UPDATE time_entries
     SET ended_at = ?, duration_minutes = ?
     WHERE id = ?`
  ).run(nowIso, elapsedMinutes, entry.id);

  db.prepare(
    `UPDATE tasks
     SET logged_minutes = logged_minutes + ?, updated_at = ?
     WHERE id = ?`
  ).run(elapsedMinutes, nowIso, entry.task_id);

  return {
    id: entry.id,
    taskId: entry.task_id,
    userId: entry.user_id,
    startedAt: entry.started_at,
    endedAt: nowIso,
    durationMinutes: elapsedMinutes,
  };
}

router.get<ProjectParams>('/', (req, res) => {
  const allTasks = hydrateTasks(req.params.projectId);
  let filtered = allTasks;

  const statusParam = typeof req.query.status === 'string' ? req.query.status : '';
  if (statusParam === 'todo' || statusParam === 'in_progress' || statusParam === 'done') {
    filtered = filtered.filter((t) => t.status === statusParam);
  }

  const dayIndexParam =
    typeof req.query.dayIndex === 'string' ? Number(req.query.dayIndex) : Number.NaN;
  if (Number.isInteger(dayIndexParam) && dayIndexParam >= 1) {
    filtered = filtered.filter((t) => t.dayIndex === dayIndexParam);
  }

  const assigneeParam = typeof req.query.assigneeId === 'string' ? req.query.assigneeId : '';
  if (assigneeParam === 'unassigned') {
    filtered = filtered.filter((t) => t.assigneeIds.length === 0);
  } else if (assigneeParam.length > 0) {
    filtered = filtered.filter((t) => t.assigneeIds.includes(assigneeParam));
  }

  const fromParam = typeof req.query.from === 'string' ? req.query.from : '';
  if (fromParam && isValidIsoDate(fromParam)) {
    filtered = filtered.filter((t) => t.taskDate >= fromParam);
  }

  const toParam = typeof req.query.to === 'string' ? req.query.to : '';
  if (toParam && isValidIsoDate(toParam)) {
    filtered = filtered.filter((t) => t.taskDate <= toParam);
  }

  res.json({
    tasks: filtered,
    summary: computeTasksSummary(allTasks),
  });
});

router.post<ProjectParams>('/', (req, res) => {
  const parsed = createTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const validAssignees = validateAndDedupeAssignees(
    req.params.projectId,
    parsed.data.assigneeIds
  );
  if (validAssignees === null) {
    res.status(400).json({ error: "Un des membres assignés n'appartient pas à ce projet." });
    return;
  }

  const projectStartDate = getProjectCalendarStartDate(req.params.projectId);
  let dayIndex: number;
  let taskDate: string;
  let dayLabel: string;

  if (parsed.data.taskDate) {
    taskDate = parsed.data.taskDate;
    dayIndex =
      parsed.data.dayIndex !== undefined
        ? parsed.data.dayIndex
        : Math.max(1, diffDaysIso(taskDate, projectStartDate) + 1);
    dayLabel = parsed.data.dayLabel ?? formatFrenchDayLabel(taskDate);
  } else {
    dayIndex = parsed.data.dayIndex ?? 1;
    taskDate = addDaysIso(projectStartDate, Math.max(0, dayIndex - 1));
    dayLabel = parsed.data.dayLabel ?? `Jour ${dayIndex}`;
  }

  const diffMinutes =
    parseTimeToMinutes(parsed.data.endTime) - parseTimeToMinutes(parsed.data.startTime);
  const plannedMinutes =
    parsed.data.plannedMinutes !== undefined
      ? parsed.data.plannedMinutes
      : diffMinutes > 0
        ? diffMinutes
        : 60;

  const taskId = crypto.randomUUID();
  const now = new Date().toISOString();

  runInTransaction(() => {
    const maxRow = db
      .prepare(
        `SELECT COALESCE(MAX(position), -1) AS max_pos
         FROM tasks
         WHERE project_id = ? AND day_index = ?`
      )
      .get(req.params.projectId, dayIndex) as { max_pos: number };
    const nextPosition = Number(maxRow.max_pos) + 1;

    db.prepare(
      `INSERT INTO tasks (
        id, project_id, day_index, day_label, task_date, start_time, end_time,
        title, description, status, planned_minutes, logged_minutes, position, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(
      taskId,
      req.params.projectId,
      dayIndex,
      dayLabel,
      taskDate,
      parsed.data.startTime,
      parsed.data.endTime,
      parsed.data.title,
      parsed.data.description,
      parsed.data.status,
      plannedMinutes,
      nextPosition,
      now
    );

    const insertAssignee = db.prepare(
      'INSERT INTO task_assignees (task_id, user_id) VALUES (?, ?)'
    );
    for (const userId of validAssignees) {
      insertAssignee.run(taskId, userId);
    }
  });

  const [task] = hydrateTasks(req.params.projectId, taskId);

  emitProjectEvent(req.params.projectId, 'tasks:updated', {
    actorUserId: req.user!.id,
    reason: 'created',
  });

  res.status(201).json({ task });
});

router.patch<TaskParams>('/:taskId', (req, res) => {
  const parsed = updateTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const current = db
    .prepare(
      `SELECT id, project_id, day_index, day_label, task_date, start_time, end_time,
              title, description, status, planned_minutes, logged_minutes,
              position, updated_at
       FROM tasks
       WHERE id = ? AND project_id = ?`
    )
    .get(req.params.taskId, req.params.projectId) as TaskRow | undefined;

  if (!current) {
    res.status(404).json({ error: 'Tâche introuvable.' });
    return;
  }

  let validAssignees: string[] | undefined;
  if (parsed.data.assigneeIds !== undefined) {
    const validated = validateAndDedupeAssignees(req.params.projectId, parsed.data.assigneeIds);
    if (validated === null) {
      res.status(400).json({ error: "Un des membres assignés n'appartient pas à ce projet." });
      return;
    }
    validAssignees = validated;
  }

  const projectStartDate = getProjectCalendarStartDate(req.params.projectId);
  const currentTaskDate =
    current.task_date && isValidIsoDate(current.task_date)
      ? current.task_date
      : addDaysIso(projectStartDate, Math.max(0, Number(current.day_index) - 1));

  let nextDayIndex = current.day_index;
  let nextTaskDate = currentTaskDate;
  if (parsed.data.taskDate !== undefined && parsed.data.dayIndex !== undefined) {
    nextTaskDate = parsed.data.taskDate;
    nextDayIndex = parsed.data.dayIndex;
  } else if (parsed.data.taskDate !== undefined) {
    nextTaskDate = parsed.data.taskDate;
    if (parsed.data.taskDate !== currentTaskDate) {
      nextDayIndex = Math.max(1, diffDaysIso(parsed.data.taskDate, projectStartDate) + 1);
    }
  } else if (parsed.data.dayIndex !== undefined) {
    nextDayIndex = parsed.data.dayIndex;
    if (parsed.data.dayIndex !== current.day_index) {
      nextTaskDate = addDaysIso(projectStartDate, Math.max(0, parsed.data.dayIndex - 1));
    }
  }

  const nextDayLabel = parsed.data.dayLabel ?? current.day_label;
  const nextStartTime = parsed.data.startTime ?? current.start_time;
  const nextEndTime = parsed.data.endTime ?? current.end_time;
  const nextTitle = parsed.data.title ?? current.title;
  const nextDescription = parsed.data.description ?? current.description;
  const nextStatus = parsed.data.status ?? current.status;
  const nextPlannedMinutes = parsed.data.plannedMinutes ?? current.planned_minutes;
  const nextPosition = parsed.data.position ?? current.position;
  const now = new Date().toISOString();

  runInTransaction(() => {
    db.prepare(
      `UPDATE tasks
       SET day_index = ?, day_label = ?, task_date = ?, start_time = ?, end_time = ?,
           title = ?, description = ?, status = ?, planned_minutes = ?,
           position = ?, updated_at = ?
       WHERE id = ? AND project_id = ?`
    ).run(
      nextDayIndex,
      nextDayLabel,
      nextTaskDate,
      nextStartTime,
      nextEndTime,
      nextTitle,
      nextDescription,
      nextStatus,
      nextPlannedMinutes,
      nextPosition,
      now,
      req.params.taskId,
      req.params.projectId
    );

    if (validAssignees !== undefined) {
      db.prepare('DELETE FROM task_assignees WHERE task_id = ?').run(req.params.taskId);
      const insertAssignee = db.prepare(
        'INSERT INTO task_assignees (task_id, user_id) VALUES (?, ?)'
      );
      for (const userId of validAssignees) {
        insertAssignee.run(req.params.taskId, userId);
      }
    }
  });

  const [task] = hydrateTasks(req.params.projectId, req.params.taskId);

  emitProjectEvent(req.params.projectId, 'tasks:updated', {
    actorUserId: req.user!.id,
    reason: 'updated',
  });

  res.json({ task });
});

router.delete<TaskParams>('/:taskId', (req, res) => {
  const result = db
    .prepare('DELETE FROM tasks WHERE id = ? AND project_id = ?')
    .run(req.params.taskId, req.params.projectId);

  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Tâche introuvable.' });
    return;
  }

  emitProjectEvent(req.params.projectId, 'tasks:updated', {
    actorUserId: req.user!.id,
    reason: 'deleted',
  });

  res.json({ ok: true });
});

router.post<TaskParams>('/:taskId/timer/start', (req, res) => {
  const taskRow = db
    .prepare('SELECT id, status FROM tasks WHERE id = ? AND project_id = ?')
    .get(req.params.taskId, req.params.projectId) as
    | { id: string; status: TaskStatus }
    | undefined;

  if (!taskRow) {
    res.status(404).json({ error: 'Tâche introuvable.' });
    return;
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const stoppedTaskIds: string[] = [];
  let activeEntry: TimeEntry | null = null;
  let changed = false;

  runInTransaction(() => {
    const existingSameTask = db
      .prepare(
        `SELECT id, task_id, user_id, started_at, ended_at, duration_minutes
         FROM time_entries
         WHERE task_id = ? AND user_id = ? AND ended_at IS NULL
         LIMIT 1`
      )
      .get(req.params.taskId, req.user!.id) as TimeEntryRow | undefined;

    if (existingSameTask) {
      activeEntry = mapTimeEntryRow(existingSameTask);
      return;
    }

    // Arrête automatiquement les autres chronos actifs du même utilisateur sur ce projet
    const otherActiveEntries = db
      .prepare(
        `SELECT te.id, te.task_id, te.user_id, te.started_at, te.ended_at, te.duration_minutes
         FROM time_entries te
         JOIN tasks t ON t.id = te.task_id
         WHERE t.project_id = ? AND te.user_id = ? AND te.ended_at IS NULL`
      )
      .all(req.params.projectId, req.user!.id) as unknown as TimeEntryRow[];

    for (const entry of otherActiveEntries) {
      stopEntryInTransaction(entry, nowIso, nowMs);
      stoppedTaskIds.push(entry.task_id);
    }

    const newEntryId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO time_entries (id, task_id, user_id, started_at, ended_at, duration_minutes)
       VALUES (?, ?, ?, ?, NULL, 0)`
    ).run(newEntryId, req.params.taskId, req.user!.id, nowIso);

    if (taskRow.status === 'todo') {
      db.prepare(`UPDATE tasks SET status = 'in_progress', updated_at = ? WHERE id = ?`).run(
        nowIso,
        req.params.taskId
      );
    } else {
      db.prepare(`UPDATE tasks SET updated_at = ? WHERE id = ?`).run(nowIso, req.params.taskId);
    }

    activeEntry = {
      id: newEntryId,
      taskId: req.params.taskId,
      userId: req.user!.id,
      startedAt: nowIso,
      endedAt: null,
      durationMinutes: 0,
    };
    changed = true;
  });

  const [task] = hydrateTasks(req.params.projectId, req.params.taskId);

  if (changed) {
    emitProjectEvent(req.params.projectId, 'timers:updated', {
      actorUserId: req.user!.id,
      reason: 'started',
    });
  }

  res.json({ task, timeEntry: activeEntry, stoppedTaskIds });
});

router.post<TaskParams>('/:taskId/timer/stop', (req, res) => {
  const parsed = stopTimerSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const taskExists = db
    .prepare('SELECT 1 FROM tasks WHERE id = ? AND project_id = ?')
    .get(req.params.taskId, req.params.projectId);

  if (!taskExists) {
    res.status(404).json({ error: 'Tâche introuvable.' });
    return;
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let stoppedEntry: TimeEntry | null = null;

  runInTransaction(() => {
    const entry = parsed.data.entryId
      ? (db
          .prepare(
            `SELECT id, task_id, user_id, started_at, ended_at, duration_minutes
             FROM time_entries
             WHERE id = ? AND task_id = ? AND ended_at IS NULL`
          )
          .get(parsed.data.entryId, req.params.taskId) as TimeEntryRow | undefined)
      : (db
          .prepare(
            `SELECT id, task_id, user_id, started_at, ended_at, duration_minutes
             FROM time_entries
             WHERE task_id = ? AND user_id = ? AND ended_at IS NULL
             ORDER BY started_at DESC
             LIMIT 1`
          )
          .get(req.params.taskId, req.user!.id) as TimeEntryRow | undefined);

    if (!entry) return;
    stoppedEntry = stopEntryInTransaction(entry, nowIso, nowMs);
  });

  if (!stoppedEntry) {
    res.status(404).json({ error: 'Aucun chronomètre actif trouvé sur cette tâche.' });
    return;
  }

  const [task] = hydrateTasks(req.params.projectId, req.params.taskId);

  emitProjectEvent(req.params.projectId, 'timers:updated', {
    actorUserId: req.user!.id,
    reason: 'stopped',
  });

  res.json({ task, timeEntry: stoppedEntry });
});

router.get<TaskParams>('/:taskId/time-entries', (req, res) => {
  const taskExists = db
    .prepare('SELECT 1 FROM tasks WHERE id = ? AND project_id = ?')
    .get(req.params.taskId, req.params.projectId);

  if (!taskExists) {
    res.status(404).json({ error: 'Tâche introuvable.' });
    return;
  }

  const rows = db
    .prepare(
      `SELECT id, task_id, user_id, started_at, ended_at, duration_minutes
       FROM time_entries
       WHERE task_id = ?
       ORDER BY started_at DESC
       LIMIT 50`
    )
    .all(req.params.taskId) as unknown as TimeEntryRow[];

  res.json({ timeEntries: rows.map(mapTimeEntryRow) });
});

router.post<TaskParams>('/:taskId/time-entries', (req, res) => {
  const parsed = manualTimeEntrySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Durée invalide.' });
    return;
  }

  const taskExists = db
    .prepare('SELECT 1 FROM tasks WHERE id = ? AND project_id = ?')
    .get(req.params.taskId, req.params.projectId);

  if (!taskExists) {
    res.status(404).json({ error: 'Tâche introuvable.' });
    return;
  }

  const nowMs = Date.now();
  const endedAt = new Date(nowMs).toISOString();
  const startedAt = new Date(nowMs - parsed.data.durationMinutes * 60000).toISOString();
  const entryId = crypto.randomUUID();

  runInTransaction(() => {
    db.prepare(
      `INSERT INTO time_entries (id, task_id, user_id, started_at, ended_at, duration_minutes)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(entryId, req.params.taskId, req.user!.id, startedAt, endedAt, parsed.data.durationMinutes);

    db.prepare(
      `UPDATE tasks
       SET logged_minutes = logged_minutes + ?, updated_at = ?
       WHERE id = ?`
    ).run(parsed.data.durationMinutes, endedAt, req.params.taskId);
  });

  const [task] = hydrateTasks(req.params.projectId, req.params.taskId);
  const timeEntry: TimeEntry = {
    id: entryId,
    taskId: req.params.taskId,
    userId: req.user!.id,
    startedAt,
    endedAt,
    durationMinutes: parsed.data.durationMinutes,
  };

  emitProjectEvent(req.params.projectId, 'timers:updated', {
    actorUserId: req.user!.id,
    reason: 'manual_entry',
  });

  res.status(201).json({ task, timeEntry });
});

export default router;
