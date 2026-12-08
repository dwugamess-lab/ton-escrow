#!/usr/bin/env node
// Claude Code safety guard for Twinseal. Runs before every tool call.
// Exit code 2 = block the call and show the reason to Claude.
// Rules here are enforced; CLAUDE.md is only advice.
import { readFileSync } from 'node:fs';

let input = {};
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { process.exit(0); }
const tool = input.tool_name || '';
const ti = input.tool_input || {};
const allowContracts = process.env.TWINSEAL_ALLOW_CONTRACT_EDIT === '1';

const block = (why) => {
    process.stderr.write(`BLOCKED by .claude/hooks/guard.mjs: ${why}\nAsk the owner to do this step by hand.\n`);
    process.exit(2);
};

const norm = (p) => String(p || '').replace(/\\/g, '/');
const SECRET_FILE = /(^|\/)\.env(\.(?!example$)[^/]*)?$|mnemonic|seed[-_ ]?phrase|\.pem$|\.key$|secrets?\.(json|txt)$|wallet[-_]?backup/i;
const PROTECTED_EDIT = /(^|\/)config\/[^/]*\.mainnet\.json$/i;
const CONTRACT = /(^|\/)contracts\/[^/]*\.tact$/i;

// File tools
const path = norm(ti.file_path || ti.path || ti.notebook_path);
if (path) {
    if (SECRET_FILE.test(path)) block(`secret file (${path}) — never read or write keys, mnemonics or .env`);
    if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) {
        if (PROTECTED_EDIT.test(path)) block(`mainnet config (${path}) is changed only by the owner`);
        if (CONTRACT.test(path) && !allowContracts) block(`contract source (${path}) is deployed on mainnet; set TWINSEAL_ALLOW_CONTRACT_EDIT=1 to allow`);
    }
}
if (tool === 'Grep' && SECRET_FILE.test(norm(ti.glob))) block('searching secret files');

// Shell commands
if (tool === 'Bash' || tool === 'PowerShell') {
    const c = String(ti.command || '');
    const rules = [
        [/--mainnet\b|\bmainnet\b.*\b(deploy|run)\b/i, 'anything touching mainnet'],
        [/\bblueprint\s+run\b/i, 'deploy/admin scripts (blueprint run)'],
        [/\b(deployTestnet|deployMarketplace|setFees|setCollections|pauseRegistry)\b/i, 'deploy/admin scripts'],
        [/\bnpm\s+run\s+keeper\b|scripts\/keeper/i, 'running the keeper wallet'],
        [/(MNEMONIC|SECRET|PRIVATE_KEY|API_KEY|TOKEN)\s*=/i, 'putting secrets on the command line'],
        [/(\bcat|\btype|\bless|\bmore|\bhead|\btail|Get-Content|\bcp|\bscp|\bcurl)\b[^|;&]*\.env(?!\.example)\b/i, 'reading .env files'],
        [/\b(printenv|env)\s*($|[|;&])|\bset\s*$/i, 'dumping environment variables'],
        [/\b(gh|wrangler)\s+secret\b/i, 'changing secrets'],
        [/\bgh\s+workflow\s+run\b|\bgh\s+pr\s+merge\b/i, 'triggering workflows or merging PRs'],
        [/\bgit\s+push\b[^;&|]*(\s-f\b|--force|\+)/i, 'force-push'],
        [/\bgit\s+push\b[^;&|]*\b(main|master)\b/i, 'pushing to main (open a PR instead)'],
        [/\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f)/i, 'discarding work (reset --hard / clean -f)'],
        [/\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r|Remove-Item[^;&|]*-Recurse/i, 'recursive delete'],
    ];
    for (const [re, why] of rules) if (re.test(c)) block(why);
}
process.exit(0);
