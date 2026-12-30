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
 * Crée une sauvegarde cohérente à chaud de la base SQLite avec VACUUM INTO.
 */
export function backupDatabase(destinationPath: string): void {
  fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
  const escaped = destinationPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}';`);
}
