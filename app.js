/* app.js — user interface of the Thermal FEM Tutor.
 * All numbers come from thermal-core.js (deterministic, no AI / network calls). */
(function () {
  'use strict';
  const { fmt, T, TD, texNum, texPar, renderMatrix, table, esc, typeset, colorAt, rgb, legendGradient } = FEM;
  const tx = String.raw;
  const $ = (s, r) => (r || document).querySelector(s);
  const STORE = 'thermal-tutor-model-v1';

  const UNIT_PRESETS = {
    'in-Btu/h-F': { L: 'in', E: 'Btu/h', T: '°F', label: 'US: in, Btu/h, °F' },
    'ft-Btu/h-F': { L: 'ft', E: 'Btu/h', T: '°F', label: 'US: ft, Btu/h, °F' },
    'ft-Btu/s-F': { L: 'ft', E: 'Btu/s', T: '°F', label: 'US: ft, Btu/s, °F' },
    'm-W-C': { L: 'm', E: 'W', T: '°C', label: 'SI: m, W, °C' },
    'm-W-K': { L: 'm', E: 'W', T: 'K', label: 'SI: m, W, K' },
    'mm-W-C': { L: 'mm', E: 'W', T: '°C', label: 'SI: mm, W, °C' },
  };
  const PAGES = [
    { id: 'model', t: 'Model definition', need: null },
    { id: 'shape', t: 'Shape functions & [B]', need: 'K' },
    { id: 'elem', t: 'Element [k] and {f}', need: 'K' },
    { id: 'assembly', t: 'Global assembly', need: 'K' },
    { id: 'bc', t: 'Boundary conditions', need: 'Kff' },
    { id: 'solve', t: 'Nodal temperatures', need: 'Kff' },
    { id: 'flux', t: 'Heat flux & energy balance', need: 'T' },
    { id: 'results', t: 'Temperature & flux plots', need: 'T' },
  ];
  const S = { model: null, R: null, page: 'model', sel: 0, asm: 0, focus: false, caseId: '', show: { node: true, elem: true, bcs: true }, iso: true, arrows: true };

  /* ---------------- helpers ---------------- */
  const deep = (o) => JSON.parse(JSON.stringify(o));
  const tiny = (v, ref) => (Math.abs(v) <= 1e-9 * Math.max(1e-300, Math.abs(ref)) ? 0 : v);
  const U = () => S.model.units;
  const is1 = () => S.model.dim !== '2D';
  // compound unit: heat-rate unit E divided by the given denominator, e.g. Btu/h ÷ (in·°F) → Btu/(h·in·°F)
  const per = (den) => {
    const E = U().E, k = E.indexOf('/');
    return k > 0 ? `${E.slice(0, k)}/(${E.slice(k + 1)}·${den})` : `${E}/${den.includes('·') ? '(' + den + ')' : den}`;
  };
  const u_k = () => per(`${U().L}·${U().T}`);
  const u_h = () => per(`${U().L}²·${U().T}`);
  const u_Q = () => per(`${U().L}³`);
  const u_q = () => per(`${U().L}²`);
  const u_K = () => per(U().T);
  // unit string → KaTeX (handles ·, ², ³ that \text{} cannot typeset)
  const tu = (str) => '\\text{' + String(str).replace(/·/g, '}\\cdot\\text{').replace(/²/g, '}^2\\text{').replace(/³/g, '}^3\\text{') + '}';
  const tl = (d) => `T<sub>${d + 1}</sub>`; // node temperature label
  const tlt = (d) => `T_{${d + 1}}`;
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ model: S.model, caseId: S.caseId })); } catch (e) { /* ignore */ } };
  const n1 = (x, o) => Object.assign({ x, fixT: false, T: 0, Q: 0, hEnd: 0, TinfEnd: 0, qEnd: 0 }, o || {});
  const n2 = (x, y, o) => Object.assign({ x, y, fixT: false, T: 0, Q: 0 }, o || {});

  function avail(p) {
    const R = S.R;
    if (!p.need) return true;
    if (p.need === 'K') return !!R.K;
    if (p.need === 'Kff') return !!R.Kff;
    return !!R.T;
  }
  function head(k, title, lead) {
    return `<div class="kicker">Step ${k}</div><div class="page-h"><h2>${title}</h2><span class="badge">${is1() ? '1D two-node elements' : '2D linear triangles'}</span></div><p class="lead">${lead}</p>`;
  }
  function pager() {
    const i = PAGES.findIndex((p) => p.id === S.page);
    const prev = PAGES[i - 1], next = PAGES[i + 1];
    return `<div class="pager">${prev ? `<button class="btn" data-go="${prev.id}">← ${prev.t}</button>` : '<span></span>'}${next && avail(next) ? `<button class="btn primary" data-go="${next.id}">${next.t} →</button>` : '<span></span>'}</div>`;
  }
  function msgs(withWarnings) {
    const R = S.R;
    let h = '';
    if (R.errors.length) h += `<div class="msg bad"><b>The model cannot be solved yet:</b><ul>${R.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>`;
    if (withWarnings && R.warnings.length) h += `<div class="msg warn"><b>Warnings:</b><ul>${R.warnings.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>`;
    return h;
  }
  function elemChooser() {
    const R = S.R, ne = R.elements.length;
    if (ne > 24) {
      let h = `<div class="chips"><span class="note">Inspect element</span><button class="btn small" data-selstep="-1">◀</button><select data-selbox>`;
      R.elements.forEach((e, k) => (h += `<option value="${k}"${k === S.sel ? ' selected' : ''}>Element ${k + 1} (nodes ${e.ids.join(', ')})</option>`));
      return h + `</select><button class="btn small" data-selstep="1">▶</button></div>`;
    }
    let h = '<div class="chips"><span class="note">Inspect element:</span>';
    R.elements.forEach((e, k) => (h += `<button class="chip${k === S.sel ? ' on' : ''}" data-sel="${k}">${k + 1}</button>`));
    return h + '</div>';
  }
  function niceTicks(a, b, n) {
    if (a === b) { a -= 1; b += 1; }
    const span = b - a, step0 = span / (n || 5);
    const mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const st = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) || 10 * mag;
    const t0 = Math.floor(a / st) * st, t1 = Math.ceil(b / st) * st;
    const out = [];
    for (let v = t0; v <= t1 + st * 1e-9; v += st) out.push(+v.toPrecision(12));
    return out;
  }

  /* ================================================================ *
   * drawings
   * ================================================================ */
  function draw1D(o) {
    o = o || {};
    const m = S.model, R = S.R, nodes = m.nodes;
    const good = nodes.map((n) => n && isFinite(n.x));
    const xs = nodes.filter((n, i) => good[i]).map((n) => n.x);
    if (!xs.length) return '<div class="note">Add nodes to see the model.</div>';
    const W = 700, padL = 70, padR = 70, H = 210, yc = 104, hh = 16;
    let x0 = Math.min(...xs), x1 = Math.max(...xs);
    if (x1 === x0) x1 = x0 + 1;
    const X = (x) => padL + ((x - x0) / (x1 - x0)) * (W - padL - padR);
    const temps = o.temps && R.T ? R.T : null;
    let tmin = 0, tmax = 1;
    if (temps) { tmin = Math.min(...temps); tmax = Math.max(...temps); if (tmax - tmin < 1e-12) { tmin -= 1; tmax += 1; } }
    const id = 'r' + Math.random().toString(36).slice(2, 7);
    let g = `<svg class="fig" viewBox="0 0 ${W} ${H}" role="img" aria-label="1D thermal model"><defs>
      <marker id="${id}a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" style="fill:var(--load)"/></marker>
      <marker id="${id}c" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" style="fill:var(--deform)"/></marker>
      <marker id="${id}q" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" style="fill:#d97706"/></marker>`;
    // gradients for temperature colouring
    const els = (m.elements || []).map((e, k) => {
      const ids = (e.n || []).map(Number);
      const valid = ids.length === 2 && ids.every((v) => Number.isInteger(v) && v >= 1 && v <= nodes.length && good[v - 1]) && ids[0] !== ids[1];
      return { k, ids, valid, e };
    });
    if (temps) els.forEach((q) => {
      if (!q.valid) return;
      const [a, b] = q.ids.map((v) => v - 1);
      const left = nodes[a].x <= nodes[b].x ? a : b, right = left === a ? b : a;
      g += `<linearGradient id="${id}g${q.k}" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="${rgb(colorAt((temps[left] - tmin) / (tmax - tmin), 'thermal'))}"/><stop offset="1" stop-color="${rgb(colorAt((temps[right] - tmin) / (tmax - tmin), 'thermal'))}"/></linearGradient>`;
    });
    g += '</defs>';
    els.forEach((q) => {
      if (!q.valid) return;
      const [a, b] = q.ids.map((v) => nodes[v - 1].x);
      const xa = X(Math.min(a, b)), xb = X(Math.max(a, b));
      const sel = q.k === S.sel && o.select !== false;
      const fill = temps ? `url(#${id}g${q.k})` : q.e.Q ? 'rgba(217,119,6,.18)' : 'var(--e-fill)';
      g += `<rect class="el" data-e="${q.k}" x="${xa.toFixed(1)}" y="${yc - hh}" width="${(xb - xa).toFixed(1)}" height="${2 * hh}" style="fill:${fill};stroke:${sel ? 'var(--ink)' : 'var(--accent)'};stroke-width:${sel ? 2.4 : 1.2};cursor:pointer"><title>Element ${q.k + 1}: nodes ${q.ids.join(', ')}</title></rect>`;
      const cx = (xa + xb) / 2;
      if (S.show.elem) g += `<circle cx="${cx}" cy="${yc - hh - 30}" r="9" style="fill:var(--panel);stroke:var(--accent)"/><text x="${cx}" y="${yc - hh - 26.5}" font-size="10.5" font-weight="700" text-anchor="middle" style="fill:var(--accent)">${q.k + 1}</text>`;
      if (S.show.bcs && !temps) {
        if (q.e.h > 0) {
          // lateral convection: small wavy lines above and below
          for (let s = xa + 10; s < xb - 6; s += 22) {
            g += `<path d="M${s},${yc - hh - 4} q3,-5 6,0 t6,0" style="fill:none;stroke:var(--deform);stroke-width:1.3"/>`;
            g += `<path d="M${s},${yc + hh + 6} q3,-5 6,0 t6,0" style="fill:none;stroke:var(--deform);stroke-width:1.3"/>`;
          }
        }
        if (q.e.q) {
          const sgn = q.e.q > 0 ? 1 : -1;
          for (let s = xa + 14; s < xb - 6; s += 26)
            g += sgn > 0 ? `<line x1="${s}" y1="${yc + hh + 22}" x2="${s}" y2="${yc + hh + 3}" style="stroke:var(--load);stroke-width:1.3" marker-end="url(#${id}a)"/>` : `<line x1="${s}" y1="${yc + hh + 3}" x2="${s}" y2="${yc + hh + 22}" style="stroke:var(--load);stroke-width:1.3" marker-end="url(#${id}a)"/>`;
        }
        if (q.e.Q) g += `<text x="${cx}" y="${yc + 4}" font-size="10.5" text-anchor="middle" style="fill:#b45309;font-weight:600">Q̇</text>`;
      }
    });
    nodes.forEach((n, i) => {
      if (!good[i]) return;
      const x = X(n.x);
      g += `<circle cx="${x}" cy="${yc}" r="3.6" style="fill:var(--ink)"/>`;
      if (S.show.node) g += `<text x="${x}" y="${yc + hh + 40}" font-size="12" font-weight="700" text-anchor="middle" style="fill:var(--ink)">${i + 1}</text>`;
      if (temps) g += `<text x="${x}" y="${yc - hh - 8}" font-size="10.5" text-anchor="middle" style="fill:var(--ink);paint-order:stroke;stroke:var(--panel);stroke-width:3px">${esc(FEM.fmtText(temps[i], 4))}</text>`;
      if (!S.show.bcs || temps) return;
      const right = n.x >= (x0 + x1) / 2;
      const dir = right ? 1 : -1;
      if (n.fixT) {
        g += `<rect x="${x - 6}" y="${yc - 6}" width="12" height="12" style="fill:var(--support)"/><text x="${x + dir * 10}" y="${yc - hh - 46}" font-size="11" text-anchor="${right ? 'start' : 'end'}" style="fill:var(--support);font-weight:600">T = ${esc(FEM.fmtText(n.T, 5))} ${esc(U().T)}</text>`;
      }
      if (n.hEnd) {
        const xe = x + dir * 8;
        for (let k = -1; k <= 1; k++) g += `<path d="M${xe},${yc + k * 9} q${dir * 4},-4 ${dir * 8},0 t${dir * 8},0 t${dir * 8},0" style="fill:none;stroke:var(--deform);stroke-width:1.4"/>`;
        g += `<text x="${xe + dir * 30}" y="${yc + 4}" font-size="10.5" text-anchor="${right ? 'start' : 'end'}" style="fill:var(--deform)">h, T∞ = ${esc(FEM.fmtText(n.TinfEnd, 4))}</text>`;
      }
      if (n.qEnd) {
        const into = n.qEnd > 0;
        const xa = x + dir * 40, xb = x + dir * 6;
        g += `<line x1="${into ? xa : xb}" y1="${yc + 20}" x2="${into ? xb : xa}" y2="${yc + 20}" style="stroke:var(--load);stroke-width:1.8" marker-end="url(#${id}a)"/><text x="${xa + dir * 3}" y="${yc + 34}" font-size="10.5" text-anchor="${right ? 'start' : 'end'}" style="fill:var(--load)">q = ${esc(FEM.fmtText(n.qEnd, 4))}</text>`;
      }
      if (n.Q) g += `<line x1="${x}" y1="${yc - hh - 30}" x2="${x}" y2="${yc - 5}" style="stroke:#d97706;stroke-width:1.8" marker-end="url(#${id}q)"/>`;
    });
    // axis
    const ticks = niceTicks(x0, x1, 6);
    g += `<line x1="${X(x0)}" y1="${H - 26}" x2="${X(x1)}" y2="${H - 26}" style="stroke:var(--mut)"/>`;
    ticks.filter((t) => t >= x0 - 1e-12 && t <= x1 + 1e-12).forEach((t) => (g += `<line x1="${X(t)}" y1="${H - 29}" x2="${X(t)}" y2="${H - 23}" style="stroke:var(--mut)"/><text x="${X(t)}" y="${H - 10}" font-size="10.5" text-anchor="middle" style="fill:var(--mut)">${esc(FEM.fmtText(t, 4))}</text>`));
    g += `<text x="${W - padR + 18}" y="${H - 22}" font-size="11" style="fill:var(--mut)">x [${esc(U().L)}]</text></svg>`;
    if (temps) g += `<div class="legend"><span>T [${U().T}]</span><span>${fmt(tmin, 4)}</span><div class="bar" style="background:${legendGradient('thermal')}"></div><span>${fmt(tmax, 4)}</span></div>`;
    return g;
  }

  function profile1D() {
    const R = S.R, m = S.model;
    const W = 700, H = 340, pl = 64, pr = 28, pt = 20, pb = 46;
    const xs = m.nodes.map((n) => n.x), Ts = R.T;
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    const xt = niceTicks(x0, x1, 6);
    const yt = niceTicks(Math.min(...Ts), Math.max(...Ts), 5);
    const ya = yt[0], yb = yt[yt.length - 1], xa = Math.min(xt[0], x0), xb = Math.max(xt[xt.length - 1], x1);
    const X = (x) => pl + ((x - xa) / (xb - xa || 1)) * (W - pl - pr);
    const Y = (y) => H - pb - ((y - ya) / (yb - ya || 1)) * (H - pt - pb);
    let g = `<svg class="fig" viewBox="0 0 ${W} ${H}" role="img" aria-label="Temperature profile">`;
    yt.forEach((t) => (g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(t)}" y2="${Y(t)}" style="stroke:var(--line)"/><text x="${pl - 8}" y="${Y(t) + 4}" font-size="11" text-anchor="end" style="fill:var(--mut)">${esc(FEM.fmtText(t, 4))}</text>`));
    xt.forEach((t) => (g += `<line y1="${H - pb}" y2="${H - pb + 5}" x1="${X(t)}" x2="${X(t)}" style="stroke:var(--mut)"/><text x="${X(t)}" y="${H - pb + 18}" font-size="11" text-anchor="middle" style="fill:var(--mut)">${esc(FEM.fmtText(t, 4))}</text>`));
    g += `<line x1="${pl}" x2="${W - pr}" y1="${H - pb}" y2="${H - pb}" style="stroke:var(--mut)"/><line x1="${pl}" x2="${pl}" y1="${pt}" y2="${H - pb}" style="stroke:var(--mut)"/>`;
    g += `<text x="${(pl + W - pr) / 2}" y="${H - 6}" font-size="12" text-anchor="middle" style="fill:var(--mut)">x [${esc(U().L)}]</text><text transform="translate(16,${(pt + H - pb) / 2}) rotate(-90)" font-size="12" text-anchor="middle" style="fill:var(--mut)">T [${esc(U().T)}]</text>`;
    R.elements.forEach((e) => {
      g += `<line class="el" data-e="${e.index}" x1="${X(e.xi)}" y1="${Y(e.Te[0])}" x2="${X(e.xj)}" y2="${Y(e.Te[1])}" style="stroke:${e.index === S.sel ? 'var(--ink)' : 'var(--accent)'};stroke-width:${e.index === S.sel ? 3.5 : 2.4};cursor:pointer"><title>Element ${e.index + 1}: q = ${FEM.fmtText(e.flux, 4)} ${u_q()}</title></line>`;
    });
    m.nodes.forEach((n, i) => (g += `<circle cx="${X(n.x)}" cy="${Y(Ts[i])}" r="4.2" style="fill:var(--panel);stroke:var(--accent);stroke-width:2"><title>Node ${i + 1}: T = ${FEM.fmtText(Ts[i], 6)} ${U().T}</title></circle>${m.nodes.length <= 30 ? `<text x="${X(n.x) > W - pr - 50 ? X(n.x) - 6 : X(n.x) + 6}" y="${Y(Ts[i]) - 8}" font-size="10.5" text-anchor="${X(n.x) > W - pr - 50 ? 'end' : 'start'}" style="fill:var(--ink);paint-order:stroke;stroke:var(--panel);stroke-width:3px">${esc(FEM.fmtText(Ts[i], 4))}</text>` : ''}`));
    return g + '</svg>';
  }

  function draw2D(o) {
    o = o || {};
    const m = S.model, R = S.R, nodes = m.nodes;
    const good = nodes.map((n) => n && isFinite(n.x) && isFinite(n.y));
    if (!good.some(Boolean)) return '<div class="note">Add nodes to see the model.</div>';
    const els = (m.elements || []).map((e, k) => {
      const ids = (e.n || []).map(Number);
      const valid = ids.length === 3 && ids.every((v) => Number.isInteger(v) && v >= 1 && v <= nodes.length && good[v - 1]) && new Set(ids).size === 3;
      return { k, ids, valid, e };
    });
    const xs = [], ys = [];
    nodes.forEach((n, i) => { if (good[i]) { xs.push(n.x); ys.push(n.y); } });
    const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
    const size = Math.max(maxx - minx, maxy - miny) || 1;
    const W = 680, pad = 78;
    const dx = Math.max(maxx - minx, size * 0.08), dy = Math.max(maxy - miny, size * 0.08);
    const s = Math.min((W - 2 * pad) / dx, (o.Hmax || 420) / dy);
    const H = dy * s + 2 * pad;
    const cx0 = (minx + maxx) / 2, cy0 = (miny + maxy) / 2;
    const X = (x) => W / 2 + (x - cx0) * s, Y = (y) => H / 2 - (y - cy0) * s;
    const P = (i) => [X(nodes[i].x), Y(nodes[i].y)];
    const temps = o.temps && R.T ? R.T : null;
    let tmin = 0, tmax = 1;
    if (temps) { tmin = Math.min(...temps); tmax = Math.max(...temps); if (tmax - tmin < 1e-12 * Math.max(1, Math.abs(tmax))) { tmin -= 1; tmax += 1; } }
    const id = 'q' + Math.random().toString(36).slice(2, 7);
    let g = `<svg class="fig" viewBox="0 0 ${W} ${H.toFixed(1)}" role="img" aria-label="2D thermal model"><defs>
      <marker id="${id}a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" style="fill:var(--load)"/></marker>
      <marker id="${id}f" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" style="fill:var(--ink)"/></marker></defs>`;
    if (temps) {
      const img = rasterTemps(els.filter((q) => q.valid), P, W, H, temps, tmin, tmax);
      if (img) g += `<image href="${img}" x="0" y="0" width="${W}" height="${H.toFixed(1)}" style="pointer-events:none"/>`;
    }
    els.forEach((q) => {
      if (!q.valid) return;
      const pts = q.ids.map((v) => P(v - 1).map((c) => c.toFixed(1)).join(',')).join(' ');
      const sel = q.k === S.sel && o.select !== false;
      const fill = temps ? 'transparent' : q.e.Q ? 'rgba(217,119,6,.16)' : 'var(--e-fill)';
      g += `<polygon class="el" data-e="${q.k}" points="${pts}" style="fill:${fill};stroke:${temps ? 'rgba(0,0,0,.35)' : 'var(--accent)'};stroke-width:${sel ? 2.6 : temps ? 0.7 : 1.2};cursor:pointer;stroke-linejoin:round"><title>Element ${q.k + 1}: nodes ${q.ids.join(', ')}</title></polygon>`;
    });
    if (S.sel >= 0 && els[S.sel] && els[S.sel].valid && o.select !== false) {
      const pts = els[S.sel].ids.map((v) => P(v - 1).map((c) => c.toFixed(1)).join(',')).join(' ');
      g += `<polygon points="${pts}" style="fill:none;stroke:var(--ink);stroke-width:2.4;pointer-events:none"/>`;
    }
    // isotherms
    if (temps && S.iso) {
      const levels = niceTicks(tmin, tmax, 10).filter((l) => l > tmin && l < tmax);
      els.forEach((q) => {
        if (!q.valid) return;
        const p = q.ids.map((v) => P(v - 1)), t = q.ids.map((v) => temps[v - 1]);
        levels.forEach((L) => {
          const pts = [];
          for (let a = 0; a < 3; a++) {
            const b = (a + 1) % 3;
            if ((t[a] - L) * (t[b] - L) < 0) {
              const r = (L - t[a]) / (t[b] - t[a]);
              pts.push([p[a][0] + r * (p[b][0] - p[a][0]), p[a][1] + r * (p[b][1] - p[a][1])]);
            }
          }
          if (pts.length === 2) g += `<line x1="${pts[0][0].toFixed(1)}" y1="${pts[0][1].toFixed(1)}" x2="${pts[1][0].toFixed(1)}" y2="${pts[1][1].toFixed(1)}" style="stroke:rgba(20,20,30,.55);stroke-width:0.9;pointer-events:none"/>`;
        });
      });
    }
    // flux arrows
    if (temps && S.arrows && R.elements[0] && R.elements[0].flux) {
      const qmax = Math.max(...R.elements.map((e) => e.fluxMag)) || 1;
      R.elements.forEach((e) => {
        if (e.fluxMag < 1e-9 * qmax) return;
        const c = [X(e.centroid[0]), Y(e.centroid[1])];
        const L = 8 + (22 * e.fluxMag) / qmax;
        const ux = e.flux[0] / e.fluxMag, uy = -e.flux[1] / e.fluxMag;
        g += `<line x1="${(c[0] - (ux * L) / 2).toFixed(1)}" y1="${(c[1] - (uy * L) / 2).toFixed(1)}" x2="${(c[0] + (ux * L) / 2).toFixed(1)}" y2="${(c[1] + (uy * L) / 2).toFixed(1)}" style="stroke:var(--ink);stroke-width:1.5;pointer-events:none" marker-end="url(#${id}f)"/>`;
      });
    }
    // boundary conditions
    if (S.show.bcs && !temps) {
      (m.edges || []).forEach((ed) => {
        const a = Number(ed.a) - 1, b = Number(ed.b) - 1;
        if (!good[a] || !good[b] || a === b) return;
        const own = els.find((q) => q.valid && q.ids.includes(a + 1) && q.ids.includes(b + 1));
        const A = P(a), B = P(b);
        let nx = B[1] - A[1], ny = -(B[0] - A[0]);
        const len = Math.hypot(nx, ny) || 1;
        nx /= len; ny /= len;
        if (own) {
          const c = P(own.ids.find((v) => v !== a + 1 && v !== b + 1) - 1);
          if (nx * (c[0] - A[0]) + ny * (c[1] - A[1]) > 0) { nx = -nx; ny = -ny; }
        }
        if (ed.type === 'flux') {
          for (let r = 0.2; r < 0.85; r += 0.3) {
            const px = A[0] + r * (B[0] - A[0]), py = A[1] + r * (B[1] - A[1]);
            const into = ed.q >= 0;
            const p0 = [px + nx * 26, py + ny * 26], p1 = [px + nx * 3, py + ny * 3];
            const [s0, s1] = into ? [p0, p1] : [p1, p0];
            g += `<line x1="${s0[0].toFixed(1)}" y1="${s0[1].toFixed(1)}" x2="${s1[0].toFixed(1)}" y2="${s1[1].toFixed(1)}" style="stroke:var(--load);stroke-width:1.6" marker-end="url(#${id}a)"/>`;
          }
          const mx = (A[0] + B[0]) / 2 + nx * 38, my = (A[1] + B[1]) / 2 + ny * 38;
          g += `<text x="${mx.toFixed(1)}" y="${(my + 4).toFixed(1)}" font-size="10.5" text-anchor="middle" style="fill:var(--load);paint-order:stroke;stroke:var(--panel);stroke-width:3px">q=${esc(FEM.fmtText(ed.q, 3))}</text>`;
        } else {
          g += `<line x1="${(A[0] + nx * 7).toFixed(1)}" y1="${(A[1] + ny * 7).toFixed(1)}" x2="${(B[0] + nx * 7).toFixed(1)}" y2="${(B[1] + ny * 7).toFixed(1)}" style="stroke:var(--deform);stroke-width:3;stroke-dasharray:6 3"/>`;
          const mx = (A[0] + B[0]) / 2 + nx * 30, my = (A[1] + B[1]) / 2 + ny * 30;
          g += `<text x="${mx.toFixed(1)}" y="${(my + 4).toFixed(1)}" font-size="10.5" text-anchor="middle" style="fill:var(--deform);paint-order:stroke;stroke:var(--panel);stroke-width:3px">h, T∞=${esc(FEM.fmtText(ed.Tinf, 4))}</text>`;
        }
      });
    }
    if (S.show.elem && m.elements.length <= 120 && !temps) {
      els.forEach((q) => {
        if (!q.valid) return;
        const p = q.ids.map((v) => P(v - 1));
        const cx = (p[0][0] + p[1][0] + p[2][0]) / 3, cy = (p[0][1] + p[1][1] + p[2][1]) / 3;
        g += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="8.5" style="fill:var(--panel);stroke:var(--accent);pointer-events:none"/><text x="${cx.toFixed(1)}" y="${(cy + 3.6).toFixed(1)}" font-size="10" font-weight="700" text-anchor="middle" style="fill:var(--accent);pointer-events:none">${q.k + 1}</text>`;
      });
    }
    nodes.forEach((n, i) => {
      if (!good[i]) return;
      const [x, y] = P(i);
      if (n.fixT && S.show.bcs) g += `<rect x="${x - 5.5}" y="${y - 5.5}" width="11" height="11" style="fill:var(--support)"><title>T = ${n.T}</title></rect>`;
      else g += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" style="fill:var(--ink)"/>`;
      if (n.Q && S.show.bcs && !temps) g += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="8" style="fill:none;stroke:#d97706;stroke-width:2"/>`;
      if (S.show.node && nodes.length <= 200) g += `<text x="${(x + 6).toFixed(1)}" y="${(y - 6).toFixed(1)}" font-size="11.5" font-weight="700" style="fill:var(--ink);paint-order:stroke;stroke:var(--panel);stroke-width:3px">${i + 1}</text>`;
    });
    g += `<g transform="translate(14,${(H - 14).toFixed(1)})" style="stroke:var(--mut);stroke-width:1.2"><line x1="0" y1="0" x2="28" y2="0"/><line x1="0" y1="0" x2="0" y2="-28"/><text x="31" y="4" font-size="11" style="fill:var(--mut);stroke:none">x</text><text x="-3" y="-32" font-size="11" style="fill:var(--mut);stroke:none">y</text></g></svg>`;
    if (temps) g += `<div class="legend"><span>T [${U().T}]</span><span>${fmt(tmin, 4)}</span><div class="bar" style="background:${legendGradient('thermal')}"></div><span>${fmt(tmax, 4)}</span></div>`;
    return g;
  }
  /** Rasterise the linear temperature field (barycentric interpolation) into a PNG data URL. */
  function rasterTemps(els, P, W, H, temps, tmin, tmax) {
    try {
      const sc = 2;
      const cw = Math.ceil(W * sc), ch = Math.ceil(H * sc);
      const cv = document.createElement('canvas');
      cv.width = cw; cv.height = ch;
      const ctx = cv.getContext('2d');
      const img = ctx.createImageData(cw, ch);
      const d = img.data;
      els.forEach((q) => {
        const p = q.ids.map((v) => P(v - 1).map((c) => c * sc));
        const t = q.ids.map((v) => temps[v - 1]);
        const x0 = Math.max(0, Math.floor(Math.min(p[0][0], p[1][0], p[2][0]))), x1 = Math.min(cw - 1, Math.ceil(Math.max(p[0][0], p[1][0], p[2][0])));
        const y0 = Math.max(0, Math.floor(Math.min(p[0][1], p[1][1], p[2][1]))), y1 = Math.min(ch - 1, Math.ceil(Math.max(p[0][1], p[1][1], p[2][1])));
        const den = (p[1][1] - p[2][1]) * (p[0][0] - p[2][0]) + (p[2][0] - p[1][0]) * (p[0][1] - p[2][1]);
        if (!den) return;
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) {
            const px = x + 0.5, py = y + 0.5;
            const l1 = ((p[1][1] - p[2][1]) * (px - p[2][0]) + (p[2][0] - p[1][0]) * (py - p[2][1])) / den;
            const l2 = ((p[2][1] - p[0][1]) * (px - p[2][0]) + (p[0][0] - p[2][0]) * (py - p[2][1])) / den;
            const l3 = 1 - l1 - l2;
            if (l1 < -1e-3 || l2 < -1e-3 || l3 < -1e-3) continue;
            const v = l1 * t[0] + l2 * t[1] + l3 * t[2];
            const c = colorAt((v - tmin) / (tmax - tmin), 'thermal');
            const k = (y * cw + x) * 4;
            d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255;
          }
      });
      ctx.putImageData(img, 0, 0);
      return cv.toDataURL('image/png');
    } catch (e) {
      return null;
    }
  }
  const drawModel = (o) => (is1() ? draw1D(o) : draw2D(o));
  function toggles() {
    const t = (k, l) => `<label><input type="checkbox" data-show="${k}"${S.show[k] ? ' checked' : ''}> ${l}</label>`;
    return `<div class="toggles">${t('node', 'node numbers')}${t('elem', 'element numbers')}${t('bcs', 'boundary conditions & sources')}</div>`;
  }

  /* ================================================================ *
   * PAGE 1: model definition
   * ================================================================ */
  function pageModel() {
    const m = S.model, u = U();
    const preset = Object.keys(UNIT_PRESETS).find((k) => UNIT_PRESETS[k].L === u.L && UNIT_PRESETS[k].E === u.E && UNIT_PRESETS[k].T === u.T) || 'm-W-C';
    let h = head(1, 'Define the thermal model', 'Choose 1D (rods, fins, plane walls) or 2D (plates, cross-sections), then enter nodes, elements, conductivities, heat sources and boundary conditions — or load a test case. Every later step updates automatically; there is no limit on the number of nodes or elements.');
    h += `<div class="grid-model"><div>`;
    h += `<div class="card"><h3>Problem settings</h3><div class="form">
      <label style="grid-column:1/-1">Title<input type="text" data-path="title" value="${esc(m.title || '')}"></label>
      <label>Model type<select data-dim><option value="1D"${is1() ? ' selected' : ''}>1D heat conduction (2-node elements)</option><option value="2D"${!is1() ? ' selected' : ''}>2D heat conduction (3-node triangles)</option></select></label>
      <label>Units (consistent set)<select data-units>${Object.entries(UNIT_PRESETS).map(([k, v]) => `<option value="${k}"${k === preset ? ' selected' : ''}>${v.label}</option>`).join('')}</select></label>
      </div><p class="note" style="margin:10px 0 0">Derived units — k: ${u_k()}, h: ${u_h()}, Q̇ (generation): ${u_Q()}, q (flux): ${u_q()}. Positive heat flux q means heat <b>entering</b> the body.</p></div>`;
    h += is1() ? inputs1D() : inputs2D();
    h += `</div><div class="sticky"><div class="card"><h3>Model view</h3>${toggles()}<div id="meshBox">${drawModel()}</div>
      <p class="note">${is1() ? 'Blue square: prescribed temperature. Green waves: convection (lateral or end). Red arrows: specified heat flux. Orange Q̇ / arrow: heat generation / point source. Click an element to select it.' : 'Blue squares: prescribed temperatures. Green dashed edges: convection. Red arrows: specified edge heat flux. Orange-tinted elements: internal heat generation; orange ring: point source. Edges with no condition are insulated (q = 0).'}</p></div>
      <div id="sumBox">${modelSummary()}</div></div></div>`;
    return h + pager();
  }
  function inputs1D() {
    const m = S.model, u = U();
    const d = m.defaults || {};
    let h = `<div class="card"><div class="row" style="justify-content:space-between"><h3>Nodes <span class="badge">${m.nodes.length}</span></h3><button class="btn small" data-act="addNode">+ Add node</button></div>
      <p class="note" style="margin:0 0 6px">Tick “fix T” for a prescribed temperature. Point source Q̇<sub>p</sub> [${u.E}] is heat added at the node. End convection (h, T∞) and end heat flux q (into the rod, [${u_q()}]) act on the element end face at this node.</p>
      <div class="inp-scroll"><table class="inp"><thead><tr><th>#</th><th>x [${u.L}]</th><th>fix T</th><th>T [${u.T}]</th><th>Q̇<sub>p</sub></th><th>end h</th><th>end T∞</th><th>end q</th><th></th></tr></thead><tbody>`;
    m.nodes.forEach((n, i) => {
      h += `<tr><td class="id">${i + 1}</td><td><input type="number" data-path="nodes.${i}.x" value="${n.x}"></td>
        <td><input type="checkbox" data-path="nodes.${i}.fixT"${n.fixT ? ' checked' : ''}></td>
        <td><input type="number" data-path="nodes.${i}.T" value="${n.T || 0}"${n.fixT ? '' : ' disabled'}></td>
        <td><input type="number" class="w-s" data-path="nodes.${i}.Q" value="${n.Q || 0}"></td>
        <td><input type="number" class="w-s" data-path="nodes.${i}.hEnd" value="${n.hEnd || 0}"></td>
        <td><input type="number" class="w-s" data-path="nodes.${i}.TinfEnd" value="${n.TinfEnd || 0}"></td>
        <td><input type="number" class="w-s" data-path="nodes.${i}.qEnd" value="${n.qEnd || 0}"></td>
        <td><button class="btn ghost small danger" title="Delete node ${i + 1}" data-del="nodes.${i}">✕</button></td></tr>`;
    });
    h += `</tbody></table></div></div>`;
    h += `<div class="card"><div class="row" style="justify-content:space-between"><h3>Elements <span class="badge">${m.elements.length}</span></h3><button class="btn small" data-act="addElem">+ Add element</button></div>
      <p class="note" style="margin:0 0 6px">k [${u_k()}], area A [${u.L}²], perimeter P [${u.L}] (needed only for lateral convection / flux), lateral convection h [${u_h()}] to T∞, heat generation Q̇ [${u_Q()}], lateral heat flux q [${u_q()}].</p>
      <div class="inp-scroll"><table class="inp"><thead><tr><th>#</th><th>i</th><th>j</th><th>k</th><th>A</th><th>P</th><th>h</th><th>T∞</th><th>Q̇</th><th>q</th><th></th></tr></thead><tbody>`;
    m.elements.forEach((e, k) => {
      h += `<tr class="${k === S.sel ? 'sel' : ''}"><td class="id">${k + 1}</td>
        ${[0, 1].map((q) => `<td><input type="number" class="w-s" data-int data-path="elements.${k}.n.${q}" value="${e.n[q]}"></td>`).join('')}
        ${['k', 'A', 'P', 'h', 'Tinf', 'Q', 'q'].map((f) => `<td><input type="number" class="w-s" data-path="elements.${k}.${f}" value="${e[f] === undefined ? 0 : +(+e[f]).toPrecision(10)}"></td>`).join('')}
        <td><button class="btn ghost small danger" title="Delete element ${k + 1}" data-del="elements.${k}">✕</button></td></tr>`;
    });
    h += `</tbody></table></div></div>`;
    h += `<div class="card"><h3>Mesh generator</h3><p class="note" style="margin:0 0 8px">Creates equally spaced nodes from x₀ to x₀+L with n elements, all using the properties below (existing nodes and elements are replaced; set boundary conditions afterwards in the node table).</p>
      <div class="form">
        <label>x₀<input type="number" id="g_x0" value="0"></label><label>Length L<input type="number" id="g_L" value="${m.nodes.length ? Math.max(...m.nodes.map((n) => n.x)) - Math.min(...m.nodes.map((n) => n.x)) || 1 : 1}"></label>
        <label>Elements n<input type="number" id="g_n" value="${Math.max(1, m.elements.length)}" min="1" step="1"></label>
        <label>k<input type="number" id="g_k" value="${d.k ?? 1}"></label><label>A<input type="number" id="g_A" value="${d.A ?? 1}"></label><label>P<input type="number" id="g_P" value="${d.P ?? 0}"></label>
        <label>lateral h<input type="number" id="g_h" value="${d.h ?? 0}"></label><label>T∞<input type="number" id="g_Ti" value="${d.Tinf ?? 0}"></label>
        <label>Q̇<input type="number" id="g_Q" value="${d.Q ?? 0}"></label><label>lateral q<input type="number" id="g_q" value="${d.q ?? 0}"></label>
        <label>&nbsp;<button class="btn small" data-act="gen1">Generate</button></label>
      </div></div>`;
    return h;
  }
  function inputs2D() {
    const m = S.model, u = U();
    const d = m.defaults || {};
    let h = `<div class="card"><div class="row" style="justify-content:space-between"><h3>Nodes <span class="badge">${m.nodes.length}</span></h3><button class="btn small" data-act="addNode">+ Add node</button></div>
      <p class="note" style="margin:0 0 6px">Tick “fix T” for a prescribed temperature. Q̇<sub>p</sub> [${u.E}] is a point heat source at the node.</p>
      <div class="inp-scroll"><table class="inp"><thead><tr><th>#</th><th>x [${u.L}]</th><th>y [${u.L}]</th><th>fix T</th><th>T [${u.T}]</th><th>Q̇<sub>p</sub></th><th></th></tr></thead><tbody>`;
    m.nodes.forEach((n, i) => {
      h += `<tr><td class="id">${i + 1}</td><td><input type="number" data-path="nodes.${i}.x" value="${n.x}"></td><td><input type="number" data-path="nodes.${i}.y" value="${n.y}"></td>
        <td><input type="checkbox" data-path="nodes.${i}.fixT"${n.fixT ? ' checked' : ''}></td>
        <td><input type="number" data-path="nodes.${i}.T" value="${n.T || 0}"${n.fixT ? '' : ' disabled'}></td>
        <td><input type="number" class="w-s" data-path="nodes.${i}.Q" value="${n.Q || 0}"></td>
        <td><button class="btn ghost small danger" title="Delete node ${i + 1}" data-del="nodes.${i}">✕</button></td></tr>`;
    });
    h += `</tbody></table></div></div>`;
    h += `<div class="card"><div class="row" style="justify-content:space-between"><h3>Triangular elements <span class="badge">${m.elements.length}</span></h3><button class="btn small" data-act="addElem">+ Add element</button></div>
      <p class="note" style="margin:0 0 6px">Nodes i, j, m counter-clockwise. k<sub>xx</sub>, k<sub>yy</sub> [${u_k()}], thickness t [${u.L}], heat generation Q̇ [${u_Q()}].</p>
      <div class="inp-scroll"><table class="inp"><thead><tr><th>#</th><th>i</th><th>j</th><th>m</th><th>k<sub>xx</sub></th><th>k<sub>yy</sub></th><th>t</th><th>Q̇</th><th></th></tr></thead><tbody>`;
    m.elements.forEach((e, k) => {
      h += `<tr class="${k === S.sel ? 'sel' : ''}"><td class="id">${k + 1}</td>
        ${[0, 1, 2].map((q) => `<td><input type="number" class="w-s" data-int data-path="elements.${k}.n.${q}" value="${e.n[q]}"></td>`).join('')}
        ${['kxx', 'kyy', 't', 'Q'].map((f) => `<td><input type="number" data-path="elements.${k}.${f}" value="${e[f] === undefined ? 0 : e[f]}"></td>`).join('')}
        <td><button class="btn ghost small danger" title="Delete element ${k + 1}" data-del="elements.${k}">✕</button></td></tr>`;
    });
    h += `</tbody></table></div></div>`;
    h += `<div class="card"><div class="row" style="justify-content:space-between"><h3>Edge boundary conditions <span class="badge">${(m.edges || []).length}</span></h3><button class="btn small" data-act="addEdge">+ Add edge condition</button></div>
      <p class="note" style="margin:0 0 6px">On element edge a–b: <b>convection</b> with h [${u_h()}] to ambient T∞, or a specified <b>heat flux</b> q [${u_q()}] (positive = into the body). Edges without a condition are insulated.</p>
      <div class="inp-scroll"><table class="inp"><thead><tr><th>#</th><th>a</th><th>b</th><th>type</th><th>h</th><th>T∞</th><th>q</th><th></th></tr></thead><tbody>`;
    (m.edges || []).forEach((g, q) => {
      h += `<tr><td class="id">${q + 1}</td>
        <td><input type="number" class="w-s" data-int data-path="edges.${q}.a" value="${g.a}"></td><td><input type="number" class="w-s" data-int data-path="edges.${q}.b" value="${g.b}"></td>
        <td><select data-path="edges.${q}.type"><option value="conv"${g.type !== 'flux' ? ' selected' : ''}>convection</option><option value="flux"${g.type === 'flux' ? ' selected' : ''}>heat flux</option></select></td>
        <td><input type="number" data-path="edges.${q}.h" value="${g.h || 0}"${g.type === 'flux' ? ' disabled' : ''}></td>
        <td><input type="number" data-path="edges.${q}.Tinf" value="${g.Tinf || 0}"${g.type === 'flux' ? ' disabled' : ''}></td>
        <td><input type="number" data-path="edges.${q}.q" value="${g.q || 0}"${g.type !== 'flux' ? ' disabled' : ''}></td>
        <td><button class="btn ghost small danger" title="Delete edge condition ${q + 1}" data-del="edges.${q}">✕</button></td></tr>`;
    });
    if (!(m.edges || []).length) h += `<tr><td colspan="8" class="note" style="padding:8px">No edge conditions (all edges insulated).</td></tr>`;
    h += `</tbody></table></div></div>`;
    h += `<div class="card"><h3>Mesh & boundary helpers</h3>
      <h4>Rectangular mesh generator</h4><div class="form">
        <label>x₀<input type="number" id="g_x0" value="0"></label><label>y₀<input type="number" id="g_y0" value="0"></label>
        <label>Width<input type="number" id="g_Lx" value="0.2"></label><label>Height<input type="number" id="g_Ly" value="0.1"></label>
        <label>n<sub>x</sub><input type="number" id="g_nx" value="4" min="1" step="1"></label><label>n<sub>y</sub><input type="number" id="g_ny" value="2" min="1" step="1"></label>
        <label>Diagonals<select id="g_pat"><option value="right">all same</option><option value="alternate">alternating</option></select></label>
        <label>k<sub>xx</sub> = k<sub>yy</sub><input type="number" id="g_k" value="${d.kxx ?? 45}"></label><label>t<input type="number" id="g_t" value="${d.t ?? 0.01}"></label><label>Q̇<input type="number" id="g_Q" value="${d.Q ?? 0}"></label>
        <label>&nbsp;<button class="btn small" data-act="gen2">Replace mesh</button></label></div>
      <h4>Prescribed temperature along a line</h4><div class="form">
        <label>Nodes where<select id="s_ax"><option value="x">x =</option><option value="y">y =</option></select></label><label>value<input type="number" id="s_val" value="0"></label>
        <label>T<input type="number" id="s_T" value="100"></label><label>&nbsp;<button class="btn small" data-act="fixline">Apply</button></label></div>
      <h4>Edge condition on boundary edges along a line</h4><div class="form">
        <label>Edges where<select id="e_ax"><option value="x">x =</option><option value="y">y =</option></select></label><label>value<input type="number" id="e_val" value="0"></label>
        <label>type<select id="e_type"><option value="conv">convection</option><option value="flux">heat flux</option></select></label>
        <label>h<input type="number" id="e_h" value="25"></label><label>T∞<input type="number" id="e_Ti" value="20"></label><label>q<input type="number" id="e_q" value="0"></label>
        <label>&nbsp;<button class="btn small" data-act="edgeline">Add</button></label></div>
      <h4>Heat generation on every element</h4><div class="form"><label>Q̇ [${u_Q()}]<input type="number" id="b_Q" value="0"></label><label>&nbsp;<button class="btn small" data-act="genall">Apply to all</button></label></div></div>`;
    return h;
  }
  function modelSummary() {
    const R = S.R, m = S.model;
    let h = msgs(true);
    if (!R.errors.length && R.T) h += `<div class="msg ok">Model is valid and solved. Follow the steps on the left for the full hand calculation.</div>`;
    const nP = m.nodes.filter((n) => n.fixT).length;
    h += `<div class="card"><h3>Summary</h3><dl class="kv"><dt>Nodes / elements</dt><dd>${m.nodes.length} / ${m.elements.length}</dd>
      <dt>Temperature DOFs</dt><dd>${m.nodes.length} (one T per node)</dd><dt>Known / unknown T</dt><dd>${nP} / ${m.nodes.length - nP}</dd>
      <dt>Units</dt><dd>${U().L}, ${U().E}, ${U().T}</dd></dl>`;
    if (m.reference) h += `<h4>Reference / check</h4><p class="note" style="margin:0">${esc(m.reference.source)}</p>`;
    if (m.description) h += `<h4>About this case</h4><p class="note" style="margin:0">${esc(m.description)}</p>`;
    return h + '</div>';
  }

  /* ================================================================ *
   * PAGE 2: shape functions & B
   * ================================================================ */
  function pageShape() {
    const R = S.R, e = R.elements[S.sel], u = U();
    let h = head(2, 'Governing equation, shape functions and [B]', 'The temperature inside each element is interpolated from its nodal temperatures with shape functions; the gradient matrix [B] turns nodal temperatures into the temperature gradient.');
    h += `<div class="card"><h3>Governing equation (steady state)</h3>`;
    if (is1()) {
      h += `${TD(tx`\frac{d}{dx}\!\left(k A\frac{dT}{dx}\right) + \dot Q A + q P - hP\,(T - T_\infty) = 0`)}
        <div class="why"><b>Meaning:</b> per unit length, heat conducted in − heat conducted out + heat generated (Q̇A) + heat flux through the lateral surface (qP) − heat convected from the lateral surface hP(T−T∞) = 0. Fourier’s law q<sub>x</sub> = −k dT/dx: heat flows from hot to cold. The FE equations follow from minimising the functional (or Galerkin’s method) with a linear T inside each element.</div>`;
    } else {
      h += `${TD(tx`\frac{\partial}{\partial x}\!\left(k_{xx}\frac{\partial T}{\partial x}\right) + \frac{\partial}{\partial y}\!\left(k_{yy}\frac{\partial T}{\partial y}\right) + \dot Q = 0 \quad\text{in } \Omega,\qquad -k\frac{\partial T}{\partial n} = h(T-T_\infty)\ \text{or}\ = -q\ \text{on edges}`)}
        <div class="why"><b>Meaning:</b> for a plate of thickness t, net heat conducted into a small area + heat generated = 0. Fourier’s law {q} = −[D]∇T with [D] = diag(k<sub>xx</sub>, k<sub>yy</sub>). Edge conditions: prescribed T, specified flux q, convection h(T − T∞), or insulated (q = 0, the “natural” default).</div>`;
    }
    h += `</div>`;
    h += elemChooser();
    if (is1()) {
      h += `<div class="grid2"><div class="card"><h3>Element ${S.sel + 1}: nodes i = ${e.ids[0]}, j = ${e.ids[1]}</h3>
        <div class="why"><b>Why:</b> a 1D thermal element has one DOF per node — the temperature. {t} = {t<sub>i</sub>, t<sub>j</sub>}<sup>T</sup> = {${tl(e.I)}, ${tl(e.J)}}<sup>T</sup>.</div>
        ${TD(tx`L = |x_j - x_i| = |${texNum(e.xj)} - ${texPar(e.xi)}| = ${texNum(e.L)}\ ${tu(u.L)}`)}
        ${TD(tx`T(x) = N_i\,t_i + N_j\,t_j,\qquad N_i = \frac{x_j - x}{x_j - x_i},\quad N_j = \frac{x - x_i}{x_j - x_i}`)}
        ${TD(tx`N_i = \frac{${texNum(e.xj)} - x}{${texNum(e.xj - e.xi)}},\qquad N_j = \frac{x - ${texPar(e.xi)}}{${texNum(e.xj - e.xi)}}`)}
        <p class="note">N<sub>i</sub> = 1 at node i, 0 at node j, and N<sub>i</sub> + N<sub>j</sub> = 1.</p></div>
        <div class="card"><h3>Gradient matrix [B]</h3>
        <div class="why"><b>Why:</b> conduction depends on dT/dx. Differentiating the shape functions gives a constant gradient inside each element.</div>
        ${TD(tx`\frac{dT}{dx} = [B]\{t\},\qquad [B] = \left[\frac{dN_i}{dx}\ \ \frac{dN_j}{dx}\right] = \left[-\frac{1}{x_j - x_i}\ \ \frac{1}{x_j - x_i}\right]`)}
        <div class="eq">${T(tx`[B^{(${S.sel + 1})}] =`)}${renderMatrix([[-1 / (e.xj - e.xi), 1 / (e.xj - e.xi)]], { colLabels: e.dofs.map(tl), unit: `1/${u.L}` })}</div></div></div>`;
      h += `<div class="card"><h3>All elements</h3>${table(['element', 'i, j', `L [${u.L}]`, `k [${u_k()}]`, `A [${u.L}²]`, `P [${u.L}]`, 'dN<sub>i</sub>/dx, dN<sub>j</sub>/dx'], R.elements.map((q) => [q.index + 1, q.ids.join(', '), fmt(q.L), fmt(q.k), fmt(q.A), fmt(q.P), `${fmt(-1 / (q.xj - q.xi))}, ${fmt(1 / (q.xj - q.xi))}`]), { rowClass: (k) => (k === S.sel ? 'sel' : '') })}</div>`;
    } else {
      const [xi, xj, xm] = e.xs, [yi, yj, ym] = e.ys;
      h += `<div class="grid2"><div class="card"><h3>Element ${S.sel + 1}: nodes i = ${e.ids[0]}, j = ${e.ids[1]}, m = ${e.ids[2]}</h3>
        <div class="why"><b>Why:</b> the linear triangle has one temperature DOF per corner: {t} = {${e.dofs.map(tl).join(', ')}}<sup>T</sup>.</div>
        ${table(['local', 'node', `x [${u.L}]`, `y [${u.L}]`], [['i', e.ids[0], fmt(xi), fmt(yi)], ['j', e.ids[1], fmt(xj), fmt(yj)], ['m', e.ids[2], fmt(xm), fmt(ym)]])}
        ${TD(tx`2A = x_i(y_j-y_m)+x_j(y_m-y_i)+x_m(y_i-y_j) = ${texNum(e.twoA)},\quad A = ${texNum(e.A)}\ ${tu(u.L)}^2`)}
        ${TD(tx`\beta_i = y_j - y_m = ${texNum(e.beta[0])},\ \ \beta_j = y_m - y_i = ${texNum(e.beta[1])},\ \ \beta_m = y_i - y_j = ${texNum(e.beta[2])}`)}
        ${TD(tx`\gamma_i = x_m - x_j = ${texNum(e.gamma[0])},\ \ \gamma_j = x_i - x_m = ${texNum(e.gamma[1])},\ \ \gamma_m = x_j - x_i = ${texNum(e.gamma[2])}`)}
        ${TD(tx`\alpha_i = ${texNum(e.alpha[0])},\ \ \alpha_j = ${texNum(e.alpha[1])},\ \ \alpha_m = ${texNum(e.alpha[2])}`)}
        ${e.twoA < 0 ? '<div class="msg warn">Clockwise numbering: 2A < 0. [B] uses the signed 2A; volumes use |A|.</div>' : ''}</div>
        <div class="card"><h3>Shape functions and [B]</h3>
        ${TD(tx`T(x,y) = N_i t_i + N_j t_j + N_m t_m,\qquad N_i = \frac{\alpha_i + \beta_i x + \gamma_i y}{2A}`)}
        ${TD(tx`N_i = \frac{${texNum(e.alpha[0])} + ${texPar(e.beta[0])}x + ${texPar(e.gamma[0])}y}{${texNum(e.twoA)}}`)}
        <div class="why"><b>Why:</b> the gradient {g} = {∂T/∂x, ∂T/∂y}<sup>T</sup> = [B]{t}; because N is linear the gradient (and the heat flux) is constant in each element.</div>
        ${TD(tx`[B] = \frac{1}{2A}\begin{bmatrix}\beta_i & \beta_j & \beta_m\\ \gamma_i & \gamma_j & \gamma_m\end{bmatrix}`)}
        <div class="eq">${T(tx`[B] = \frac{1}{${texNum(e.twoA)}}`)}${renderMatrix(e.Braw, { colLabels: e.dofs.map(tl), factor: 1 })}${T('=')}${renderMatrix(e.B, { colLabels: e.dofs.map(tl), unit: `1/${u.L}` })}</div></div></div>`;
      h += `<div class="card"><h3>All elements</h3>${table(['element', 'i, j, m', '2A', `A [${u.L}²]`, 'β', 'γ', `k<sub>xx</sub>, k<sub>yy</sub>`, `t [${u.L}]`], R.elements.map((q) => [q.index + 1, q.ids.join(', '), fmt(q.twoA), fmt(q.A), q.beta.map((v) => fmt(v)).join(', '), q.gamma.map((v) => fmt(v)).join(', '), `${fmt(q.kxx)}, ${fmt(q.kyy)}`, fmt(q.t)]), { rowClass: (k) => (k === S.sel ? 'sel' : '') })}</div>`;
    }
    return h + pager();
  }

  /* ================================================================ *
   * PAGE 3: element matrices
   * ================================================================ */
  function pageElem() {
    const R = S.R, e = R.elements[S.sel], u = U();
    let h = head(3, 'Element conductivity matrix [k] and thermal load vector {f}', 'Conduction, convection and heat sources each contribute a term. They are computed separately below and then added to give the element equations [k]{t} = {f}.');
    h += elemChooser();
    const lbl = e.dofs.map(tl);
    if (is1()) {
      h += `<div class="card"><h3>Formulas (2-node element)</h3>
        ${TD(tx`[k] = \underbrace{\frac{kA}{L}\begin{bmatrix}1&-1\\-1&1\end{bmatrix}}_{\text{conduction}} + \underbrace{\frac{hPL}{6}\begin{bmatrix}2&1\\1&2\end{bmatrix}}_{\text{lateral convection}} + \underbrace{hA\begin{bmatrix}1&0\\0&0\end{bmatrix}\text{ or }hA\begin{bmatrix}0&0\\0&1\end{bmatrix}}_{\text{end convection}}`)}
        ${TD(tx`\{f\} = \underbrace{\frac{\dot QAL}{2}\begin{Bmatrix}1\\1\end{Bmatrix}}_{\text{generation}} + \underbrace{\frac{qPL}{2}\begin{Bmatrix}1\\1\end{Bmatrix}}_{\text{lateral flux}} + \underbrace{\frac{hT_\infty PL}{2}\begin{Bmatrix}1\\1\end{Bmatrix}}_{\text{lateral convection}} + \underbrace{(hT_\infty A + qA)_{\text{end}}}_{\text{end convection / flux}}`)}
        <div class="why"><b>Where they come from:</b> [k<sub>cond</sub>] = ∫[B]<sup>T</sup>k[B]A dx — A, k and L enter only through kA/L. Convection adds ∫hP[N]<sup>T</sup>[N]dx (it acts like a spring to ambient), plus hA at an exposed end. Loads are ∫[N]<sup>T</sup>(·)dx: a uniform source splits equally between the two nodes (∫N<sub>i</sub>dx = L/2).</div></div>`;
      const c1 = (e.k * e.A) / e.L, c2 = (e.h * e.P * e.L) / 6;
      h += `<div class="card"><h3>Element ${S.sel + 1} — stiffness terms</h3>
        ${TD(tx`\frac{kA}{L} = \frac{${texNum(e.k)}\times${texNum(e.A)}}{${texNum(e.L)}} = ${texNum(c1)}\ ${tu(u_K())},\qquad \frac{hPL}{6} = \frac{${texNum(e.h)}\times${texNum(e.P)}\times${texNum(e.L)}}{6} = ${texNum(c2)}\ ${tu(u_K())}`)}
        ${e.ends.map((x) => TD(tx`\text{end at node ${x.node + 1}: } hA = ${texNum(x.h)}\times${texNum(e.A)} = ${texNum(x.hA)}\ ${tu(u_K())}`)).join('')}
        <div class="eq">${T(tx`[k^{(${S.sel + 1})}] =`)}${renderMatrix(e.kc, { colLabels: lbl })}${T('+')}${renderMatrix(e.kh, {})}${T('+')}${renderMatrix(e.kend, {})}${T('=')}${renderMatrix(e.kmat, { rowLabels: lbl, colLabels: lbl, unit: u_K() })}</div></div>`;
      h += `<div class="card"><h3>Element ${S.sel + 1} — load terms</h3>
        ${TD(tx`\frac{\dot QAL}{2} = \frac{${texNum(e.Q)}\times${texNum(e.A)}\times${texNum(e.L)}}{2} = ${texNum(e.fQ[0])},\quad \frac{qPL}{2} = ${texNum(e.fq[0])},\quad \frac{hT_\infty PL}{2} = \frac{${texNum(e.h)}\times${texPar(e.Tinf)}\times${texNum(e.P)}\times${texNum(e.L)}}{2} = ${texNum(e.fh[0])}`)}
        ${e.ends.map((x) => TD(tx`\text{end at node ${x.node + 1}: } hT_\infty A = ${texNum(x.hAT)},\quad qA = ${texNum(x.q)}\times${texNum(e.A)} = ${texNum(x.qA)}`)).join('')}
        <div class="eq">${T(tx`\{f^{(${S.sel + 1})}\} =`)}${renderMatrix(e.fQ, { rowLabels: lbl, factor: 1 })}${T('+')}${renderMatrix(e.fq, { factor: 1 })}${T('+')}${renderMatrix(e.fh, { factor: 1 })}${T('+')}${renderMatrix(e.fend, { factor: 1 })}${T('=')}${renderMatrix(e.f, { factor: 1, unit: u.E })}</div>
        <p class="note">Order of the terms: generation + lateral flux + lateral convection + end convection/flux.</p></div>`;
    } else {
      h += `<div class="card"><h3>Formulas (3-node triangle, thickness t)</h3>
        ${TD(tx`[k_c] = \int_V [B]^T[D][B]\,dV = tA\,[B]^T[D][B],\qquad [D] = \begin{bmatrix}k_{xx}&0\\0&k_{yy}\end{bmatrix}`)}
        ${TD(tx`[k_h]_{\text{edge }ab} = \frac{h\,t\,L_{ab}}{6}\begin{bmatrix}2&1\\1&2\end{bmatrix},\qquad \{f_h\}_{ab} = \frac{h\,T_\infty\,t\,L_{ab}}{2}\begin{Bmatrix}1\\1\end{Bmatrix},\qquad \{f_q\}_{ab} = \frac{q\,t\,L_{ab}}{2}\begin{Bmatrix}1\\1\end{Bmatrix},\qquad \{f_Q\} = \frac{\dot Q\,A\,t}{3}\begin{Bmatrix}1\\1\\1\end{Bmatrix}`)}
        <div class="why"><b>Where they come from:</b> conduction: geometry enters through [B] (β, γ, 2A), material through [D], thickness and area through the volume tA. Convection on an edge adds ∫h[N]<sup>T</sup>[N]t ds to the two edge nodes; along the edge the shape functions are linear, giving the familiar (2 1; 1 2)/6 pattern. Heat generation is shared equally by the three nodes (∫N<sub>i</sub>dA = A/3); edge flux and convection loads are shared equally by the two edge nodes.</div></div>`;
      h += `<div class="card"><h3>Element ${S.sel + 1} — conduction matrix</h3>
        <div class="eq">${T(tx`[D] =`)}${renderMatrix(e.D, { unit: u_k() })}${T(tx`\quad tA = ${texNum(e.t)}\times${texNum(e.A)} = ${texNum(e.t * e.A)}`)}</div>
        <div class="eq">${T(tx`[B]^T[D] =`)}${renderMatrix(e.BtD, { rowLabels: lbl })}${T(tx`\quad [k_c] = tA[B]^T[D][B] =`)}${renderMatrix(e.kc, { rowLabels: lbl, colLabels: lbl, unit: u_K() })}</div>
        <p class="note">Each row of [k<sub>c</sub>] sums to zero: a uniform temperature produces no conduction.</p></div>`;
      const myEdges = R.edges.filter((g) => g.elem === e.index);
      h += `<div class="card"><h3>Element ${S.sel + 1} — boundary edges and sources</h3>`;
      if (!myEdges.length) h += '<p class="note">No convection or heat-flux edge belongs to this element (its edges are interior or insulated).</p>';
      myEdges.forEach((g) => {
        h += `<h4>Edge ${g.a}–${g.b}: ${g.type === 'conv' ? 'convection' : 'specified heat flux'}</h4>`;
        h += TD(tx`L_{ab} = ${texNum(g.L)}\ ${tu(u.L)},\ t = ${texNum(g.t)}`);
        if (g.type === 'conv') h += TD(tx`\frac{htL}{6} = \frac{${texNum(g.h)}\times${texNum(g.t)}\times${texNum(g.L)}}{6} = ${texNum(g.kfac)}\ \Rightarrow\ [k_h] = ${texNum(g.kfac)}\begin{bmatrix}2&1\\1&2\end{bmatrix},\qquad \frac{hT_\infty tL}{2} = ${texNum(g.f[0])}\ ${tu(u.E)}`);
        else h += TD(tx`\frac{q\,t\,L}{2} = \frac{${texNum(g.q)}\times${texNum(g.t)}\times${texNum(g.L)}}{2} = ${texNum(g.f[0])}\ ${tu(u.E)}\ \text{at each of nodes ${g.a} and ${g.b}}`);
      });
      h += TD(tx`\{f_Q\} = \frac{\dot Q A t}{3} = \frac{${texNum(e.Q)}\times${texNum(e.A)}\times${texNum(e.t)}}{3} = ${texNum(e.fQ[0])}\ ${tu(u.E)}\ \text{per node}`);
      h += `<div class="eq">${T(tx`[k^{(${S.sel + 1})}] = [k_c] + [k_h] =`)}${renderMatrix(e.kc, { compact: true })}${T('+')}${renderMatrix(e.kh, { compact: true })}${T('=')}${renderMatrix(e.kmat, { rowLabels: lbl, colLabels: lbl, unit: u_K() })}</div>
        <div class="eq">${T(tx`\{f^{(${S.sel + 1})}\} = \{f_Q\} + \{f_q\} + \{f_h\} =`)}${renderMatrix(e.fQ, { rowLabels: lbl })}${T('+')}${renderMatrix(e.fq, {})}${T('+')}${renderMatrix(e.fh, {})}${T('=')}${renderMatrix(e.f, { unit: u.E })}</div></div>`;
    }
    return h + pager();
  }

  /* ================================================================ *
   * PAGE 4: assembly
   * ================================================================ */
  function pageAssembly() {
    const R = S.R, u = U();
    const ne = R.elements.length;
    if (S.asm >= ne) S.asm = ne - 1;
    let h = head(4, 'Global conductivity matrix and load vector — assembly', 'Each element’s [k] and {f} are added into the global system at the rows/columns of its nodes. Shared nodes accumulate contributions from every element that touches them.');
    h += `<div class="card"><h3>Node-to-global-DOF mapping</h3>
      <div class="why"><b>Why:</b> with one temperature per node, global DOF n is simply T<sub>n</sub>. Local DOF a of an element (its a-th node) goes to global row/column = that node’s number.</div>
      ${table(['element', 'local → global', ...((is1() ? ['1 (i)', '2 (j)'] : ['1 (i)', '2 (j)', '3 (m)']))], R.elements.map((q) => [q.index + 1, q.ids.join(', '), ...q.dofs.map((d) => tl(d))]), { rowClass: (k) => (k === S.sel ? 'sel' : '') })}</div>`;
    h += elemChooser();
    const e = R.elements[S.sel];
    h += `<div class="card"><h3>Where element ${S.sel + 1} goes</h3>
      ${TD(tx`K_{g(a)\,g(b)} \mathrel{+}= k^{(e)}_{ab},\qquad F_{g(a)} \mathrel{+}= f^{(e)}_a`)}
      <div class="eq">${renderMatrix(e.dofs.map((a) => e.dofs.map((b) => `K(${a + 1},${b + 1})`)), { rowLabels: e.dofs.map(tl), colLabels: e.dofs.map(tl), factor: 1 })}${T(tx`\leftarrow`)}${renderMatrix(e.kmat, { rowLabels: e.dofs.map(tl), colLabels: e.dofs.map(tl), unit: u_K() })}
      ${T(tx`\qquad`)}${renderMatrix(e.dofs.map((a) => `F(${a + 1})`), { factor: 1 })}${T(tx`\leftarrow`)}${renderMatrix(e.f, { unit: u.E })}</div></div>`;
    h += `<div class="card"><h3>Step-by-step assembly</h3>
      <div class="row"><span class="note">Add elements 1 … </span><input type="range" min="0" max="${ne - 1}" value="${S.asm}" data-act="asm" style="flex:1;max-width:420px"><b id="asmLbl">${S.asm + 1}</b><span class="note">of ${ne}</span>
      <label class="note" style="margin-left:12px"><input type="checkbox" data-act="focus"${S.focus ? ' checked' : ''}> focus on the selected element’s rows/columns</label></div>
      <div id="asmBox">${asmBox()}</div></div>`;
    h += `<div class="card"><h3>Global load vector {F}</h3>
      ${table(['DOF', 'point source', 'generation', 'specified flux', 'convection hT∞', `{F} [${u.E}]`], R.F.map((v, d) => [tl(d), fmt(R.Fpt[d]), fmt(R.FQ[d]), fmt(R.Fq[d]), fmt(R.Fh[d]), `<b>${fmt(v)}</b>`]), { rowClass: (d) => (e.dofs.includes(d) ? 'sel' : '') })}
      <p class="note">Highlighted rows receive a contribution from element ${S.sel + 1}.</p></div>`;
    return h + pager();
  }
  function asmBox() {
    const R = S.R;
    const q = R.elements[S.asm];
    const K = THERMAL.assembleUpTo(R, S.asm);
    const F = R.F.map(() => 0);
    R.Fpt.forEach((v, i) => (F[i] = v));
    for (let k = 0; k <= S.asm; k++) R.elements[k].dofs.forEach((d, a) => (F[d] += R.elements[k].f[a]));
    const sel = R.elements[S.sel];
    const touched = new Set(q.dofs), selSet = new Set(sel.dofs);
    let idx = [...Array(R.nn).keys()];
    if (S.focus) idx = sel.dofs.slice().sort((a, b) => a - b);
    const last = S.asm === R.elements.length - 1;
    return `<p class="note">Yellow = entries changed by element ${S.asm + 1} (nodes ${q.ids.join(', ')}).${last ? ` All elements added — this is the complete global [K]; purple = other entries that receive a contribution from the selected element ${S.sel + 1}.` : ''} {F} starts with the point sources and accumulates element loads.</p>
      <div class="mat-scroll"><div class="eq" style="margin:0">${renderMatrix(idx.map((i) => idx.map((j) => K[i][j])), {
        rowLabels: idx.map(tl), colLabels: idx.map(tl), unit: u_K(), compact: R.nn > 12,
        cellClass: (i, j, v) => { const a = idx[i], b = idx[j]; if (touched.has(a) && touched.has(b)) return 'h1'; if (last && selSet.has(a) && selSet.has(b)) return 'h2'; return v === 0 ? 'zero' : ''; },
      })}${renderMatrix(idx.map((i) => F[i]), { colLabels: ['{F}'], cellClass: (i) => (touched.has(idx[i]) ? 'h1' : ''), unit: U().E })}</div></div>
      ${last ? `<p class="note">[K] is symmetric and banded. Without a prescribed temperature or convection it would be singular (adding a constant to every T changes nothing).</p>` : ''}`;
  }

  /* ================================================================ *
   * PAGE 5: boundary conditions
   * ================================================================ */
  function pageBC() {
    const R = S.R, u = U();
    const pset = new Set(R.presc);
    let h = head(5, 'Thermal boundary conditions and the reduced system', 'Flux, convection and heat sources are already inside [K] and {F}. Prescribed temperatures are “essential” conditions: they are imposed by partitioning the system into known and unknown temperatures.');
    h += `<div class="card"><h3>Types of boundary condition in this model</h3>
      <ul class="step-list">
        <li><b>Prescribed temperature</b> (essential): ${R.presc.length ? R.presc.map((p, k) => `${tl(p)} = ${fmt(R.Tp[k])} ${u.T}`).join(', ') : 'none — convection alone fixes the temperature level'}.</li>
        <li><b>Specified heat flux / heat rate</b> (natural): enters {F} only. Total specified flux into the body = ${fmt(R.Fq.reduce((a, b) => a + b, 0))} ${u.E}; point sources = ${fmt(R.Fpt.reduce((a, b) => a + b, 0))} ${u.E}.</li>
        <li><b>Convection</b> (mixed): −k∂T/∂n = h(T − T∞) adds h-terms to [K] <i>and</i> hT∞-terms to {F} (total hT∞ load = ${fmt(R.Fh.reduce((a, b) => a + b, 0))} ${u.E}).</li>
        <li><b>Insulated</b> boundaries need nothing: q = 0 is the natural default.</li></ul></div>`;
    h += `<div class="card"><h3>Known and unknown quantities</h3>${table(['node', 'temperature', `heat load {F} [${u.E}]`], R.F.map((v, d) => pset.has(d) ? [tl(d), `<span class="badge bad">known</span> ${fmt(R.Tp[R.presc.indexOf(d)])} ${u.T}`, `${fmt(v)} + unknown reaction R`] : [tl(d), '<span class="badge ok">unknown</span>', fmt(v)]))}</div>`;
    const tvec = R.F.map((_, d) => (pset.has(d) ? fmt(R.Tp[R.presc.indexOf(d)]) : `<span class="sym">${tl(d)}</span>`));
    const fvec = R.F.map((v, d) => (pset.has(d) ? `${fmt(v)} + <span class="sym">R<sub>${d + 1}</sub></span>` : fmt(v)));
    h += `<div class="card"><h3>Assembled system [K]{T} = {F}</h3><p class="note">Greyed rows/columns belong to known temperatures.</p>
      <div class="mat-scroll"><div class="eq" style="margin:0">${renderMatrix(R.K, { rowLabels: R.K.map((_, i) => tl(i)), colLabels: R.K.map((_, i) => tl(i)), compact: R.nn > 10, unit: '', cellClass: (i, j, v) => (pset.has(i) || pset.has(j) ? 'dim' : v === 0 ? 'zero' : '') })}${renderMatrix(tvec, { factor: 1 })}${T('=')}${renderMatrix(fvec, { factor: 1 })}</div></div></div>`;
    const lf = R.free.map(tl), lp = R.presc.map(tl);
    h += `<div class="card"><h3>Partition and reduce</h3>
      ${TD(tx`\begin{bmatrix}K_{ff}&K_{fp}\\K_{pf}&K_{pp}\end{bmatrix}\begin{Bmatrix}T_f\\T_p\end{Bmatrix} = \begin{Bmatrix}F_f\\F_p+R_p\end{Bmatrix}\ \Rightarrow\ [K_{ff}]\{T_f\} = \{F_f\} - [K_{fp}]\{T_p\}`)}
      <div class="why"><b>Why:</b> the rows of known temperatures contain the unknown heat-rate reactions R<sub>p</sub>, so they are set aside; the known temperatures multiply columns K<sub>fp</sub> and are moved to the right-hand side.</div>`;
    if (R.presc.length) h += `<div class="eq">${T(tx`[K_{fp}]\{T_p\} =`)}${renderMatrix(R.Kfp, { rowLabels: lf, colLabels: lp, compact: true })}${renderMatrix(R.Tp, {})}${T('=')}${renderMatrix(R.Kfp_Tp, { unit: u.E })}</div>`;
    else h += '<p class="note">No temperature is prescribed: [K<sub>ff</sub>] = [K] (convection makes it non-singular).</p>';
    h += `<h4>Reduced system (${R.free.length} equations)</h4><div class="mat-scroll"><div class="eq" style="margin:0">${renderMatrix(R.Kff, { rowLabels: lf, colLabels: lf, unit: u_K(), compact: R.free.length > 10 })}${renderMatrix(lf.map((l) => `<span class="sym">${l}</span>`), { factor: 1 })}${T('=')}${renderMatrix(R.rhs, { unit: u.E })}</div></div>`;
    if (R.presc.length)
      h += `<details class="more"><summary>Equivalent textbook form (keep full size: zero the rows/columns of known T, put 1 on the diagonal)</summary>
        <p class="note">This is the “modified matrix” method used in Logan’s examples: the known temperature appears directly in {F}, and K<sub>ip</sub>·T<sub>p</sub> has been moved to the right-hand side of every other row.</p>
        <div class="mat-scroll"><div class="eq" style="margin:0">${renderMatrix(R.Kmod, { rowLabels: R.Kmod.map((_, i) => tl(i)), colLabels: R.Kmod.map((_, i) => tl(i)), compact: R.nn > 10 })}${renderMatrix(R.K.map((_, i) => `<span class="sym">${tl(i)}</span>`), { factor: 1 })}${T('=')}${renderMatrix(R.Fmod, {})}</div></div></details>`;
    h += `</div>`;
    return h + pager();
  }

  /* ================================================================ *
   * PAGE 6: solve
   * ================================================================ */
  function pageSolve() {
    const R = S.R, u = U();
    let h = head(6, 'Solve for the nodal temperatures', 'Gaussian elimination reduces [K<sub>ff</sub>] to upper-triangular form; back-substitution then gives the unknown temperatures from the last one up.');
    h += msgs(false);
    const lf = R.free.map(tl), G = R.gauss;
    if (!G) h += '<div class="msg warn">Every temperature is prescribed — nothing to solve.</div>';
    else if (!G.ok) return h + pager();
    else {
      h += `<div class="card"><h3>Method</h3>${TD(tx`\{T_f\} = [K_{ff}]^{-1}\left(\{F_f\} - [K_{fp}]\{T_p\}\right)`)}
        <div class="why"><b>Forward elimination:</b> for each pivot row p, subtract m<sub>r</sub> = a<sub>rp</sub>/a<sub>pp</sub> × (row p) from each row r below it. <b>Back-substitution:</b> T<sub>n</sub> = b<sub>n</sub>/a<sub>nn</sub>, then each earlier unknown from its row.</div></div>`;
      if (G.recorded) {
        h += `<div class="card"><h3>Forward elimination</h3>`;
        const n = R.free.length;
        G.steps.forEach((st) => {
          if (st.stage === 'start') h += `<div class="gauss-step"><b>Start</b> — augmented matrix [K<sub>ff</sub> | b]${augMat(st.matrix, lf, -1)}</div>`;
          else if (st.pivotRow < n - 1) {
            const ml = st.mults.map((m) => `m<sub>${lf[m.row]}</sub> = ${fmt(m.factor, 4)}`).join(', ');
            h += `<div class="gauss-step"><b>Pivot ${st.pivotRow + 1}</b> (row ${lf[st.pivotRow]}, a<sub>pp</sub> = ${fmt(st.pivot)}): ${ml ? 'multipliers ' + ml + ' (row r ← row r − m<sub>r</sub> × row ' + lf[st.pivotRow] + ')' : 'nothing to eliminate'}${augMat(st.matrix, lf, st.pivotRow)}</div>`;
          }
        });
        h += `</div><div class="card"><h3>Back-substitution</h3>`;
        G.back.forEach((b) => {
          const terms = b.terms.map((t) => tx` - (${texNum(t.a)})(${texNum(t.x)})`).join('');
          h += TD(tx`${tlt(R.free[b.i])} = \frac{${texNum(b.rhs)}${terms}}{${texNum(b.diag)}} = ${texNum(b.value)}\ ${tu(u.T)}`);
        });
        h += `</div>`;
      } else h += `<div class="card"><h3>Large system</h3><p>${R.free.length} unknowns: the same elimination is performed internally (a printout of every stage would not be readable). Models with ≤ 10 unknown temperatures show every stage.</p></div>`;
      const res = R.Kff.map((row, i) => row.reduce((s, v, j) => s + v * G.x[j], 0) - R.rhs[i]);
      const rn = Math.sqrt(res.reduce((s, v) => s + v * v, 0)), bn = Math.sqrt(R.rhs.reduce((s, v) => s + v * v, 0)) || 1;
      h += `<div class="card"><h3>Check</h3><p class="note">Relative residual ‖[K<sub>ff</sub>]{T<sub>f</sub>} − {b}‖/‖{b}‖ = ${fmt(rn / bn, 3)}.</p></div>`;
    }
    h += `<div class="card"><h3>Nodal temperatures</h3>${tempTable()}${refTable()}</div>`;
    return h + pager();
  }
  function augMat(M, lf, piv) {
    const n = lf.length;
    return `<div class="mat-scroll" style="border:0;padding:4px 0"><div class="eq" style="margin:0">${renderMatrix(M.map((r) => r.slice(0, n)), { rowLabels: lf, colLabels: lf, compact: n > 6, cellClass: (i, j, v) => (i === piv && j === piv ? 'piv' : piv >= 0 && j === piv && i > piv ? 'h3' : v === 0 ? 'zero' : '') })}<span style="font-size:20px;color:var(--mut)">|</span>${renderMatrix(M.map((r) => r[n]), { colLabels: ['b'] })}</div></div>`;
  }
  function tempTable() {
    const R = S.R, u = U(), pset = new Set(R.presc);
    return table(['node', is1() ? `x [${u.L}]` : `x, y [${u.L}]`, `T [${u.T}]`, 'status'], S.model.nodes.map((n, i) => [i + 1, is1() ? fmt(n.x) : `${fmt(n.x)}, ${fmt(n.y)}`, `<b>${fmt(R.T[i], 6)}</b>`, pset.has(i) ? 'prescribed' : 'solved']));
  }
  function refTable() {
    const ref = S.model.reference;
    if (!ref || !ref.T) return '';
    return `<h4>Comparison with the reference</h4>${table(['node', 'this tool', 'reference', 'difference'], Object.entries(ref.T).map(([n, v]) => [n, fmt(S.R.T[n - 1], 6), fmt(v, 6), `${fmt(S.R.T[n - 1] - v, 3)} (${Math.abs(v) > 0 ? ((Math.abs(S.R.T[n - 1] - v) / Math.abs(v)) * 100).toFixed(3) + ' %' : '—'})`]))}<p class="note">${esc(ref.source)}</p>`;
  }

  /* ================================================================ *
   * PAGE 7: heat flux & energy balance
   * ================================================================ */
  function pageFlux() {
    const R = S.R, u = U(), e = R.elements[S.sel];
    let h = head(7, 'Temperature gradients, heat flux and energy balance', 'Fourier’s law turns the (constant) element temperature gradient into heat flux. Reactions at fixed-temperature nodes and an overall energy balance confirm the solution.');
    h += `<div class="card"><h3>Fourier’s law and sign convention</h3>
      ${is1() ? TD(tx`q_x = -k\frac{dT}{dx} = -k[B]\{t\},\qquad \text{heat rate } \dot q = q_x A`) : TD(tx`\begin{Bmatrix}q_x\\q_y\end{Bmatrix} = -[D]\begin{Bmatrix}\partial T/\partial x\\ \partial T/\partial y\end{Bmatrix} = -[D][B]\{t\}`)}
      <div class="why"><b>Sign convention:</b> heat flows down the temperature gradient. A positive q<sub>x</sub> means heat flowing in the +x direction; if T decreases with x, dT/dx &lt; 0 and q<sub>x</sub> &gt; 0. The flux is larger for larger conductivity k and steeper gradients.</div></div>`;
    h += elemChooser();
    if (is1()) {
      h += `<div class="card"><h3>Element ${S.sel + 1}</h3>
        ${TD(tx`\frac{dT}{dx} = \frac{t_j - t_i}{x_j - x_i} = \frac{${texNum(e.Te[1])} - ${texPar(e.Te[0])}}{${texNum(e.xj)} - ${texPar(e.xi)}} = ${texNum(e.grad)}\ ${tu(u.T + '/' + u.L)}`)}
        ${TD(tx`q_x = -k\frac{dT}{dx} = -(${texNum(e.k)})(${texNum(e.grad)}) = ${texNum(e.flux)}\ ${tu(u_q())}`)}
        ${TD(tx`\dot q = q_x A = (${texNum(e.flux)})(${texNum(e.A)}) = ${texNum(e.rate)}\ ${tu(u.E)}`)}
        <p class="note">${e.rate > 0 ? 'Positive: heat flows toward +x (from node ' + (e.xi < e.xj ? e.ids[0] : e.ids[1]) + ' toward node ' + (e.xi < e.xj ? e.ids[1] : e.ids[0]) + ').' : e.rate < 0 ? 'Negative: heat flows toward −x.' : 'No conduction through this element.'}</p></div>`;
      h += `<div class="card"><h3>All elements</h3>${table(['element', 'nodes', `dT/dx [${u.T}/${u.L}]`, `q<sub>x</sub> [${u_q()}]`, `heat rate qA [${u.E}]`, `lateral/end convection loss [${u.E}]`], R.elements.map((q) => [q.index + 1, q.ids.join('–'), fmt(q.grad, 5), fmt(q.flux, 5), fmt(q.rate, 5), fmt(q.convLoss, 5)]), { rowClass: (k) => (k === S.sel ? 'sel' : '') })}</div>`;
    } else {
      h += `<div class="card"><h3>Element ${S.sel + 1}</h3>
        <div class="eq">${T(tx`\{g\} = [B]\{t\} =`)}${renderMatrix(e.B, { compact: true })}${renderMatrix(e.Te, { rowLabels: e.dofs.map(tl) })}${T('=')}${renderMatrix(e.grad, { rowLabels: ['∂T/∂x', '∂T/∂y'], unit: `${u.T}/${u.L}` })}</div>
        <div class="eq">${T(tx`\{q\} = -[D]\{g\} = -`)}${renderMatrix(e.D, {})}${renderMatrix(e.grad, {})}${T('=')}${renderMatrix(e.flux, { rowLabels: ['q<sub>x</sub>', 'q<sub>y</sub>'], unit: u_q() })}</div>
        ${TD(tx`|q| = \sqrt{q_x^2+q_y^2} = ${texNum(e.fluxMag)}\ ${tu(u_q())},\qquad \theta = \tan^{-1}(q_y/q_x) = ${texNum(e.fluxDir, 4)}^\circ`)}</div>`;
      h += `<div class="card"><h3>All elements</h3>${table(['element', 'nodes', 'T at centroid', '∂T/∂x', '∂T/∂y', `q<sub>x</sub> [${u_q()}]`, 'q<sub>y</sub>', '|q|', 'direction [°]'], R.elements.map((q) => [q.index + 1, q.ids.join(', '), fmt(q.Tc, 5), fmt(q.grad[0], 4), fmt(q.grad[1], 4), fmt(q.flux[0], 4), fmt(q.flux[1], 4), fmt(q.fluxMag, 4), q.fluxDir.toFixed(1)]), { rowClass: (k) => (k === S.sel ? 'sel' : '') })}</div>`;
    }
    // reactions
    h += `<div class="grid2"><div class="card"><h3>Heat rate at prescribed-temperature nodes</h3>
      <div class="why"><b>Why:</b> to hold a node at its prescribed temperature, heat must be supplied or removed there. From the set-aside rows: R<sub>p</sub> = Σ K<sub>pj</sub>T<sub>j</sub> − F<sub>p</sub> (positive = heat entering the body).</div>`;
    if (!R.reactions.length) h += '<p class="note">No prescribed temperatures.</p>';
    R.reactions.forEach((r) => {
      const terms = r.terms.slice(0, 6).map((t) => tx`(${texNum(t.K, 4)})(${texNum(t.T, 5)})`).join(' + ');
      h += TD(tx`R_{${r.node + 1}} = ${terms}${r.terms.length > 6 ? tx` + \dots` : ''} - ${texPar(r.F)} = ${texNum(r.R)}\ ${tu(u.E)}`);
    });
    h += `</div>`;
    const b = R.balance;
    const inn = b.genIn + b.fluxIn + b.pointIn + b.reactIn;
    const ref = Math.max(Math.abs(inn), Math.abs(b.convOut), ...b.convParts.map((c) => Math.abs(c.v)), Math.abs(b.genIn), Math.abs(b.fluxIn), Math.abs(b.pointIn), Math.abs(b.reactIn), 1e-300);
    h += `<div class="card"><h3>Energy balance</h3>${table(['term', `heat rate [${u.E}]`], [
      ['internal generation (in)', fmt(b.genIn)], ['specified heat flux (in)', fmt(b.fluxIn)], ['point sources (in)', fmt(b.pointIn)], ['through prescribed-T nodes (in)', fmt(b.reactIn)],
      ['<b>total in</b>', `<b>${fmt(inn)}</b>`], ...b.convParts.map((c) => [`convection out — ${c.where}${c.v < 0 ? " (− : heat in)" : ""}`, fmt(c.v)]), ['<b>total convected out</b>', `<b>${fmt(tiny(b.convOut, ref))}</b>`],
      ['<b>in − out</b>', `<b>${fmt(tiny(inn - b.convOut, ref), 3)}</b>`]])}
      <div class="msg ${Math.abs(inn - b.convOut) <= 1e-8 * ref ? 'ok' : 'warn'}">${Math.abs(inn - b.convOut) <= 1e-8 * ref ? 'Energy is conserved: everything that enters leaves by convection (to round-off).' : 'Energy balance residual is larger than expected.'}</div></div></div>`;
    return h + pager();
  }

  /* ================================================================ *
   * PAGE 8: visualisation
   * ================================================================ */
  function pageResults() {
    const R = S.R, u = U();
    let h = head(8, is1() ? 'Temperature profile and heat flow' : 'Temperature contours and heat-flux field', is1() ? 'Piecewise-linear temperature distribution along the bar (exact at the nodes for many 1D problems) and the rod coloured by temperature.' : 'Colour = linearly interpolated temperature inside each triangle; thin lines = isotherms; arrows = constant heat-flux vector of each element (length ∝ |q|), always crossing isotherms from hot to cold.');
    if (is1()) {
      h += `<div class="card"><h3>T(x)</h3><div style="max-width:900px;margin:0 auto">${profile1D()}</div></div>`;
      h += `<div class="card"><h3>Rod coloured by temperature</h3><div style="max-width:900px;margin:0 auto">${draw1D({ temps: true })}</div></div>`;
      h += `<div class="card"><h3>Heat flux by element</h3>${table(['element', `q<sub>x</sub> [${u_q()}]`, `heat rate [${u.E}]`, 'direction'], R.elements.map((q) => [q.index + 1, fmt(q.flux, 5), fmt(q.rate, 5), q.flux > 0 ? '→ +x' : q.flux < 0 ? '← −x' : '—']))}</div>`;
    } else {
      h += `<div class="card"><div class="toggles"><label><input type="checkbox" data-opt="iso"${S.iso ? ' checked' : ''}> isotherms</label><label><input type="checkbox" data-opt="arrows"${S.arrows ? ' checked' : ''}> heat-flux arrows</label><label><input type="checkbox" data-show="node"${S.show.node ? ' checked' : ''}> node numbers</label></div>
        <div id="resBox" style="max-width:900px;margin:0 auto">${draw2D({ temps: true })}</div></div>`;
      const e = R.elements[S.sel];
      h += `<div class="grid2"><div class="card"><h3>Selected element ${S.sel + 1}</h3><dl class="kv"><dt>nodes</dt><dd>${e.ids.join(', ')}</dd><dt>nodal T</dt><dd>${e.Te.map((v) => fmt(v, 5)).join(', ')} ${u.T}</dd>
        <dt>q<sub>x</sub>, q<sub>y</sub></dt><dd>${fmt(e.flux[0], 4)}, ${fmt(e.flux[1], 4)} ${u_q()}</dd><dt>|q|, direction</dt><dd>${fmt(e.fluxMag, 4)} ${u_q()}, ${e.fluxDir.toFixed(1)}°</dd></dl></div>
        <div class="card"><h3>Extremes</h3>${(() => { const imax = R.T.indexOf(Math.max(...R.T)), imin = R.T.indexOf(Math.min(...R.T)); const kq = R.elements.reduce((b, q, k) => (q.fluxMag > R.elements[b].fluxMag ? k : b), 0); return `<dl class="kv"><dt>max T</dt><dd>${fmt(R.T[imax], 6)} ${u.T} at node ${imax + 1}</dd><dt>min T</dt><dd>${fmt(R.T[imin], 6)} ${u.T} at node ${imin + 1}</dd><dt>max |q|</dt><dd>${fmt(R.elements[kq].fluxMag, 4)} ${u_q()} in element ${kq + 1}</dd></dl>`; })()}</div></div>`;
    }
    h += `<div class="card"><h3>Nodal temperatures</h3>${tempTable()}${refTable()}</div>`;
    return h + pager();
  }

  /* ================================================================ *
   * rendering & events
   * ================================================================ */
  const RENDER = { model: pageModel, shape: pageShape, elem: pageElem, assembly: pageAssembly, bc: pageBC, solve: pageSolve, flux: pageFlux, results: pageResults };
  function resolve() {
    try { S.R = THERMAL.solve(S.model); } catch (err) { S.R = { errors: ['Unexpected input problem: ' + err.message], warnings: [], elements: [] }; }
    if (S.R.elements && S.sel >= S.R.elements.length) S.sel = Math.max(0, S.R.elements.length - 1);
  }
  function renderNav() {
    let h = '<div class="navt">Solution steps</div>';
    PAGES.forEach((p, k) => (h += `<button data-go="${p.id}" class="${p.id === S.page ? 'on' : ''}"${avail(p) ? '' : ' disabled title="Fix the model errors first"'}><span class="n">${k + 1}</span><span class="lbl">${p.t}</span></button>`));
    h += `<div class="navfoot">${S.R.errors.length ? '<span class="badge bad">model has errors</span>' : S.R.T ? '<span class="badge ok">solved</span>' : ''}<br><br>All calculations are performed locally by the tool’s own FEM code.</div>`;
    $('#nav').innerHTML = h;
  }
  function render(scrollTop) {
    const p = PAGES.find((q) => q.id === S.page);
    if (!avail(p)) S.page = 'model';
    renderNav();
    const main = $('#main');
    main.innerHTML = RENDER[S.page]();
    typeset(main);
    if (scrollTop) window.scrollTo(0, 0);
  }
  function refreshModelSide() {
    renderNav();
    const mb = $('#meshBox'), sb = $('#sumBox');
    if (mb) mb.innerHTML = drawModel();
    if (sb) sb.innerHTML = modelSummary();
  }
  function setPath(obj, path, v) {
    const ks = path.split('.');
    let o = obj;
    for (let i = 0; i < ks.length - 1; i++) { if (o[ks[i]] === undefined) o[ks[i]] = {}; o = o[ks[i]]; }
    o[ks[ks.length - 1]] = v;
  }
  function loadModel(m, caseId) {
    S.model = deep(m);
    if (S.model.dim === '2D' && !S.model.edges) S.model.edges = [];
    if (!S.model.defaults) {
      const e = S.model.elements[0] || {};
      S.model.defaults = S.model.dim === '2D' ? { kxx: e.kxx ?? 45, t: e.t ?? 0.01, Q: e.Q ?? 0 } : { k: e.k ?? 1, A: e.A ?? 1, P: e.P ?? 0, h: e.h ?? 0, Tinf: e.Tinf ?? 0, Q: e.Q ?? 0, q: e.q ?? 0 };
    }
    S.caseId = caseId || '';
    S.sel = 0;
    resolve();
    S.asm = S.R.elements ? Math.max(0, S.R.elements.length - 1) : 0;
    save();
    $('#caseSel').value = S.caseId;
  }
  function blank(dim) {
    if (dim === '2D')
      return { title: 'New 2D model', dim: '2D', units: { L: 'm', E: 'W', T: '°C' }, nodes: [n2(0, 0, { fixT: true, T: 100 }), n2(0.1, 0), n2(0.1, 0.1), n2(0, 0.1, { fixT: true, T: 100 })],
        elements: [{ n: [1, 2, 3], kxx: 45, kyy: 45, t: 0.01, Q: 0 }, { n: [1, 3, 4], kxx: 45, kyy: 45, t: 0.01, Q: 0 }], edges: [{ a: 2, b: 3, type: 'conv', h: 25, Tinf: 20, q: 0 }] };
    return { title: 'New 1D model', dim: '1D', units: { L: 'm', E: 'W', T: '°C' }, nodes: [n1(0, { fixT: true, T: 100 }), n1(0.5), n1(1, { hEnd: 25, TinfEnd: 20 })],
      elements: [{ n: [1, 2], k: 20, A: 0.01, P: 0.4, h: 0, Tinf: 20, Q: 0, q: 0 }, { n: [2, 3], k: 20, A: 0.01, P: 0.4, h: 0, Tinf: 20, Q: 0, q: 0 }] };
  }

  function onChange(ev) {
    const t = ev.target;
    if (t.matches('[data-path]')) {
      const path = t.getAttribute('data-path');
      let v;
      if (t.type === 'checkbox') v = t.checked;
      else if (t.type === 'number') {
        v = FEM.num(t.value);
        if (t.hasAttribute('data-int')) v = Number.isFinite(v) ? Math.round(v) : v;
        t.classList.toggle('invalid', !Number.isFinite(v));
      } else v = t.value;
      setPath(S.model, path, v);
      S.caseId = ''; $('#caseSel').value = '';
      resolve(); save();
      if (/fixT$|\.type$/.test(path)) { render(); return; }
      refreshModelSide();
      return;
    }
    if (t.matches('[data-units]')) { const p = UNIT_PRESETS[t.value]; S.model.units = { L: p.L, E: p.E, T: p.T }; resolve(); save(); render(); return; }
    if (t.matches('[data-dim]')) {
      if (t.value === S.model.dim) return;
      if (!confirm(`Switch to a ${t.value} model? A starter ${t.value} model replaces the current one.`)) { t.value = S.model.dim; return; }
      loadModel(blank(t.value), ''); render(); return;
    }
    if (t.matches('[data-show]')) {
      S.show[t.getAttribute('data-show')] = t.checked;
      if ($('#meshBox')) $('#meshBox').innerHTML = drawModel();
      if ($('#resBox')) $('#resBox').innerHTML = draw2D({ temps: true });
      return;
    }
    if (t.matches('[data-opt]')) { S[t.getAttribute('data-opt')] = t.checked; $('#resBox').innerHTML = draw2D({ temps: true }); return; }
    if (t.matches('[data-act="focus"]')) { S.focus = t.checked; $('#asmBox').innerHTML = asmBox(); return; }
    if (t.matches('[data-selbox]')) { S.sel = +t.value; render(); }
  }
  function onInput(ev) {
    const t = ev.target;
    if (t.matches('[data-act="asm"]')) { S.asm = +t.value; $('#asmLbl').textContent = S.asm + 1; $('#asmBox').innerHTML = asmBox(); }
  }
  function onClick(ev) {
    const t = ev.target.closest('button, .el');
    if (!t) return;
    if (t.classList.contains('el') && t.hasAttribute('data-e')) {
      S.sel = +t.getAttribute('data-e');
      if (S.page === 'model') {
        refreshModelSide();
        document.querySelectorAll('table.inp')[1].querySelectorAll('tbody tr').forEach((tr, k) => tr.classList.toggle('sel', k === S.sel));
      } else render();
      return;
    }
    if (t.hasAttribute('data-go')) { S.page = t.getAttribute('data-go'); render(true); return; }
    if (t.hasAttribute('data-sel')) { S.sel = +t.getAttribute('data-sel'); render(); return; }
    if (t.hasAttribute('data-selstep')) { const n = S.R.elements.length; S.sel = (S.sel + +t.getAttribute('data-selstep') + n) % n; render(); return; }
    if (t.hasAttribute('data-del')) {
      const [arr, idx] = t.getAttribute('data-del').split('.');
      const i = +idx, m = S.model;
      if (arr === 'nodes') {
        const usedBy = m.elements.filter((e) => e.n.map(Number).includes(i + 1)).length;
        if (usedBy && !confirm(`Node ${i + 1} is used by ${usedBy} element(s). Delete it and those elements?`)) return;
        m.elements = m.elements.filter((e) => !e.n.map(Number).includes(i + 1));
        if (m.edges) m.edges = m.edges.filter((g) => +g.a !== i + 1 && +g.b !== i + 1);
        m.nodes.splice(i, 1);
        const ren = (v) => (+v > i + 1 ? +v - 1 : +v);
        m.elements.forEach((e) => (e.n = e.n.map(ren)));
        (m.edges || []).forEach((g) => { g.a = ren(g.a); g.b = ren(g.b); });
      } else m[arr].splice(i, 1);
      S.caseId = ''; resolve(); save(); render();
      return;
    }
    const act = t.getAttribute('data-act');
    if (!act) return;
    const m = S.model;
    const val = (id) => FEM.num($('#' + id).value);
    const d = m.defaults || {};
    if (act === 'addNode') m.nodes.push(is1() ? n1((m.nodes.length ? Math.max(...m.nodes.map((n) => n.x)) : 0) + 1) : n2(0, 0));
    else if (act === 'addElem') {
      const n = m.nodes.length;
      if (is1()) m.elements.push({ n: [Math.max(1, n - 1), Math.max(1, n)], k: d.k ?? 1, A: d.A ?? 1, P: d.P ?? 0, h: d.h ?? 0, Tinf: d.Tinf ?? 0, Q: d.Q ?? 0, q: d.q ?? 0 });
      else m.elements.push({ n: [Math.max(1, n - 2), Math.max(1, n - 1), Math.max(1, n)], kxx: d.kxx ?? 45, kyy: d.kxx ?? 45, t: d.t ?? 0.01, Q: d.Q ?? 0 });
    } else if (act === 'addEdge') m.edges.push({ a: 1, b: 2, type: 'conv', h: 25, Tinf: 20, q: 0 });
    else if (act === 'gen1') {
      const n = Math.round(val('g_n')), L = val('g_L'), x0 = val('g_x0');
      if (!(n >= 1 && L > 0)) { alert('Mesh generator: length must be positive and n ≥ 1.'); return; }
      if (!confirm('Replace the current nodes and elements with the generated mesh?')) return;
      const props = { k: val('g_k'), A: val('g_A'), P: val('g_P'), h: val('g_h'), Tinf: val('g_Ti'), Q: val('g_Q'), q: val('g_q') };
      m.defaults = props;
      m.nodes = [...Array(n + 1).keys()].map((i) => n1(+(x0 + (L * i) / n).toPrecision(12)));
      m.elements = [...Array(n).keys()].map((i) => ({ n: [i + 1, i + 2], ...props }));
      S.sel = 0;
    } else if (act === 'gen2') {
      const nx = Math.round(val('g_nx')), ny = Math.round(val('g_ny')), Lx = val('g_Lx'), Ly = val('g_Ly');
      if (!(nx >= 1 && ny >= 1 && Lx > 0 && Ly > 0)) { alert('Mesh generator: sizes must be positive and divisions ≥ 1.'); return; }
      if (!confirm('Replace the current nodes, elements and edge conditions with the generated mesh?')) return;
      const g = FEM.rectMesh(val('g_x0'), val('g_y0'), Lx, Ly, nx, ny, $('#g_pat').value);
      const kk = val('g_k'), tt = val('g_t'), QQ = val('g_Q');
      m.defaults = { kxx: kk, t: tt, Q: QQ };
      m.nodes = g.nodes.map((p) => n2(+p.x.toPrecision(12), +p.y.toPrecision(12)));
      m.elements = g.elements.map((c) => ({ n: c, kxx: kk, kyy: kk, t: tt, Q: QQ }));
      m.edges = [];
      S.sel = 0;
    } else if (act === 'fixline') {
      const ax = $('#s_ax').value, v = val('s_val'), TT = val('s_T');
      const span = Math.max(1e-12, ...m.nodes.map((n) => Math.abs(n[ax])));
      let c = 0;
      m.nodes.forEach((n) => { if (Math.abs(n[ax] - v) <= 1e-9 * span) { n.fixT = true; n.T = TT; c++; } });
      if (!c) { alert(`No node has ${ax} = ${v}.`); return; }
    } else if (act === 'edgeline') {
      const ax = $('#e_ax').value, v = val('e_val'), type = $('#e_type').value;
      const span = Math.max(1e-12, ...m.nodes.map((n) => Math.abs(n[ax])));
      const on = (id) => Math.abs(m.nodes[id - 1][ax] - v) <= 1e-9 * span;
      const cnt = {};
      m.elements.forEach((e) => { const n = e.n.map(Number); [[n[0], n[1]], [n[1], n[2]], [n[2], n[0]]].forEach(([a, b]) => { const k = Math.min(a, b) + '-' + Math.max(a, b); cnt[k] = cnt[k] || { n: 0, a, b }; cnt[k].n++; }); });
      let added = 0;
      Object.values(cnt).forEach((c) => { if (c.n === 1 && on(c.a) && on(c.b)) { m.edges.push({ a: c.a, b: c.b, type, h: val('e_h'), Tinf: val('e_Ti'), q: val('e_q') }); added++; } });
      if (!added) { alert(`No boundary edge lies on ${ax} = ${v}.`); return; }
    } else if (act === 'genall') {
      const QQ = val('b_Q');
      m.elements.forEach((e) => (e.Q = QQ));
    } else return;
    S.caseId = ''; resolve(); save(); render();
  }

  function init() {
    const sel = $('#caseSel');
    sel.innerHTML = '<option value="">— custom model —</option>' + THERMAL_CASES.list.map((c) => `<option value="${c.id}">${esc(c.title)}</option>`).join('');
    sel.addEventListener('change', () => { const c = THERMAL_CASES.byId(sel.value); if (c) { loadModel(c, c.id); S.page = 'model'; render(true); } });
    const nw = (dim) => () => { if (!confirm(`Start a new ${dim} model? The current model will be replaced.`)) return; loadModel(blank(dim), ''); S.page = 'model'; render(true); };
    $('#btnNew1').addEventListener('click', nw('1D'));
    $('#btnNew2').addEventListener('click', nw('2D'));
    $('#btnExport').addEventListener('click', () => FEM.download((S.model.title || 'thermal-model').replace(/[^\w-]+/g, '_') + '.json', JSON.stringify(S.model, null, 2)));
    $('#btnImport').addEventListener('click', () => $('#fileIn').click());
    $('#fileIn').addEventListener('change', (ev) => {
      const f = ev.target.files[0];
      if (!f) return;
      f.text().then((txt) => {
        try {
          const m = JSON.parse(txt);
          if (!Array.isArray(m.nodes) || !Array.isArray(m.elements)) throw new Error('missing "nodes" or "elements" arrays');
          m.dim = m.dim === '2D' ? '2D' : '1D';
          m.units = m.units || { L: 'm', E: 'W', T: '°C' };
          loadModel(m, ''); S.page = 'model'; render(true);
        } catch (e) { alert('Could not read this file: ' + e.message); }
      });
      ev.target.value = '';
    });
    const main = $('#main');
    main.addEventListener('change', onChange);
    main.addEventListener('input', onInput);
    document.addEventListener('click', onClick);
    let stored = null;
    try { stored = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { stored = null; }
    if (stored && stored.model && Array.isArray(stored.model.nodes)) loadModel(stored.model, stored.caseId);
    else loadModel(THERMAL_CASES.list[0], THERMAL_CASES.list[0].id);
    render();
  }
  window.ThermalApp = { S, render };
  document.addEventListener('DOMContentLoaded', init);
})();
