const fs = require('node:fs');
const path = require('node:path');

const srcSchema = path.join(__dirname, '..', 'src', 'db', 'schema.sql');
const distSchema = path.join(__dirname, '..', 'dist', 'db', 'schema.sql');

fs.mkdirSync(path.dirname(distSchema), { recursive: true });
fs.copyFileSync(srcSchema, distSchema);
console.log('Copied schema.sql to dist/db/schema.sql');
