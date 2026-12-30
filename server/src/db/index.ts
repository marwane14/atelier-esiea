import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_ESIEA_SPRINT_START_DATE,
  addDaysIso,
  getMondayOfWeekIso,
  isValidIsoDate,
} from '@atelier/shared';
import { SERVER_CONFIG } from '../config';

fs.mkdirSync(SERVER_CONFIG.dataDir, { recursive: true });

export const dbPath = path.join(SERVER_CONFIG.dataDir, 'atelier.db');
export const db = new DatabaseSync(dbPath);

// Paramètres recommandés pour fiabilité et concurrence légère en SQLite
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');
db.exec('PRAGMA synchronous = NORMAL;');

const schemaPath = path.join(__dirname, 'schema.sql');
const schemaSql = fs.readFileSync(schemaPath, 'utf8');
db.exec(schemaSql);

let transactionDepth = 0;

/**
 * Exécute une fonction dans une transaction SQLite atomique.
 * Gère les appels imbriqués via SAVEPOINT.
 */
export function runInTransaction<T>(fn: () => T): T {
  const isOuter = transactionDepth === 0;
  const savepointName = `sp_${transactionDepth}`;

  db.exec(isOuter ? 'BEGIN IMMEDIATE;' : `SAVEPOINT ${savepointName};`);
  transactionDepth += 1;

  try {
    const result = fn();
    transactionDepth -= 1;
    db.exec(isOuter ? 'COMMIT;' : `RELEASE SAVEPOINT ${savepointName};`);
    return result;
  } catch (err) {
    transactionDepth -= 1;
    try {
      if (isOuter) {
        db.exec('ROLLBACK;');
      } else {
        db.exec(`ROLLBACK TO SAVEPOINT ${savepointName};`);
        db.exec(`RELEASE SAVEPOINT ${savepointName};`);
      }
    } catch {
      // Ignore rollback errors if connection is already closed
    }
    throw err;
  }
}

/**
 * Migration idempotente : autorise la catégorie 'github' dans pinned_links
 * pour les bases SQLite créées avant l'Étape 2.
 */
function ensurePinnedLinksSupportsGithub(): void {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'pinned_links'")
    .get() as { sql?: string } | undefined;

  if (!row?.sql || row.sql.includes("'github'")) {
    return;
  }

  runInTransaction(() => {
    db.exec(`
      CREATE TABLE pinned_links_new (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        category TEXT NOT NULL CHECK (category IN ('figma', 'figjam', 'drive', 'github', 'other')),
        position INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO pinned_links_new (id, project_id, title, url, category, position)
      SELECT id, project_id, title, url, category, position FROM pinned_links;
      DROP TABLE pinned_links;
      ALTER TABLE pinned_links_new RENAME TO pinned_links;
      CREATE INDEX IF NOT EXISTS idx_pinned_links_project ON pinned_links(project_id);
    `);
  });
}

ensurePinnedLinksSupportsGithub();

/**
 * Migration idempotente : ajoute calendar_start_date / calendar_horizon sur projects
 * et task_date sur tasks, puis rétro-remplit les lignes existantes sans perte.
 */
function ensureCalendarSchema(): void {
  const projectCols = db
    .prepare('PRAGMA table_info(projects)')
    .all() as Array<{ name: string }>;
  const projectColNames = new Set(projectCols.map((c) => c.name));

  const taskCols = db
    .prepare('PRAGMA table_info(tasks)')
    .all() as Array<{ name: string }>;
  const taskColNames = new Set(taskCols.map((c) => c.name));

  runInTransaction(() => {
    if (!projectColNames.has('calendar_start_date')) {
      db.exec('ALTER TABLE projects ADD COLUMN calendar_start_date TEXT');
    }
    if (!projectColNames.has('calendar_horizon')) {
      db.exec(
        "ALTER TABLE projects ADD COLUMN calendar_horizon TEXT NOT NULL DEFAULT 'week'"
      );
    }
    if (!taskColNames.has('task_date')) {
      db.exec('ALTER TABLE tasks ADD COLUMN task_date TEXT');
    }

    db.exec(
      'CREATE INDEX IF NOT EXISTS idx_tasks_project_date ON tasks(project_id, task_date, start_time);'
    );

    const projects = db
      .prepare(
        'SELECT id, template_type, created_at, calendar_start_date, calendar_horizon FROM projects'
      )
      .all() as Array<{
      id: string;
      template_type: 'standard' | 'esiea_sprint';
      created_at: string;
      calendar_start_date: string | null;
      calendar_horizon: string | null;
    }>;

    const updateProject = db.prepare(
      'UPDATE projects SET calendar_start_date = ?, calendar_horizon = ? WHERE id = ?'
    );
    const projectStartMap = new Map<string, string>();

    for (const p of projects) {
      let startDate = p.calendar_start_date;
      if (!startDate || !isValidIsoDate(startDate)) {
        if (p.template_type === 'esiea_sprint') {
          startDate = DEFAULT_ESIEA_SPRINT_START_DATE;
        } else {
          const createdIso = p.created_at?.slice(0, 10) ?? '';
          startDate = isValidIsoDate(createdIso)
            ? getMondayOfWeekIso(createdIso)
            : getMondayOfWeekIso(DEFAULT_ESIEA_SPRINT_START_DATE);
        }
      }

      const horizon =
        p.calendar_horizon === 'week' || p.calendar_horizon === 'month'
          ? p.calendar_horizon
          : 'week';

      if (startDate !== p.calendar_start_date || horizon !== p.calendar_horizon) {
        updateProject.run(startDate, horizon, p.id);
      }
      projectStartMap.set(p.id, startDate);
    }

    const tasksMissingDate = db
      .prepare(
        "SELECT id, project_id, day_index FROM tasks WHERE task_date IS NULL OR task_date = ''"
      )
      .all() as Array<{ id: string; project_id: string; day_index: number }>;

    if (tasksMissingDate.length > 0) {
      const updateTaskDate = db.prepare('UPDATE tasks SET task_date = ? WHERE id = ?');
      for (const task of tasksMissingDate) {
        const base =
          projectStartMap.get(task.project_id) ?? DEFAULT_ESIEA_SPRINT_START_DATE;
        const computed = addDaysIso(base, Math.max(0, Number(task.day_index) - 1));
        updateTaskDate.run(computed, task.id);
      }
    }
  });
}

ensureCalendarSchema();

/**
 * Crée une sauvegarde cohérente à chaud de la base SQLite avec VACUUM INTO.
 */
export function backupDatabase(destinationPath: string): void {
  fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
  const escaped = destinationPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}';`);
}
