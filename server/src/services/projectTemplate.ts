import crypto from 'node:crypto';
import {
  DEFAULT_ESIEA_RSE_DATA,
  DEFAULT_STANDARD_RSE_DATA,
  ESIEA_BOARD_FOLDERS,
  ESIEA_NOTE_FOLDERS,
  ESIEA_SPRINT_TASKS,
  ESIEA_WELCOME_NOTE_MD,
  addDaysIso,
  getDefaultSprintStartDate,
  getMondayOfWeekIso,
  isValidIsoDate,
  todayIsoDate,
  type CalendarHorizon,
  type TemplateType,
} from '@atelier/shared';
import { db, runInTransaction } from '../db';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateInviteCode(prefix: string): string {
  const stmt = db.prepare('SELECT 1 FROM projects WHERE invite_code = ?');
  for (let attempt = 0; attempt < 20; attempt++) {
    let suffix = '';
    const bytes = crypto.randomBytes(4);
    for (let i = 0; i < 4; i++) {
      suffix += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
    }
    const candidate = `${prefix}-${suffix}`;
    if (!stmt.get(candidate)) {
      return candidate;
    }
  }
  return `${prefix}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

export interface CreateProjectParams {
  name: string;
  description: string;
  templateType: TemplateType;
  ownerUserId: string;
  calendarStartDate?: string;
  calendarHorizon?: CalendarHorizon;
}

export function createProjectWithTemplate(params: CreateProjectParams): string {
  const now = new Date().toISOString();
  const projectId = crypto.randomUUID();
  const isSprint = params.templateType === 'esiea_sprint';
  const inviteCode = generateInviteCode(isSprint ? 'ESIEA' : 'ATEL');
  const rseEnabled = isSprint ? 1 : 0;
  const journalEnabled = isSprint ? 1 : 0;
  const calendarStartDate =
    params.calendarStartDate && isValidIsoDate(params.calendarStartDate)
      ? params.calendarStartDate
      : isSprint
        ? getDefaultSprintStartDate()
        : getMondayOfWeekIso(todayIsoDate());
  const calendarHorizon: CalendarHorizon =
    params.calendarHorizon ?? (isSprint ? 'week' : 'month');
  const rseDataJson = JSON.stringify(
    isSprint ? DEFAULT_ESIEA_RSE_DATA : DEFAULT_STANDARD_RSE_DATA
  );

  runInTransaction(() => {
    db.prepare(
      `INSERT INTO projects (
        id, name, description, template_type, invite_code,
        rse_enabled, journal_enabled, calendar_start_date, calendar_horizon,
        rse_data_json, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      projectId,
      params.name,
      params.description,
      params.templateType,
      inviteCode,
      rseEnabled,
      journalEnabled,
      calendarStartDate,
      calendarHorizon,
      rseDataJson,
      params.ownerUserId,
      now
    );

    db.prepare(
      `INSERT INTO project_members (project_id, user_id, role, joined_at)
       VALUES (?, ?, 'owner', ?)`
    ).run(projectId, params.ownerUserId, now);

    if (isSprint) {
      const insertTask = db.prepare(
        `INSERT INTO tasks (
          id, project_id, day_index, day_label, task_date, start_time, end_time,
          title, description, status, planned_minutes, logged_minutes, position, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'todo', ?, 0, ?, ?)`
      );

      ESIEA_SPRINT_TASKS.forEach((task, index) => {
        insertTask.run(
          crypto.randomUUID(),
          projectId,
          task.dayIndex,
          task.dayLabel,
          addDaysIso(calendarStartDate, task.dayIndex - 1),
          task.startTime,
          task.endTime,
          task.title,
          task.description,
          task.plannedMinutes,
          index,
          now
        );
      });

      const insertFolder = db.prepare(
        `INSERT INTO folders (id, project_id, scope, parent_id, name, position)
         VALUES (?, ?, ?, NULL, ?, ?)`
      );

      let firstNoteFolderId: string | null = null;
      ESIEA_NOTE_FOLDERS.forEach((folderName, index) => {
        const folderId = crypto.randomUUID();
        if (index === 0) firstNoteFolderId = folderId;
        insertFolder.run(folderId, projectId, 'notes', folderName, index);
      });

      let firstBoardFolderId: string | null = null;
      ESIEA_BOARD_FOLDERS.forEach((folderName, index) => {
        const folderId = crypto.randomUUID();
        if (index === 0) firstBoardFolderId = folderId;
        insertFolder.run(folderId, projectId, 'boards', folderName, index);
      });

      db.prepare(
        `INSERT INTO notes (
          id, project_id, folder_id, title, content_md, yjs_state,
          created_by, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        projectId,
        firstNoteFolderId,
        'Guide de démarrage du sprint',
        ESIEA_WELCOME_NOTE_MD,
        params.ownerUserId,
        params.ownerUserId,
        now,
        now
      );

      db.prepare(
        `INSERT INTO whiteboards (
          id, project_id, folder_id, title, elements_json, app_state_json,
          created_by, updated_by, updated_at
        ) VALUES (?, ?, ?, ?, '[]', '{}', ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        projectId,
        firstBoardFolderId,
        'Mur d’idées – Jour 1',
        params.ownerUserId,
        params.ownerUserId,
        now
      );
    }
  });

  return projectId;
}
