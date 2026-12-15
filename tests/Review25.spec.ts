// Whole-system review part 25 (workflows): source checks for the fixes.
import { readFileSync } from 'fs';

const wf = (n: string) => readFileSync(__dirname + '/../.github/workflows/' + n, 'utf8');

describe('part 25: workflows', () => {
    it('GitHub Pages: only the deploy job can publish; the build job (npm install) is read-only', () => {
        const s = wf('deploy-pages.yml');
        const top = s.slice(0, s.indexOf('jobs:'));
        expect(top).not.toMatch(/pages: write|id-token: write/);
        const build = s.slice(s.indexOf('  build:'), s.indexOf('  deploy:'));
        expect(build).not.toMatch(/write/);
        const deploy = s.slice(s.indexOf('  deploy:'));
        expect(deploy).toMatch(/pages: write/);
        expect(deploy).toMatch(/id-token: write/);
        expect(deploy).not.toMatch(/run: echo[^\n]*\$\{\{/);
    });
    it('TSA is pinned to one release and checked against a hash kept in the repo', () => {
        const s = wf('security-scan.yml');
        expect(s).toMatch(/gh release download v\d+\.\d+\.\d+ -R espritoxyz\/tsa/);
        expect(s).toMatch(/echo '[0-9a-f]{64} {2}\/tmp\/tsa\/tsa-cli\.jar' \| sha256sum -c -/);
    });
});

describe('part 25: the 8 AIs\' workflow findings', () => {
    it('jobs that hold wallet secrets or publish the app only run for main, even when started by hand', () => {
        for (const f of ['keeper.yml', 'keyroot.yml', 'deploy-testnet.yml', 'deploy-app.yml', 'deploy-pages.yml'])
            expect(wf(f)).toMatch(/\n    if: github\.ref == 'refs\/heads\/main'/);
    });
    it('no workflow runs a tool through plain npx (it could fetch a package from npm while secrets are in reach)', () => {
        for (const f of ['keeper.yml', 'keyroot.yml', 'deploy-testnet.yml', 'security-scan.yml', 'deploy-pages.yml'])
            expect(wf(f)).not.toMatch(/\bnpx (?!--no-install)/);
        expect(wf('deploy-app.yml')).not.toMatch(/\bnpx (?!--no-install)/);
    });
    it('app builds install without scripts and without the API key in reach', () => {
        for (const f of ['deploy-app.yml', 'deploy-pages.yml']) {
            const s = wf(f);
            expect(s).toMatch(/- name: Install\n\s+(if: [^\n]+\n\s+)?run: npm ci --ignore-scripts\n/);
            expect(s).not.toMatch(/run: \|\n\s+npm ci\n/);
        }
    });
    it('testnet deploy and testnet keeper share one queue (same wallet)', () => {
        expect(wf('deploy-testnet.yml')).toMatch(/group: keeper-testnet/);
        expect(wf('keeper.yml')).toMatch(/group: keeper-\$\{\{ matrix\.network \}\}/);
    });
    it('Souffle is one exact file checked against an in-repo SHA-256 before the root install; Misti must produce a report; jobs have time limits', () => {
        const s = wf('security-scan.yml');
        expect(s).toMatch(/echo '[0-9a-f]{64} {2}\/tmp\/souffle\/[^']+\.deb' \| sha256sum -c -\n\s+sudo apt-get update/);
        expect(s).toMatch(/Misti did not run/);
        expect((s.match(/timeout-minutes:/g) || []).length).toBeGreaterThanOrEqual(2);
    });
});
