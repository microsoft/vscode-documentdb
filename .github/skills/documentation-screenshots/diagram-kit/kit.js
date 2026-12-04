// Helpers for generated documentation diagrams. From a docs/<area>/images/_src/<name>.html source:
//   <link rel="stylesheet" href="../../../../.github/skills/documentation-screenshots/diagram-kit/theme.css"><script src="../../../../.github/skills/documentation-screenshots/diagram-kit/kit.js"></script>
// Write the diagram markup, then call Kit.draw(() => { ...arrows and placement... }) at the end of <body>.
(function () {
    const NS = 'http://www.w3.org/2000/svg';
    let svg, defs, gid = 0;

    function css(name) {
        return getComputedStyle(document.body).getPropertyValue(name).trim();
    }

    function overlay() {
        if (svg) return svg;
        svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('class', 'kit-arrows');
        svg.setAttribute('width', document.body.scrollWidth);
        svg.setAttribute('height', document.body.scrollHeight);
        defs = document.createElementNS(NS, 'defs');
        svg.appendChild(defs);
        document.body.appendChild(svg);
        return svg;
    }

    /** Point on an element's box in page coordinates. side: left|right|top|bottom|center|tl|tr|bl|br. */
    function anchor(sel, side = 'center', dx = 0, dy = 0) {
        const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
        if (!el) throw new Error('Kit.anchor: no element ' + sel);
        const r = el.getBoundingClientRect();
        const x = { left: r.left, right: r.right, top: r.left + r.width / 2, bottom: r.left + r.width / 2, center: r.left + r.width / 2, tl: r.left, bl: r.left, tr: r.right, br: r.right }[side];
        const y = { left: r.top + r.height / 2, right: r.top + r.height / 2, top: r.top, bottom: r.bottom, center: r.top + r.height / 2, tl: r.top, tr: r.top, bl: r.bottom, br: r.bottom }[side];
        return [x + window.scrollX + dx, y + window.scrollY + dy];
    }

    function gradient(from, to, c1, c2) {
        const g = document.createElementNS(NS, 'linearGradient');
        const id = 'kitg' + gid++;
        g.setAttribute('id', id);
        g.setAttribute('gradientUnits', 'userSpaceOnUse');
        g.setAttribute('x1', from[0]); g.setAttribute('y1', from[1]);
        g.setAttribute('x2', to[0] === from[0] && to[1] === from[1] ? to[0] + 1 : to[0]); g.setAttribute('y2', to[1]);
        for (const [o, c] of [[0, c1], [1, c2]]) {
            const s = document.createElementNS(NS, 'stop');
            s.setAttribute('offset', o); s.setAttribute('stop-color', c); g.appendChild(s);
        }
        defs.appendChild(g);
        return `url(#${id})`;
    }

    /**
     * Draw an arrow. from/to are [x, y]. Arrows are routed with right angles and rounded corners:
     *   (none): straight line (use it when from and to share an x or a y)
     *   via: [x, y]: a bend hint. If via.x equals from.x the route goes vertical first, then
     *        horizontal; otherwise horizontal to via.x, vertical to to.y, then horizontal.
     *   via + via2: horizontal, vertical at the midpoint between from.x and to.x, horizontal
     *        (or vertical-horizontal-vertical when the arrow is mostly vertical)
     *   route: [[x, y], ...]: explicit corner points between from and to (keep segments orthogonal)
     *   radius: corner radius (default 18); curve: true restores the old Bezier curve
     *   style: 'gradient' (default, brand to cyan) | 'brand' | 'muted' | 'ok' | 'stop'
     *   width: stroke width (default 10), head: arrowhead length (default 34)
     *   dashed: true for a dashed line, noHead: true for a plain connector
     */
    function arrow(from, to, o = {}) {
        overlay();
        const w = o.width ?? 10, L = o.noHead ? 0 : (o.head ?? 34), H = L * 0.62;
        const style = o.style ?? 'gradient';
        const colors = {
            gradient: [css('--brand'), css('--cyan')], brand: [css('--brand'), css('--brand')],
            muted: [css('--muted'), css('--muted')], ok: [css('--ok'), css('--ok')], stop: [css('--stop'), css('--stop')],
        }[style];

        let pts, d;
        if (o.curve) {
            pts = [from, ...(o.via2 ? [o.via, o.via2] : o.via ? [o.via] : []), to];
        } else {
            const radius = o.radius ?? 18;
            // Straight run needed before the head (head + corner + a visible gap) and after the start.
            const lim = { end: L + radius + 18, start: radius + 10 };
            pts = [from, ...orthoRoute(from, to, o, lim), to];
            pts = simplify(pts);
            // A nearly level (or plumb) dog-leg reads as a glitch: snap the start onto the end's line.
            if (!o.route && pts.length === 4) {
                const [p0, p1, p2] = pts;
                const jog = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
                if (jog < radius * 2.5) {
                    const horizontal = near(p0[1], p1[1]);
                    from = horizontal ? [from[0], to[1]] : [to[0], from[1]];
                    pts = [from, to];
                }
            }
        }
        // Tangent at the end decides the head direction; shorten the line so the head covers its end.
        const prev = pts[pts.length - 2];
        let tx = to[0] - prev[0], ty = to[1] - prev[1];
        const len = Math.hypot(tx, ty) || 1; tx /= len; ty /= len;
        const end = [to[0] - tx * L * 0.8, to[1] - ty * L * 0.8];
        if (o.curve) {
            if (o.via && o.via2) d = `M ${from} C ${o.via} ${o.via2} ${end}`;
            else if (o.via) d = `M ${from} Q ${o.via} ${end}`;
            else d = `M ${from} L ${end}`;
        } else {
            d = roundedPath([...pts.slice(0, -1), end], o.radius ?? 18);
        }
        const stroke = gradient(from, to, colors[0], colors[1]);
        const p = document.createElementNS(NS, 'path');
        p.setAttribute('d', d); p.setAttribute('fill', 'none'); p.setAttribute('stroke', stroke);
        p.setAttribute('stroke-width', w); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round');
        if (o.dashed) p.setAttribute('stroke-dasharray', `${w * 1.6} ${w * 1.6}`);
        svg.appendChild(p);
        if (!o.noHead) {
            const nx = -ty, ny = tx;
            const b = [to[0] - tx * L, to[1] - ty * L];
            const head = document.createElementNS(NS, 'path');
            head.setAttribute('d', `M ${to} L ${b[0] + nx * H} ${b[1] + ny * H} L ${b[0] - nx * H} ${b[1] - ny * H} Z`);
            head.setAttribute('fill', colors[1]);
            head.setAttribute('stroke', colors[1]);
            head.setAttribute('stroke-width', 3);
            head.setAttribute('stroke-linejoin', 'round');
            svg.appendChild(head);
        }
        return p;
    }

    const near = (a, b) => Math.abs(a - b) < 1.5;

    /**
     * Position of the middle (perpendicular) segment on one axis, between a (start) and b (end).
     * Keeps at least lim.end of straight line before the head and lim.start after the start;
     * when both don't fit, the end wins so the head never sits on a corner.
     */
    function bend(a, b, want, lim) {
        const s = Math.sign(b - a) || 1;
        let c = want;
        if ((b - c) * s < lim.end) c = b - s * lim.end;
        if ((c - a) * s < lim.start) c = a + s * lim.start;
        if ((b - c) * s < lim.end) c = b - s * lim.end;
        return c;
    }

    /** Corner points for a right-angle route from `from` to `to`. */
    function orthoRoute(from, to, o, lim) {
        if (o.route) return o.route;
        const hvh = (x) => { const c = bend(from[0], to[0], x, lim); return [[c, from[1]], [c, to[1]]]; };
        const vhv = (y) => { const c = bend(from[1], to[1], y, lim); return [[from[0], c], [to[0], c]]; };
        if (near(from[0], to[0]) || near(from[1], to[1])) {
            if (!o.via) return [];
        }
        if (!o.via) return hvh((from[0] + to[0]) / 2);
        if (o.via2) {
            const startsHorizontal = near(o.via[1], from[1]);
            const startsVertical = near(o.via[0], from[0]);
            const dx = Math.abs(to[0] - from[0]), dy = Math.abs(to[1] - from[1]);
            if (startsVertical || (!startsHorizontal && dy > dx * 1.5)) return vhv((from[1] + to[1]) / 2);
            return hvh((from[0] + to[0]) / 2);
        }
        if (near(o.via[0], from[0])) return [[from[0], to[1]]]; // vertical, then horizontal
        if (near(o.via[1], from[1]) && near(o.via[0], to[0])) return [[to[0], from[1]]]; // horizontal, then vertical
        return hvh(o.via[0]); // horizontal, vertical near via.x, horizontal
    }

    /** Drop duplicate and collinear points. */
    function simplify(pts) {
        const out = [pts[0]];
        for (let i = 1; i < pts.length; i++) {
            const p = pts[i], q = out[out.length - 1];
            if (near(p[0], q[0]) && near(p[1], q[1])) continue;
            if (out.length >= 2) {
                const r = out[out.length - 2];
                const collinear = (near(r[0], q[0]) && near(q[0], p[0])) || (near(r[1], q[1]) && near(q[1], p[1]));
                if (collinear) { out[out.length - 1] = p; continue; }
            }
            out.push(p);
        }
        return out;
    }

    /** Polyline with circular-looking rounded corners. */
    function roundedPath(pts, radius) {
        if (pts.length < 3) return `M ${pts[0]} L ${pts[pts.length - 1]}`;
        let d = `M ${pts[0]}`;
        for (let i = 1; i < pts.length - 1; i++) {
            const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
            const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
            const r = Math.min(radius, l1 / 2, l2 / 2);
            const p1 = [b[0] + ((a[0] - b[0]) / l1) * r, b[1] + ((a[1] - b[1]) / l1) * r];
            const p2 = [b[0] + ((c[0] - b[0]) / l2) * r, b[1] + ((c[1] - b[1]) / l2) * r];
            const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
            d += ` L ${p1} A ${r} ${r} 0 0 ${cross > 0 ? 1 : 0} ${p2}`;
        }
        return d + ` L ${pts[pts.length - 1]}`;
    }

    /** Absolutely position an element so its center sits at [x, y]. */
    function place(sel, at) {
        const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
        el.style.position = 'absolute';
        const r = el.getBoundingClientRect();
        el.style.left = at[0] - r.width / 2 + 'px';
        el.style.top = at[1] - r.height / 2 + 'px';
        el.style.zIndex = 2;
        return el;
    }

    /** Midpoint of a quadratic (t = 0.5) or cubic curve; for placing labels on arrows. */
    function mid(from, to, via, via2) {
        if (via && via2) return [0, 1].map((i) => 0.125 * from[i] + 0.375 * via[i] + 0.375 * via2[i] + 0.125 * to[i]);
        if (via) return [0, 1].map((i) => 0.25 * from[i] + 0.5 * via[i] + 0.25 * to[i]);
        return [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    }

    /** Run the drawing callback after fonts and layout settle, then mark the page ready. */
    function draw(fn) {
        const go = () => {
            if (location.hash.includes('dark') || location.search.includes('theme=dark')) document.body.classList.add('dark');
            hydrateIcons();
            try { fn && fn(); } finally {
                if (svg) { svg.setAttribute('height', document.body.scrollHeight); svg.style.zIndex = 0; }
                document.body.dataset.ready = '1';
            }
        };
        const start = () => (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => requestAnimationFrame(go));
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
    }

    // Minimal Fluent-style icons (24 px viewBox, currentColor).
    const icons = {
        db: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="12" cy="5.5" rx="7.5" ry="3"/><path d="M4.5 5.5v13c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-13"/><path d="M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3"/></svg>',
        laptop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/></svg>',
        table: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 4.5v15M15 4.5v15"/></svg>',
        shell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M7 10l3 2.5L7 15M12.5 15.5H17"/></svg>',
        playground: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6h12M6 10h9M8 14h8M6 18h10"/></svg>',
        doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6.5 3.5h7l4 4v13h-11z"/><path d="M13.5 3.5v4h4M9 12.5h6M9 16h6"/></svg>',
        dashboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3.5" y="3.5" width="7" height="9" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="5" rx="1.5"/><rect x="3.5" y="15.5" width="7" height="5" rx="1.5"/><rect x="13.5" y="11.5" width="7" height="9" rx="1.5"/></svg>',
        cloud: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 18.5h10.5a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6-1.2A4.6 4.6 0 0 0 7 18.5z"/></svg>',
        key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="8" cy="15" r="4.5"/><path d="M11.3 11.7L20 3M16 7l3 3M14 9l2 2"/></svg>',
        lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>',
        check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
        x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>',
        warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3.5l9.5 16.5h-19z"/><path d="M12 10v4.5M12 17.2v.3" stroke-linecap="round"/></svg>',
        refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4v4h-4"/></svg>',
        plug: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 3v5M15 3v5M6.5 8h11v3a5.5 5.5 0 0 1-11 0zM12 16.5V21"/></svg>',
        copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="8.5" y="8.5" width="12" height="12" rx="2"/><path d="M15.5 8.5v-3a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"/></svg>',
        server: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3.5" y="4" width="17" height="7" rx="1.5"/><rect x="3.5" y="13" width="17" height="7" rx="1.5"/><path d="M7 7.5h.1M7 16.5h.1" stroke-linecap="round" stroke-width="3"/></svg>',
        globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.4 3.5 5.2 3.5 8.5s-1 6.1-3.5 8.5c-2.5-2.4-3.5-5.2-3.5-8.5s1-6.1 3.5-8.5z"/></svg>',
        link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg>',
        user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1-3.6 4-5.5 7.5-5.5s6.5 1.9 7.5 5.5"/></svg>',
        tunnel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/></svg>',
        cube: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/></svg>',
        eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>',
        keyboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.1M10 10h.1M14 10h.1M18 10h.1M8 14h8"/></svg>',
        cpu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9.5 2.5V6M14.5 2.5V6M9.5 18v3.5M14.5 18v3.5M2.5 9.5H6M2.5 14.5H6M18 9.5h3.5M18 14.5h3.5"/></svg>',
        filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3.5 5h17l-6.5 8v6l-4 2v-8z"/></svg>',
    };
    function icon(name) {
        return icons[name] ?? '';
    }
    // Replace <i data-icon="name"></i> with the inline SVG.
    function hydrateIcons() {
        document.querySelectorAll('i[data-icon]').forEach((el) => { el.outerHTML = icon(el.dataset.icon); });
    }

    window.Kit = { anchor, arrow, place, mid, draw, icon, css };
})();
