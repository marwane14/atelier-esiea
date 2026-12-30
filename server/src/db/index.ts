import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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
 * Crée une sauvegarde cohérente à chaud de la base SQLite avec VACUUM INTO.
 */
export function backupDatabase(destinationPath: string): void {
  fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
  const escaped = destinationPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}';`);
}
