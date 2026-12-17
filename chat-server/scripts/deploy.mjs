// Deploy step used by Cloudflare's GitHub builds ("Deploy command": cd chat-server && npm run deploy:ci).
// 1. Creates any missing database tables (schema.sql only uses CREATE ... IF NOT EXISTS, so it never touches data).
// 2. Uploads the Worker.
// 3. Makes the message key the first time only: 32 random bytes, stored as a Cloudflare secret.
//    It is never printed, never written to a file and never kept in the database with the messages.
//    If MSG_KEY already exists it is left alone (replacing it would make old messages unreadable).
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

const wrangler = (args, input) => {
    const r = spawnSync('npx', ['wrangler', ...args], { input, encoding: 'utf8', stdio: [input === undefined ? 'inherit' : 'pipe', 'pipe', 'inherit'] });
    if (r.status !== 0) throw new Error(`wrangler ${args[0]} ${args[1] ?? ''} failed`);
    return r.stdout;
};

console.log('1/3 database tables');
process.stdout.write(wrangler(['d1', 'execute', 'twinseal-chat', '--remote', '--file=schema.sql', '--yes']));
// The locked-chat key tables may live in their own database (binding KEYS_DB, switch-on day): give it the
// same tables too, or pairing, backup generations and the key log would fail there (item 67 whole-picture pass).
const keysDb = /binding\s*=\s*"KEYS_DB"\s*\n\s*database_name\s*=\s*"([^"]+)"/.exec(readFileSync('wrangler.toml', 'utf8'));
if (keysDb) process.stdout.write(wrangler(['d1', 'execute', keysDb[1], '--remote', '--file=schema.sql', '--yes']));
// The website's own database (binding SITE_DB, owner setting 3): only its four tables.
const siteDb = /binding\s*=\s*"SITE_DB"\s*\n\s*database_name\s*=\s*"([^"]+)"/.exec(readFileSync('wrangler.toml', 'utf8'));
if (siteDb) process.stdout.write(wrangler(['d1', 'execute', siteDb[1], '--remote', '--file=site-schema.sql', '--yes']));

console.log('2/3 upload the Worker');
process.stdout.write(wrangler(['deploy']));

console.log('3/3 message key');
let names;
try {
    const out = wrangler(['secret', 'list', '--format', 'json']);
    // Wrangler may print a banner line first; read only the JSON list.
    names = JSON.parse(out.slice(out.indexOf('['), out.lastIndexOf(']') + 1)).map((s) => s.name);
    if (!Array.isArray(names)) throw new Error('not a list');
} catch (e) {
    // Never guess: if we can't see the list, we don't touch the key.
    console.error('Could not list secrets, so MSG_KEY was not checked. Nothing was changed.');
    process.exit(1);
}
if (names.includes('MSG_KEY')) {
    console.log('MSG_KEY already set, left as it is.');
} else {
    wrangler(['secret', 'put', 'MSG_KEY'], randomBytes(32).toString('base64'));
    console.log('MSG_KEY created (not shown).');
}
if (!names.includes('BOT_TOKEN')) console.log('Reminder: BOT_TOKEN is not set yet. Chat logins will fail until the owner adds it.');
