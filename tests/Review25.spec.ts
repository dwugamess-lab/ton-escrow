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
