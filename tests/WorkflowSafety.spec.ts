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
});
