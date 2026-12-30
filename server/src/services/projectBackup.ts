import crypto from 'node:crypto';
import { z } from 'zod';
import {
  APP_CONFIG,
  DEFAULT_ESIEA_SPRINT_START_DATE,
  DEFAULT_STANDARD_RSE_DATA,
  addDaysIso,
  isValidIsoDate,
  type CalendarHorizon,
  type ProjectExportBundle,
  type RseData,
} from '@atelier/shared';
import { db, runInTransaction } from '../db';
import { encodeInitialYjsState, flushProjectNotes } from '../realtime/notesYjs';
import { flushProjectBoards, parseAppStateJson } from '../realtime/boardsSync';
import { generateInviteCode } from './projectTemplate';

export const rseConstraintSchema = z.object({
  id: z.string(),
  category: z.enum(['rgpd', 'sobriete', 'accessibilite', 'securite', 'autre']),
  label: z.string(),
  details: z.string(),
  status: z.enum(['to_check', 'in_progress', 'validated']),
});

export const rseKpiSchema = z.object({
  id: z.string(),
  label: z.string(),
  target: z.string(),
  current: z.string(),
  unit: z.string().optional(),
});

export const rseDataSchema = z.object({
  problemStatement: z.string().default(''),
  oddIds: z.array(z.number().int().min(1).max(17)).default([]),
  constraints: z.array(rseConstraintSchema).default([]),
  kpis: z.array(rseKpiSchema).default([]),
});

export const projectExportBundleSchema = z.object({
  schemaVersion: z.literal(1),
  exportedAt: z.string(),
  appName: z.string().optional(),
  project: z.object({
    name: z.string().min(1).max(120),
    description: z.string().max(1000).default(''),
    templateType: z.enum(['standard', 'esiea_sprint']),
    rseEnabled: z.boolean(),
    journalEnabled: z.boolean(),
    calendarStartDate: z.string().refine(isValidIsoDate).optional(),
    calendarHorizon: z.enum(['week', 'month']).optional(),
    rseData: rseDataSchema.default(DEFAULT_STANDARD_RSE_DATA),
  }),
  membersSnapshot: z
    .array(
      z.object({
        userId: z.string().optional(),
        displayName: z.string(),
        initials: z.string(),
        avatarColor: z.string(),
        role: z.enum(['owner', 'member']),
      })
    )
    .default([]),
  pinnedLinks: z
    .array(
      z.object({
        title: z.string(),
        url: z.string(),
        category: z.enum(['figma', 'figjam', 'drive', 'github', 'other']),
        position: z.number().int().default(0),
      })
    )
    .default([]),
  tasks: z
    .array(
      z.object({
        id: z.string(),
        dayIndex: z.number().int(),
        dayLabel: z.string(),
        taskDate: z.string().refine(isValidIsoDate).optional(),
        startTime: z.string(),
        endTime: z.string(),
        title: z.string(),
        description: z.string().default(''),
        status: z.enum(['todo', 'in_progress', 'done']),
        plannedMinutes: z.number().int().nonnegative().default(60),
        loggedMinutes: z.number().int().nonnegative().default(0),
        position: z.number().int().default(0),
        assigneeIds: z.array(z.string()).default([]),
        updatedAt: z.string().optional(),
      })
    )
    .default([]),
  timeEntries: z
    .array(
      z.object({
        taskId: z.string(),
        userId: z.string().nullable().optional(),
        startedAt: z.string(),
        endedAt: z.string().nullable(),
        durationMinutes: z.number().int().nonnegative().default(0),
      })
    )
    .default([]),
  folders: z
    .array(
      z.object({
        id: z.string(),
        scope: z.enum(['notes', 'boards']),
        parentId: z.string().nullable().default(null),
        name: z.string(),
        position: z.number().int().default(0),
      })
    )
    .default([]),
  notes: z
    .array(
      z.object({
        folderId: z.string().nullable().default(null),
        title: z.string(),
        contentMd: z.string().default(''),
        createdAt: z.string().optional(),
        updatedAt: z.string().optional(),
      })
    )
    .default([]),
  whiteboards: z
    .array(
      z.object({
        folderId: z.string().nullable().default(null),
        title: z.string(),
        elementsJson: z.string().default('[]'),
        appStateJson: z.string().default('{}'),
        updatedAt: z.string().optional(),
      })
    )
    .default([]),
  decisionLogs: z
    .array(
      z.object({
        stepLabel: z.string().default(''),
        title: z.string(),
        context: z.string().default(''),
        decision: z.string().default(''),
        authorId: z.string().nullable().optional(),
        authorName: z.string().nullable().optional(),
        decidedAt: z.string().optional(),
      })
    )
    .default([]),
  aiTransparencyLogs: z
    .array(
      z.object({
        stepLabel: z.string().default(''),
        entryDate: z.string(),
        memberId: z.string().nullable().optional(),
        memberName: z.string().nullable().optional(),
        promptText: z.string().default(''),
        aiFeedback: z.string().default(''),
        teamOutcome: z.enum(['kept', 'modified', 'rejected']),
        teamDecisionNote: z.string().default(''),
        createdAt: z.string().optional(),
        updatedAt: z.string().optional(),
      })
    )
    .default([]),
});

export function parseRseData(jsonText: string | null | undefined): RseData {
  if (!jsonText) return DEFAULT_STANDARD_RSE_DATA;
  try {
    const parsed = JSON.parse(jsonText);
    const result = rseDataSchema.safeParse(parsed);
    return result.success ? result.data : DEFAULT_STANDARD_RSE_DATA;
  } catch {
    return DEFAULT_STANDARD_RSE_DATA;
  }
}

export function exportProjectBundle(projectId: string): ProjectExportBundle | null {
  flushProjectNotes(projectId);
  flushProjectBoards(projectId);

  const projectRow = db
    .prepare(
      `SELECT id, name, description, template_type, rse_enabled, journal_enabled,
              calendar_start_date, calendar_horizon, rse_data_json
       FROM projects WHERE id = ?`
    )
    .get(projectId) as
    | {
        id: string;
        name: string;
        description: string;
        template_type: 'standard' | 'esiea_sprint';
        rse_enabled: number;
        journal_enabled: number;
        calendar_start_date: string | null;
        calendar_horizon: CalendarHorizon | null;
        rse_data_json: string;
      }
    | undefined;

  if (!projectRow) return null;

  const calendarStartDate =
    projectRow.calendar_start_date && isValidIsoDate(projectRow.calendar_start_date)
      ? projectRow.calendar_start_date
      : DEFAULT_ESIEA_SPRINT_START_DATE;
  const calendarHorizon: CalendarHorizon =
    projectRow.calendar_horizon === 'month' ? 'month' : 'week';

  const membersSnapshot = db
    .prepare(
      `SELECT u.id AS user_id, u.display_name, u.initials, u.avatar_color, pm.role
       FROM project_members pm
       JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id = ?
       ORDER BY pm.joined_at ASC`
    )
    .all(projectId) as Array<{
    user_id: string;
    display_name: string;
    initials: string;
    avatar_color: string;
    role: 'owner' | 'member';
  }>;

  const pinnedLinks = db
    .prepare(
      `SELECT title, url, category, position
       FROM pinned_links WHERE project_id = ? ORDER BY position ASC`
    )
    .all(projectId) as Array<{
    title: string;
    url: string;
    category: 'figma' | 'figjam' | 'drive' | 'github' | 'other';
    position: number;
  }>;

  const taskRows = db
    .prepare(
      `SELECT id, day_index, day_label, task_date, start_time, end_time, title, description,
              status, planned_minutes, logged_minutes, position, updated_at
       FROM tasks WHERE project_id = ? ORDER BY COALESCE(task_date, ''), day_index ASC, position ASC`
    )
    .all(projectId) as Array<{
    id: string;
    day_index: number;
    day_label: string;
    task_date: string | null;
    start_time: string;
    end_time: string;
    title: string;
    description: string;
    status: 'todo' | 'in_progress' | 'done';
    planned_minutes: number;
    logged_minutes: number;
    position: number;
    updated_at: string;
  }>;

  const assigneesRows = db
    .prepare(
      `SELECT ta.task_id, ta.user_id
       FROM task_assignees ta
       JOIN tasks t ON t.id = ta.task_id
       WHERE t.project_id = ?`
    )
    .all(projectId) as Array<{ task_id: string; user_id: string }>;

  const assigneesByTask = new Map<string, string[]>();
  for (const row of assigneesRows) {
    const list = assigneesByTask.get(row.task_id) ?? [];
    list.push(row.user_id);
    assigneesByTask.set(row.task_id, list);
  }

  const timeEntries = db
    .prepare(
      `SELECT te.task_id, te.user_id, te.started_at, te.ended_at, te.duration_minutes
       FROM time_entries te
       JOIN tasks t ON t.id = te.task_id
       WHERE t.project_id = ?`
    )
    .all(projectId) as Array<{
    task_id: string;
    user_id: string | null;
    started_at: string;
    ended_at: string | null;
    duration_minutes: number;
  }>;

  const folders = db
    .prepare(
      `SELECT id, scope, parent_id, name, position
       FROM folders WHERE project_id = ? ORDER BY scope ASC, position ASC`
    )
    .all(projectId) as Array<{
    id: string;
    scope: 'notes' | 'boards';
    parent_id: string | null;
    name: string;
    position: number;
  }>;

  const notes = db
    .prepare(
      `SELECT folder_id, title, content_md, created_at, updated_at
       FROM notes WHERE project_id = ? ORDER BY created_at ASC`
    )
    .all(projectId) as Array<{
    folder_id: string | null;
    title: string;
    content_md: string;
    created_at: string;
    updated_at: string;
  }>;

  const whiteboards = db
    .prepare(
      `SELECT folder_id, title, elements_json, app_state_json, updated_at
       FROM whiteboards WHERE project_id = ? ORDER BY updated_at ASC`
    )
    .all(projectId) as Array<{
    folder_id: string | null;
    title: string;
    elements_json: string;
    app_state_json: string;
    updated_at: string;
  }>;

  const decisionLogs = db
    .prepare(
      `SELECT d.step_label, d.title, d.context, d.decision, d.author_id, u.display_name AS author_name, d.decided_at
       FROM decision_logs d
       LEFT JOIN users u ON u.id = d.author_id
       WHERE d.project_id = ?
       ORDER BY d.decided_at ASC, d.rowid ASC`
    )
    .all(projectId) as Array<{
    step_label: string;
    title: string;
    context: string;
    decision: string;
    author_id: string | null;
    author_name: string | null;
    decided_at: string;
  }>;

  const aiLogs = db
    .prepare(
      `SELECT a.step_label, a.entry_date, a.member_id, u.display_name AS member_name,
              a.prompt_text, a.ai_feedback, a.team_outcome, a.team_decision_note,
              a.created_at, a.updated_at
       FROM ai_transparency_logs a
       LEFT JOIN users u ON u.id = a.member_id
       WHERE a.project_id = ?
       ORDER BY a.entry_date ASC, a.created_at ASC`
    )
    .all(projectId) as Array<{
    step_label: string;
    entry_date: string;
    member_id: string | null;
    member_name: string | null;
    prompt_text: string;
    ai_feedback: string;
    team_outcome: 'kept' | 'modified' | 'rejected';
    team_decision_note: string;
    created_at: string;
    updated_at: string;
  }>;

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    appName: APP_CONFIG.name,
    project: {
      name: projectRow.name,
      description: projectRow.description,
      templateType: projectRow.template_type,
      rseEnabled: projectRow.rse_enabled === 1,
      journalEnabled: projectRow.journal_enabled === 1,
      calendarStartDate,
      calendarHorizon,
      rseData: parseRseData(projectRow.rse_data_json),
    },
    membersSnapshot: membersSnapshot.map((m) => ({
      userId: m.user_id,
      displayName: m.display_name,
      initials: m.initials,
      avatarColor: m.avatar_color,
      role: m.role,
    })),
    pinnedLinks: pinnedLinks.map((l) => ({
      title: l.title,
      url: l.url,
      category: l.category,
      position: l.position,
    })),
    tasks: taskRows.map((t) => ({
      id: t.id,
      dayIndex: t.day_index,
      dayLabel: t.day_label,
      taskDate:
        t.task_date && isValidIsoDate(t.task_date)
          ? t.task_date
          : addDaysIso(calendarStartDate, Math.max(0, Number(t.day_index) - 1)),
      startTime: t.start_time,
      endTime: t.end_time,
      title: t.title,
      description: t.description,
      status: t.status,
      plannedMinutes: t.planned_minutes,
      loggedMinutes: t.logged_minutes,
      position: t.position,
      assigneeIds: assigneesByTask.get(t.id) ?? [],
      updatedAt: t.updated_at,
    })),
    timeEntries: timeEntries.map((te) => ({
      taskId: te.task_id,
      userId: te.user_id,
      startedAt: te.started_at,
      endedAt: te.ended_at,
      durationMinutes: te.duration_minutes,
    })),
    folders: folders.map((f) => ({
      id: f.id,
      scope: f.scope,
      parentId: f.parent_id,
      name: f.name,
      position: f.position,
    })),
    notes: notes.map((n) => ({
      folderId: n.folder_id,
      title: n.title,
      contentMd: n.content_md,
      createdAt: n.created_at,
      updatedAt: n.updated_at,
    })),
    whiteboards: whiteboards.map((w) => ({
      folderId: w.folder_id,
      title: w.title,
      elementsJson: w.elements_json,
      appStateJson: w.app_state_json,
      updatedAt: w.updated_at,
    })),
    decisionLogs: decisionLogs.map((d) => ({
      stepLabel: d.step_label,
      title: d.title,
      context: d.context,
      decision: d.decision,
      authorId: d.author_id,
      authorName: d.author_name,
      decidedAt: d.decided_at,
    })),
    aiTransparencyLogs: aiLogs.map((a) => ({
      stepLabel: a.step_label,
      entryDate: a.entry_date,
      memberId: a.member_id,
      memberName: a.member_name,
      promptText: a.prompt_text,
      aiFeedback: a.ai_feedback,
      teamOutcome: a.team_outcome,
      teamDecisionNote: a.team_decision_note,
      createdAt: a.created_at,
      updatedAt: a.updated_at,
    })),
  };
}

export function importProjectBundle(
  bundle: z.infer<typeof projectExportBundleSchema>,
  ownerUserId: string
): string {
  const now = new Date().toISOString();
  const newProjectId = crypto.randomUUID();
  const prefix = bundle.project.templateType === 'esiea_sprint' ? 'ESIEA' : 'ATEL';
  const inviteCode = generateInviteCode(prefix);
  const calendarStartDate =
    bundle.project.calendarStartDate && isValidIsoDate(bundle.project.calendarStartDate)
      ? bundle.project.calendarStartDate
      : DEFAULT_ESIEA_SPRINT_START_DATE;
  const calendarHorizon: CalendarHorizon =
    bundle.project.calendarHorizon === 'month' ? 'month' : 'week';

  runInTransaction(() => {
    db.prepare(
      `INSERT INTO projects (
        id, name, description, template_type, invite_code,
        rse_enabled, journal_enabled, calendar_start_date, calendar_horizon,
        rse_data_json, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newProjectId,
      bundle.project.name,
      bundle.project.description,
      bundle.project.templateType,
      inviteCode,
      bundle.project.rseEnabled ? 1 : 0,
      bundle.project.journalEnabled ? 1 : 0,
      calendarStartDate,
      calendarHorizon,
      JSON.stringify(bundle.project.rseData),
      ownerUserId,
      now
    );

    db.prepare(
      `INSERT INTO project_members (project_id, user_id, role, joined_at)
       VALUES (?, ?, 'owner', ?)`
    ).run(newProjectId, ownerUserId, now);

    const insertLink = db.prepare(
      `INSERT INTO pinned_links (id, project_id, title, url, category, position)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const link of bundle.pinnedLinks) {
      insertLink.run(
        crypto.randomUUID(),
        newProjectId,
        link.title,
        link.url,
        link.category,
        link.position
      );
    }

    const taskIdMap = new Map<string, string>();
    const insertTask = db.prepare(
      `INSERT INTO tasks (
        id, project_id, day_index, day_label, task_date, start_time, end_time,
        title, description, status, planned_minutes, logged_minutes, position, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertTaskAssignee = db.prepare(
      `INSERT INTO task_assignees (task_id, user_id) VALUES (?, ?)`
    );
    for (const task of bundle.tasks) {
      const newTaskId = crypto.randomUUID();
      taskIdMap.set(task.id, newTaskId);
      const taskDate =
        task.taskDate && isValidIsoDate(task.taskDate)
          ? task.taskDate
          : addDaysIso(calendarStartDate, Math.max(0, Number(task.dayIndex) - 1));
      insertTask.run(
        newTaskId,
        newProjectId,
        task.dayIndex,
        task.dayLabel,
        taskDate,
        task.startTime,
        task.endTime,
        task.title,
        task.description,
        task.status,
        task.plannedMinutes,
        task.loggedMinutes,
        task.position,
        task.updatedAt ?? now
      );

      // Restaure les assignations correspondant aux membres valides du projet importé
      const uniqueAssignees = new Set(task.assigneeIds);
      if (uniqueAssignees.has(ownerUserId)) {
        insertTaskAssignee.run(newTaskId, ownerUserId);
      }
    }

    const resolveImportedUserId = (exportedUserId: string | null | undefined): string | null => {
      if (exportedUserId === undefined) return ownerUserId;
      if (exportedUserId === null) return null;
      return exportedUserId === ownerUserId ? ownerUserId : null;
    };

    const insertTimeEntry = db.prepare(
      `INSERT INTO time_entries (id, task_id, user_id, started_at, ended_at, duration_minutes)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const te of bundle.timeEntries) {
      const mappedTaskId = taskIdMap.get(te.taskId);
      if (!mappedTaskId) continue;
      insertTimeEntry.run(
        crypto.randomUUID(),
        mappedTaskId,
        resolveImportedUserId(te.userId),
        te.startedAt,
        te.endedAt,
        te.durationMinutes
      );
    }

    // Insertion des dossiers en deux passes pour garantir l'intégrité des parent_id
    const folderIdMap = new Map<string, string>();
    const insertFolder = db.prepare(
      `INSERT INTO folders (id, project_id, scope, parent_id, name, position)
       VALUES (?, ?, ?, NULL, ?, ?)`
    );
    for (const folder of bundle.folders) {
      const newFolderId = crypto.randomUUID();
      folderIdMap.set(folder.id, newFolderId);
      insertFolder.run(newFolderId, newProjectId, folder.scope, folder.name, folder.position);
    }

    const updateFolderParent = db.prepare('UPDATE folders SET parent_id = ? WHERE id = ?');
    for (const folder of bundle.folders) {
      if (!folder.parentId) continue;
      const newId = folderIdMap.get(folder.id);
      const newParentId = folderIdMap.get(folder.parentId);
      if (newId && newParentId) {
        updateFolderParent.run(newParentId, newId);
      }
    }

    const insertNote = db.prepare(
      `INSERT INTO notes (
        id, project_id, folder_id, title, content_md, yjs_state,
        created_by, updated_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const note of bundle.notes) {
      const mappedFolderId = note.folderId ? folderIdMap.get(note.folderId) ?? null : null;
      const yjsState = encodeInitialYjsState(note.contentMd);
      insertNote.run(
        crypto.randomUUID(),
        newProjectId,
        mappedFolderId,
        note.title,
        note.contentMd,
        yjsState,
        ownerUserId,
        ownerUserId,
        note.createdAt ?? now,
        note.updatedAt ?? now
      );
    }

    const insertBoard = db.prepare(
      `INSERT INTO whiteboards (
        id, project_id, folder_id, title, elements_json, app_state_json,
        created_by, updated_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const board of bundle.whiteboards) {
      const mappedFolderId = board.folderId ? folderIdMap.get(board.folderId) ?? null : null;
      const safeAppStateJson = JSON.stringify(parseAppStateJson(board.appStateJson));
      insertBoard.run(
        crypto.randomUUID(),
        newProjectId,
        mappedFolderId,
        board.title,
        board.elementsJson,
        safeAppStateJson,
        ownerUserId,
        ownerUserId,
        board.updatedAt ?? now
      );
    }

    const insertDecision = db.prepare(
      `INSERT INTO decision_logs (
        id, project_id, step_label, title, context, decision, author_id, decided_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const dec of bundle.decisionLogs) {
      insertDecision.run(
        crypto.randomUUID(),
        newProjectId,
        dec.stepLabel,
        dec.title,
        dec.context,
        dec.decision,
        resolveImportedUserId(dec.authorId),
        dec.decidedAt ?? now
      );
    }

    const insertAiLog = db.prepare(
      `INSERT INTO ai_transparency_logs (
        id, project_id, step_label, entry_date, member_id, prompt_text,
        ai_feedback, team_outcome, team_decision_note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const log of bundle.aiTransparencyLogs) {
      insertAiLog.run(
        crypto.randomUUID(),
        newProjectId,
        log.stepLabel,
        log.entryDate,
        resolveImportedUserId(log.memberId),
        log.promptText,
        log.aiFeedback,
        log.teamOutcome,
        log.teamDecisionNote,
        log.createdAt ?? now,
        log.updatedAt ?? now
      );
    }
  });

  return newProjectId;
}
