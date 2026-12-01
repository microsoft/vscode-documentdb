/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const {
    MARKER,
    OLD_MARKERS,
    ciReport,
    commentBody,
    parseLastFull,
    runningBody,
    withLastFull,
} = require('./ci-report.cjs');
const { prChangeStats } = require('./pr-change-stats.cjs');

const headSha = 'abcdef0123456789abcdef0123456789abcdef01';
const passedSteps = {
    l10n: 'success',
    lint: 'success',
    prettier: 'success',
    inspect: 'success',
    prove: 'success',
    'verification-tests': 'success',
    activation: 'success',
    'prove-activation': 'success',
    'host-probe': 'success',
};
const allJobs = (result) => ({ static: result, unit: result, packages: result, l1: result, l3: result });
const noFlags = { packages: false, webviewPackage: false, verification: false };
const allFlags = { packages: true, webviewPackage: true, verification: true };
const size = '### Build size\n\nNo page, activation, VSIX or other bundle size changed.';

function input(overrides) {
    return {
        tier: 'standard',
        reason: 'ready PR',
        flags: noFlags,
        headSha,
        runUrl: 'https://github.com/example/project/actions/runs/1',
        jobs: { ...allJobs('success'), packages: 'skipped' },
        steps: { inspect: 'success', activation: 'success', l10n: 'success', lint: 'success', prettier: 'success' },
        sizeSection: size,
        lastFull: null,
        ...overrides,
    };
}

function rows(body) {
    return body.match(/^\| (?!Layer|Check|-).*$/gm).slice(0, 9);
}

test('A draft PR runs static checks and unit tests only, and says why every other check was skipped', () => {
    const { body, result } = ciReport(
        input({
            tier: 'fast',
            reason: 'draft PR',
            jobs: { static: 'success', unit: 'success', packages: 'skipped', l1: 'skipped', l3: 'skipped' },
            steps: { l10n: 'success', lint: 'success', prettier: 'success' },
            sizeSection: null,
        }),
    );
    assert.equal(result, 'passed');
    assert.ok(
        body.startsWith(`${MARKER}\n## ✅ CI passed: fast tier (draft PR)\n\nCommit \`abcdef0\`, [workflow run](`),
    );
    assert.deepEqual(rows(body), [
        '| Static checks | ✅ passed | every push |',
        '| Unit tests | ✅ passed | every push |',
        '| npm packages: verify tarballs | ⏭️ skipped | draft PR; runs once the PR is marked ready |',
        '| VSIX: inspect contents | ⏭️ skipped | draft PR; runs once the PR is marked ready |',
        '| VSIX: self-test of the checks | ⏭️ skipped | draft PR; runs once the PR is marked ready |',
        '| VSIX: activate in VS Code | ⏭️ skipped | draft PR; runs once the PR is marked ready |',
        '| VSIX: self-test of the activation check | ⏭️ skipped | draft PR; runs once the PR is marked ready |',
        '| Webview host in unbundled extensions | ⏭️ skipped | draft PR; runs once the PR is marked ready |',
        '| E2E | ⏭️ not available yet | arrives with the E2E iteration (full tier) |',
    ]);
    assert.ok(body.includes('| Layer | Result | Ran or skipped because |'));
    assert.ok(
        body.includes(
            '**Full run:** add the `ci:full-requested` label to run every layer once on the current commit.<br>No full run yet.',
        ),
    );
    assert.ok(body.includes('| Prettier formatting | ✅ Passed | Nothing to fix |'));
    assert.ok(body.includes('### PR change stats\n\nUnavailable; see the PR report job log.'));
    assert.ok(body.includes('### Build size\n\nNot measured: draft PR; runs once the PR is marked ready.'));
    assert.ok(OLD_MARKERS.every((marker) => !body.includes(marker)));
});

test('A ready PR names the paths behind each path-scoped check and keeps the last full run', () => {
    const lastFull = { sha: '1234567890abcdef1234567890abcdef12345678', result: 'passed' };
    const { body, result } = ciReport(
        input({
            flags: { packages: true, webviewPackage: false, verification: false },
            jobs: allJobs('success'),
            lastFull,
        }),
    );
    assert.equal(result, 'passed');
    assert.deepEqual(rows(body).slice(2, 8), [
        '| npm packages: verify tarballs | ✅ passed | `packages/**`, `package-lock.json` or the CI workflow changed |',
        '| VSIX: inspect contents | ✅ passed | ready PR |',
        '| VSIX: self-test of the checks | ⏭️ skipped | no change to `build/verification/**`, `build/vite/**`, the Vite configs, `package-lock.json` or the CI workflow |',
        '| VSIX: activate in VS Code | ✅ passed | ready PR |',
        '| VSIX: self-test of the activation check | ⏭️ skipped | no change to `build/verification/**`, `build/vite/**`, the Vite configs, `package-lock.json` or the CI workflow |',
        '| Webview host in unbundled extensions | ⏭️ skipped | no change to `packages/vscode-ext-webview/**`, `package-lock.json` or the CI workflow |',
    ]);
    assert.ok(body.includes(`<!-- last-full: ${lastFull.sha} passed -->`));
    assert.ok(body.includes('Last full run: ✅ passed on `1234567`.'));
    assert.deepEqual(parseLastFull(body), lastFull);
    assert.ok(body.includes(`\n${size}\n`));
});

test('A full run runs every layer, records itself and drops the request line', () => {
    const { body, result } = ciReport(
        input({
            tier: 'full',
            reason: 'full run requested by @octocat for abcdef0',
            flags: allFlags,
            jobs: allJobs('success'),
            steps: passedSteps,
            lastFull: { sha: '1234567890abcdef1234567890abcdef12345678', result: 'failed' },
        }),
    );
    assert.equal(result, 'passed');
    assert.ok(body.includes('## ✅ CI passed: full tier (full run requested by @octocat for abcdef0)'));
    assert.deepEqual(
        rows(body)
            .slice(0, 8)
            .map((row) => row.split(' | ').slice(1).join(' | ')),
        [
            '✅ passed | every push |',
            '✅ passed | every push |',
            ...Array.from({ length: 6 }, () => '✅ passed | full run requested |'),
        ],
    );
    assert.deepEqual(parseLastFull(body), { sha: headSha, result: 'passed', runUrl: input().runUrl });
    assert.ok(!body.includes('**Full run:**'));
});

test('A standard run after a full run keeps its requester and link, and the old marker still parses', () => {
    const fullRunUrl = 'https://github.com/example/project/actions/runs/7';
    const full = ciReport(
        input({
            tier: 'full',
            reason: 'full run requested by @octocat for abcdef0',
            requester: 'octocat',
            runUrl: fullRunUrl,
            flags: allFlags,
            jobs: allJobs('success'),
            steps: passedSteps,
        }),
    );
    const lastFull = parseLastFull(full.body);
    assert.deepEqual(lastFull, { sha: headSha, result: 'passed', requester: 'octocat', runUrl: fullRunUrl });
    const { body } = ciReport(input({ headSha: 'feedface'.repeat(5), lastFull }));
    assert.ok(body.includes(`<!-- last-full: ${headSha} passed by=octocat run=${fullRunUrl} -->`));
    assert.ok(body.includes(`Last full run: ✅ passed on \`abcdef0\`, requested by @octocat, [run](${fullRunUrl}).`));
    assert.deepEqual(parseLastFull(body), lastFull);

    assert.deepEqual(parseLastFull(`${MARKER}\n<!-- last-full: ${headSha} failed -->`), {
        sha: headSha,
        result: 'failed',
    });
    const unsafe = ciReport(
        input({ tier: 'full', requester: 'x --> y', runUrl: 'https://example.com/a) <b>', jobs: allJobs('success') }),
    );
    assert.ok(unsafe.body.includes(`<!-- last-full: ${headSha} passed -->`));
});

test('Failures show the fix hint, and a check after a failed step is reported as not run', () => {
    const { body, result } = ciReport(
        input({
            flags: { ...noFlags, verification: true },
            jobs: { ...allJobs('failure'), unit: 'success', packages: 'skipped', l3: 'success' },
            steps: { ...passedSteps, lint: 'failure', inspect: 'failure', prove: '', 'verification-tests': '' },
        }),
    );
    assert.equal(result, 'failed');
    assert.ok(body.startsWith(`${MARKER}\n## ❌ CI failed: standard tier (ready PR)`));
    assert.deepEqual(rows(body).slice(0, 5), [
        '| Static checks | ❌ failed | every push |',
        '| Unit tests | ✅ passed | every push |',
        '| npm packages: verify tarballs | ⏭️ skipped | no change to `packages/**`, `package-lock.json` or the CI workflow |',
        '| VSIX: inspect contents | ❌ failed | ready PR |',
        '| VSIX: self-test of the checks | ⚠️ not run | an earlier job or step failed |',
    ]);
    assert.ok(body.includes('| ESLint | ❌ Failed | Run `npm run lint` and fix the reported issues. |'));
    assert.ok(body.includes('| Localization (`l10n`) | ✅ Passed | Nothing to fix |'));
});

test('Packaging that failed while the other jobs passed leaves the VSIX checks not run, and says why sizes are missing', () => {
    const { body, result } = ciReport(
        input({
            jobs: { static: 'success', unit: 'success', packages: 'skipped', l1: 'skipped', l3: 'skipped' },
            steps: { l10n: 'success', lint: 'success', prettier: 'success' },
            sizeSection: null,
        }),
    );
    assert.equal(result, 'failed');
    assert.ok(rows(body).includes('| VSIX: inspect contents | ⚠️ not run | an earlier job or step failed |'));
    assert.ok(rows(body).includes('| VSIX: activate in VS Code | ⚠️ not run | an earlier job or step failed |'));
    assert.ok(body.includes('Not measured: the VSIX inspection did not write a size section; see the workflow run.'));
});

test('A failed unit test run fails the report and leaves the code quality table as it was', () => {
    const changeStatsSection = '### PR change stats\n\nNo files changed since the merge base.';
    const { body, result } = ciReport(
        input({ jobs: { ...allJobs('success'), unit: 'failure', packages: 'skipped' }, changeStatsSection }),
    );
    assert.equal(result, 'failed');
    assert.deepEqual(rows(body).slice(0, 2), [
        '| Static checks | ✅ passed | every push |',
        '| Unit tests | ❌ failed | every push |',
    ]);
    assert.ok(body.includes('| ESLint | ✅ Passed | Nothing to fix |'));
    assert.ok(body.includes(`\n${changeStatsSection}\n\n${size}\n`));
    const missing = ciReport(input({ jobs: { ...allJobs('success'), static: 'cancelled' }, steps: {} })).body;
    assert.ok(missing.includes('| ESLint | ⏭️ Not run | Did not run; see the Static checks row above |'));
});

test('PR stats use the whole diff from the merge base and keep unrelated churn out of code totals', (context) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-report-test-'));
    context.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
    const git = (...args) =>
        execFileSync(
            'git',
            [
                '-c',
                'user.name=CI Report Test',
                '-c',
                'user.email=ci-report@example.test',
                '-c',
                'commit.gpgsign=false',
                '-c',
                `core.hooksPath=${path.join(cwd, 'disabled-hooks')}`,
                ...args,
            ],
            { cwd, encoding: 'utf8' },
        ).trim();
    const write = (file, contents) => {
        const absolute = path.join(cwd, file);
        fs.mkdirSync(path.dirname(absolute), { recursive: true });
        fs.writeFileSync(absolute, contents);
    };
    const commit = (message) => {
        git('add', '--all');
        git('commit', '-qm', message);
        return git('rev-parse', 'HEAD');
    };

    git('init', '-q');
    git('symbolic-ref', 'HEAD', 'refs/heads/main');
    write('main.ts', 'alpha\nbeta\ngamma\n');
    write('packages/pkg/src/move.ts', 'move this\nand this\n');
    write('api/src/remove.ts', 'remove\nthese\nlines\n');
    write('src/rename.ts', 'rename without edits\nstill production code\n');
    commit('Common ancestor');
    git('branch', 'pr');
    write('src/base-only.ts', 'not in this PR\n');
    const base = commit('Base branch advances');

    git('switch', '-q', 'pr');
    write('main.ts', 'alpha\ndelta\nepsilon\ngamma\n');
    git('mv', 'src/rename.ts', 'src/renamed.ts');
    fs.unlinkSync(path.join(cwd, 'api/src/remove.ts'));
    commit('First PR commit');
    fs.mkdirSync(path.join(cwd, 'packages/pkg/test'));
    git('mv', 'packages/pkg/src/move.ts', 'packages/pkg/test/move.ts');
    write('src/note[&].test.ts', 'test\n'.repeat(4));
    for (const suffix of ['a', 'b', 'c']) write(`src/small-${suffix}.test.ts`, 'test\n');
    write('packages/pkg/type-tests/small.ts', 'type assertion\n');
    write('docs/user-manual/guide.md', 'guide\n');
    write('docs/ai-and-plans/notes.md', 'plan\n'.repeat(10));
    write('packages/pkg/package-lock.json', '{}\n');
    write('l10n/bundle.l10n.json', '{}\n');
    write('resources/picture.png', Buffer.from([0, 1, 2]));
    const head = commit('Second PR commit');

    const section = prChangeStats(base, head, cwd);
    assert.match(section, /\| Production code \| 4 \| 2 \| 6 \| -4 \|/);
    assert.match(section, /\| Tests and fixtures \| 6 \| 10 \| 0 \| \+10 \|/);
    assert.match(section, /\| Other Markdown \| 1 \| 1 \| 0 \| \+1 \|/);
    assert.match(section, /\| Planning and review notes \| 1 \| 10 \| 0 \| \+10 \|/);
    assert.match(section, /\| Generated files and lockfiles \| 2 \| 2 \| 0 \| \+2 \|/);
    assert.match(section, /\| Other files \| 1 \| 0 \| 0 \| 0 \|/);
    assert.match(section, /1 binary file\(s\) counted as files only/);
    assert.match(section, /<summary>Review hotspots.*<\/summary>\n\n- <code>src\/note&#91;&#38;&#93;.test.ts/);
    assert.equal(section.match(/^- <code>/gm).length, 5);
    assert.ok(section.includes('<code>api/src/remove.ts</code>: +0 / -3'));
    assert.doesNotMatch(section, /base-only|\/move\.ts|renamed\.ts|notes\.md/);
    assert.match(prChangeStats(base, base, cwd), /No files changed since the merge base/);
    assert.throws(() => prChangeStats('--HEAD', head, cwd), /require full base and head commit SHAs/);
});

test('A cancelled run reports cancelled layers', () => {
    const { body, result } = ciReport(
        input({
            jobs: { static: 'success', unit: 'success', packages: 'skipped', l1: 'cancelled', l3: 'cancelled' },
            steps: { l10n: 'success', lint: 'success', prettier: 'success', inspect: 'success' },
        }),
    );
    assert.equal(result, 'cancelled');
    assert.ok(body.includes('## 🚫 CI cancelled: standard tier (ready PR)'));
    assert.ok(rows(body).includes('| VSIX: activate in VS Code | 🚫 cancelled | ready PR |'));
});

test('A running report hides the previous results, names them and keeps the last full run', () => {
    const lastFull = { sha: headSha, result: 'passed', requester: 'octocat', runUrl: input().runUrl };
    const previous = ciReport(input({ jobs: { ...allJobs('failure'), packages: 'skipped' }, lastFull })).body;
    const runUrl = 'https://github.com/example/project/actions/runs/2';
    const body = runningBody({
        tier: 'standard',
        reason: 'ready PR',
        headSha: 'feedface'.repeat(5),
        runUrl,
        existingBody: previous,
    });
    assert.ok(body.startsWith(`${MARKER}\n<!-- last-full: ${headSha} passed by=octocat run=`));
    assert.ok(body.includes('## ⏳ CI running: standard tier (ready PR)'));
    assert.ok(body.includes(`Commit \`feedfac\`. [Follow the workflow run](${runUrl})`));
    assert.ok(body.includes('Previous result: ❌ failed on `abcdef0`.'));
    assert.ok(body.includes('Last full run: ✅ passed on `abcdef0`, requested by @octocat'));
    assert.ok(!body.includes('| Layer |'));
    assert.deepEqual(parseLastFull(body), lastFull);

    const full = runningBody({
        tier: 'full',
        reason: 'full run requested by @octocat for feedfac',
        headSha,
        runUrl,
        existingBody: undefined,
    });
    assert.ok(full.includes('No previous result.'));
    assert.ok(!full.includes('**Full run:**'));
    const superseded = runningBody({ tier: 'standard', reason: 'ready PR', headSha, runUrl, existingBody: body });
    assert.ok(superseded.includes('The previous run, on `feedfac`, did not report a result.'));

    const finished = ciReport(input({ lastFull: parseLastFull(body) })).body;
    assert.deepEqual(parseLastFull(finished), lastFull);
});

test('A full run that finished after a newer push updates only the last full run', () => {
    const newer = ciReport(input({ headSha: 'feedface'.repeat(5) })).body;
    const updated = withLastFull(newer, { sha: headSha, result: 'failed' });
    assert.deepEqual(parseLastFull(updated), { sha: headSha, result: 'failed' });
    assert.ok(updated.includes('Last full run: ❌ failed on `abcdef0`.'));
    assert.equal(
        updated.replace(/<!-- last-full: .* -->\n/, '').replace(/<br>Last full run: .*$/m, '<br>No full run yet.'),
        newer,
    );
    const again = withLastFull(updated, { sha: 'feedface'.repeat(5), result: 'passed' });
    assert.equal(again.match(/<!-- last-full:/g).length, 1);
    assert.deepEqual(parseLastFull(again), { sha: 'feedface'.repeat(5), result: 'passed' });
    assert.equal(parseLastFull('no marker'), null);
});

test('A run for an older commit posts only a full run record, and nothing else', () => {
    const fullInput = input({ tier: 'full', requester: 'octocat', flags: allFlags, jobs: allJobs('success') });
    const full = ciReport({ ...fullInput, steps: passedSteps });
    const standard = ciReport(input());
    assert.equal(commentBody(standard, undefined, false), standard.body);
    assert.equal(commentBody(standard, undefined, true), null);
    assert.equal(commentBody(standard, standard.body, true), null);

    const minimal = commentBody(full, undefined, true);
    assert.equal(
        minimal,
        [
            MARKER,
            `<!-- last-full: ${headSha} passed by=octocat run=${fullInput.runUrl} -->`,
            '',
            '**Full run:** add the `ci:full-requested` label to run every layer once on the current commit.<br>' +
                `Last full run: ✅ passed on \`abcdef0\`, requested by @octocat, [run](${fullInput.runUrl}).`,
        ].join('\n'),
    );
    assert.equal(commentBody(full, standard.body, true), withLastFull(standard.body, full.fullRun));
    const next = ciReport(input({ headSha: 'feedface'.repeat(5), lastFull: parseLastFull(minimal) }));
    assert.deepEqual(parseLastFull(next.body), full.fullRun);
});
