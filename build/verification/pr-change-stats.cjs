/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const { execFileSync } = require('node:child_process');

const AREAS = {
    code: 'Production code',
    tests: 'Tests and fixtures',
    markdown: 'Other Markdown',
    plans: 'Planning and review notes',
    generated: 'Generated files and lockfiles',
    other: 'Other files',
};

function area(path) {
    if (/(^|\/)(package-lock\.json|bundle\.l10n\.json|generated\.ts)$/.test(path)) return 'generated';
    if (/\.md$/i.test(path)) return path.startsWith('docs/ai-and-plans/') ? 'plans' : 'markdown';
    if (
        /(^|\/)(tests?|type-tests|__tests__|__fixtures__|__snapshots__)\//.test(path) ||
        /\.(test|spec)\.[cm]?[jt]sx?$/.test(path) ||
        /^build\/verification\/.+\/tests\.cjs$/.test(path)
    ) {
        return 'tests';
    }
    if (
        path === 'main.ts' ||
        (/^(src|api\/src|packages\/[^/]+\/src)\//.test(path) && /\.(?:[cm]?[jt]sx?|s?css)$/.test(path))
    ) {
        return 'code';
    }
    return 'other';
}

function numstat(output) {
    if (!output) return [];
    const records = output.split('\0');
    records.pop();
    const files = [];
    for (let i = 0; i < records.length; i++) {
        const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(records[i]);
        if (!match) throw new Error('Invalid git numstat record');
        const [, added, removed, path] = match;
        // With -z a rename has an empty path field followed by two NUL-terminated paths.
        const previousPath = path ? null : records[++i];
        const currentPath = path || records[++i];
        if (!currentPath || (!path && !previousPath)) throw new Error('Missing path in git numstat record');
        files.push({
            path: currentPath,
            previousPath,
            added: added === '-' ? null : Number(added),
            removed: removed === '-' ? null : Number(removed),
        });
    }
    return files;
}

const formatNumber = new Intl.NumberFormat('en-US');
const number = (value) => formatNumber.format(value);
const net = (value) => `${value > 0 ? '+' : ''}${number(value)}`;

function displayPath(path) {
    const shortened = path.length > 200 ? `${path.slice(0, 197)}...` : path;
    return JSON.stringify(shortened)
        .slice(1, -1)
        .replace(/[^a-zA-Z0-9./-]/gu, (character) => `&#${character.codePointAt(0)};`);
}

function prChangeStats(baseSha, headSha, cwd) {
    if (![baseSha, headSha].every((sha) => /^[a-f0-9]{40}$/.test(sha))) {
        throw new Error('PR change stats require full base and head commit SHAs');
    }
    const diff = (renameFlag) =>
        numstat(
            execFileSync(
                'git',
                [
                    '--no-pager',
                    'diff',
                    '--numstat',
                    '-z',
                    '--no-ext-diff',
                    '--no-textconv',
                    '--ignore-submodules=none',
                    renameFlag,
                    `${baseSha}...${headSha}`,
                    '--',
                ],
                { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 45_000 },
            ),
        );
    const files = diff('--find-renames');
    const title = '### PR change stats';
    if (files.length === 0) return `${title}\n\nNo files changed since the merge base.`;

    const totals = new Map(Object.keys(AREAS).map((key) => [key, { files: 0, added: 0, removed: 0 }]));
    function count(key, file) {
        const total = totals.get(key);
        total.files++;
        total.added += file.added ?? 0;
        total.removed += file.removed ?? 0;
    }

    let unpaired;
    const hotspots = [];
    let binaries = 0;
    for (const file of files) {
        const key = area(file.path);
        const previousArea = file.previousPath ? area(file.previousPath) : key;
        if (previousArea !== key) {
            // Count a move between areas as shrinkage in the old area and growth in the new one.
            unpaired ??= new Map(diff('--no-renames').map((entry) => [entry.path, entry]));
            count(previousArea, unpaired.get(file.previousPath));
            count(key, unpaired.get(file.path));
        } else {
            count(key, file);
        }
        if (file.added === null) binaries++;
        const churn = (file.added ?? 0) + (file.removed ?? 0);
        if (churn > 0 && (key === 'code' || key === 'tests' || previousArea === 'code' || previousArea === 'tests')) {
            hotspots.push({ ...file, churn });
        }
    }

    const lines = [
        title,
        '',
        '| Area | Files changed | Lines added | Lines removed | Net lines |',
        '|---|---:|---:|---:|---:|',
        ...[...totals].map(
            ([key, { files, added, removed }]) =>
                `| ${AREAS[key]} | ${number(files)} | ${number(added)} | ${number(removed)} | ${net(added - removed)} |`,
        ),
        '',
        '_Whole PR since the merge base. Net is added minus removed. Moves between areas count in both._',
    ];
    if (binaries) lines.push('', `_${number(binaries)} binary file(s) counted as files only._`);
    if (hotspots.length) {
        lines.push('', '<details>', '<summary>Review hotspots: most changed code and test files</summary>', '');
        for (const { path, added, removed } of hotspots.sort((a, b) => b.churn - a.churn).slice(0, 5)) {
            lines.push(`- <code>${displayPath(path)}</code>: +${number(added)} / -${number(removed)}`);
        }
        lines.push('', '</details>');
    }
    return lines.join('\n');
}

module.exports = { prChangeStats };
