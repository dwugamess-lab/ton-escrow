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

describe('part 25 round 1: Perplexity and Meta findings', () => {
    it('mainnet keeper fails red when its secret or registry is missing; REGISTRY must be a plain address', () => {
        const s = wf('keeper.yml');
        expect(s).toMatch(/\[ "\$NETWORK" = mainnet \][^\n]*\n\s+echo "::error::Mainnet keeper is not set up[^\n]*\n\s+exit 1/);
        expect((s.match(/grep -qE '\^\(\[A-Za-z0-9_-\]\{48\}\|-\?\[0-9\]\+:\[0-9a-fA-F\]\{64\}\)\$'/g) || []).length).toBe(2);
        const re = /^([A-Za-z0-9_-]{48}|-?[0-9]+:[0-9a-fA-F]{64})$/;
        expect(re.test(require('../config/registry.mainnet.json').registry)).toBe(true);
        expect(re.test(require('../config/registry.testnet.json').registry)).toBe(true);
        expect(re.test('EQ' + 'a'.repeat(46) + '\nNODE_OPTIONS=--require=/tmp/x')).toBe(false);
    });
    it('every step that holds secret words clears NODE_OPTIONS', () => {
        for (const f of ['keeper.yml', 'keyroot.yml', 'deploy-testnet.yml']) expect(wf(f)).toMatch(/NODE_OPTIONS: ''/);
    });
    it('raw scanner output cannot act as workflow commands', () => {
        const s = wf('security-scan.yml');
        expect(s).not.toMatch(/\n\s+cat reports\/misti-all\.txt\n/);
        expect((s.match(/\| sed 's\/::\/: :\/g'/g) || []).length).toBe(3);
    });
});

describe('part 25 round 1: ChatGPT D and G', () => {
    it('the Mini App build runs on its own machine; the hosting token only reaches a fresh publish job that never ran build code', () => {
        const s = wf('deploy-app.yml');
        const build = s.slice(s.indexOf('\n  build:'), s.indexOf('\n  publish:'));
        const publish = s.slice(s.indexOf('\n  publish:'));
        expect(build).toContain('npm run build');
        expect(build).not.toContain('TGCLOUD_TOKEN');
        expect(build).toMatch(/upload-artifact@[0-9a-f]{40}/);
        expect(publish).not.toContain('npm run build');
        expect(publish).toMatch(/run: npm ci --ignore-scripts\n/);
        expect(publish).toMatch(/download-artifact@[0-9a-f]{40}/);
        expect(publish.indexOf('download-artifact')).toBeLessThan(publish.indexOf('TGCLOUD_TOKEN'));
        expect(publish).toMatch(/needs: build/);
    });
    it('a TSA crash, time-out or missing report turns the scan red (after the reports are saved)', () => {
        const s = wf('security-scan.yml');
        expect((s.match(/FAILED="\$FAILED /g) || []).length).toBe(2);
        expect(s).toMatch(/echo "::error::TSA did not finish for:\$FAILED"\n\s+exit 1/);
        expect(s.slice(s.indexOf('TSA did not finish')).match(/upload-artifact@[0-9a-f]{40}[^\n]*\n\s+if: always\(\)/)).not.toBeNull();
    });
});

describe('part 25 round 2: Perplexity', () => {
    it('the publish job refuses built files with links or without index.html', () => {
        const s = wf('deploy-app.yml');
        const publish = s.slice(s.indexOf('\n  publish:'));
        expect(publish).toContain('find dist ! -type f ! -type d');
        expect(publish).toContain('test -f dist/index.html');
        expect(publish.indexOf('Check the built files')).toBeLessThan(publish.indexOf('TGCLOUD_TOKEN'));
    });
});
