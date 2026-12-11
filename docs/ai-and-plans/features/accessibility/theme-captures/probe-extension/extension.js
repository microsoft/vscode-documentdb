/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Development-only probe. It opens one webview and writes the `--vscode-*` CSS variables that
// VS Code injects into that webview, together with the theme kind and the media-query flags,
// to `$PROBE_OUT/<PROBE_LABEL>.json`, then writes `<PROBE_LABEL>.done`.
// It is loaded with `--extensionDevelopmentPath` by `../capture-themes.mjs`; it is never packaged.

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

function html() {
    return `<!DOCTYPE html><html><body><p>probe</p><script>
    const api = acquireVsCodeApi();
    function collect() {
        const vars = {};
        const st = document.documentElement.style;
        for (let i = 0; i < st.length; i++) {
            const n = st[i];
            if (n.startsWith('--vscode-')) { vars[n] = st.getPropertyValue(n); }
        }
        const cs = getComputedStyle(document.body);
        api.postMessage({
            vars,
            bodyClass: document.body.className,
            bodyData: { ...document.body.dataset },
            fontFamily: cs.fontFamily, fontSize: cs.fontSize,
            userAgent: navigator.userAgent,
            forcedColors: matchMedia('(forced-colors: active)').matches,
            prefersContrast: matchMedia('(prefers-contrast: more)').matches,
            prefersReducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
            dpr: devicePixelRatio,
        });
    }
    window.addEventListener('load', () => setTimeout(collect, 1500));
    </script></body></html>`;
}

exports.activate = function activate(context) {
    const outDir = process.env.PROBE_OUT;
    const label = process.env.PROBE_LABEL;
    if (!outDir || !label) {
        throw new Error('PROBE_OUT and PROBE_LABEL must be set (see capture-themes.mjs).');
    }

    const panel = vscode.window.createWebviewPanel('a11yThemeProbe', 'probe', vscode.ViewColumn.One, {
        enableScripts: true,
    });
    panel.webview.html = html();
    panel.webview.onDidReceiveMessage((msg) => {
        const wb = vscode.workspace.getConfiguration('workbench');
        const win = vscode.workspace.getConfiguration('window');
        const out = {
            label,
            vscodeVersion: vscode.version,
            appName: vscode.env.appName,
            configuredTheme: wb.get('colorTheme'),
            preferredLight: wb.get('preferredLightColorTheme'),
            preferredDark: wb.get('preferredDarkColorTheme'),
            activeColorThemeKind: vscode.window.activeColorTheme.kind,
            colorCustomizations: wb.inspect('colorCustomizations'),
            iconTheme: wb.get('iconTheme'),
            autoDetectColorScheme: win.get('autoDetectColorScheme'),
            autoDetectHighContrast: win.get('autoDetectHighContrast'),
            ...msg,
        };
        fs.writeFileSync(path.join(outDir, `${label}.json`), JSON.stringify(out, null, 2));
        fs.writeFileSync(path.join(outDir, `${label}.done`), 'ok');
    });
    context.subscriptions.push(panel);
};
