// Security review 13 Dec 2026: GitHub workflows that hold a wallet's secret words.
// A library's own install script runs with whatever the job can reach later, so jobs that hold a
// mnemonic install with --ignore-scripts. And no workflow may run fork code with secrets
// (pull_request_target / workflow_run), since this repository is public.
import { readdirSync, readFileSync } from 'fs';

const dir = __dirname + '/../.github/workflows/';
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));

describe('GitHub workflows (security review 13 Dec 2026)', () => {
    it('finds the workflows', () => {
        expect(files).toEqual(expect.arrayContaining(['keeper.yml', 'keyroot.yml', 'deploy-testnet.yml']));
    });

    it.each(files)('%s: a job with wallet secret words never runs library install scripts', (f) => {
        const s = readFileSync(dir + f, 'utf8');
        if (!/MNEMONIC/.test(s)) return;
        expect(s).toMatch(/npm ci --ignore-scripts/);
        expect(s).not.toMatch(/npm (ci|install)(?! --ignore-scripts)\b/);
    });

    it.each(files)('%s: never runs code from forks with secrets', (f) => {
        const s = readFileSync(dir + f, 'utf8');
        expect(s).not.toMatch(/pull_request_target|workflow_run/);
    });

    it.each(files)('%s: every action is pinned to a full commit', (f) => {
        const s = readFileSync(dir + f, 'utf8');
        for (const m of s.matchAll(/uses:\s*([^\s#]+)/g)) {
            if (m[1].startsWith('./')) continue;
            expect(m[1]).toMatch(/@[0-9a-f]{40}$/);
        }
    });

    it('the keeper closes only contracts its registry really made, whatever the saved state says', () => {
        const k = readFileSync(__dirname + '/../scripts/keeper.ts', 'utf8');
        const loop = k.slice(k.indexOf('async function sweepOne('), k.indexOf('bot.send('));
        expect(loop).toContain('await genuine(kind, addr, st)');
        expect(k).toMatch(/if \(!st\.registry\.equals\(registry\)\) return false;/);
        expect(k).toMatch(/Offer\.fromInit\(st\.registry, st\.id, st\.cfg\)/);
        expect(k).toContain('doneLt > BigInt(last.lt)');
    });

    it('the hosting token reaches only the steps that need it, and scans skip install scripts', () => {
        const app = readFileSync(__dirname + '/../.github/workflows/deploy-app.yml', 'utf8');
        const build = app.slice(app.indexOf('- name: Build'), app.indexOf('- name: Publish'));
        expect(build).not.toContain('TGCLOUD_TOKEN');
        expect(app).not.toMatch(/^    env:\n      TGCLOUD_TOKEN/m);
        const scan = readFileSync(__dirname + '/../.github/workflows/security-scan.yml', 'utf8');
        expect(scan.match(/npm ci(?! --ignore-scripts)/g)).toBeNull();
    });

    // Owner settings 5 and 7 (16 Dec 2026): wallet secrets come from the "wallets" environment, which the
    // owner limits to the main branch, and the mainnet keeper pings an outside check after every sweep.
    it.each(files)('%s: a job with wallet secret words uses the main-only "wallets" environment', (f) => {
        const s = readFileSync(dir + f, 'utf8');
        if (!/MNEMONIC/.test(s)) return;
        expect(s).toMatch(/environment:\s*\n\s+name: wallets\s*\n\s+deployment: false/);
    });

    it('the mainnet keeper tells the outside check after every sweep, and only a healthchecks.io address', () => {
        const s = readFileSync(dir + 'keeper.yml', 'utf8');
        const step = s.slice(s.indexOf('- name: Tell the outside check'));
        expect(step).toMatch(/if: always\(\) && matrix\.network == 'mainnet'/);
        expect(step).toContain('secrets.KEEPER_HEARTBEAT_URL');
        expect(step).toContain('https://hc-ping.com/*)');
        expect(step).toMatch(/\$HEARTBEAT\/fail/);
    });
});
