/* fem-common.js — shared matrix algebra, equation solver with recorded steps,
 * number formatting and HTML/TeX rendering helpers.
 * Pure JavaScript, no external services. Works in the browser (window.FEM)
 * and in Node (module.exports) so the test scripts can reuse the same math. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FEM = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Matrix algebra
   * ------------------------------------------------------------------ */
  const zeros = (r, c) => Array.from({ length: r }, () => new Array(c).fill(0));
  const vzeros = (n) => new Array(n).fill(0);
  const clone = (A) => A.map((r) => r.slice());

  function matmul(A, B) {
    const r = A.length, n = B.length, c = B[0].length;
    const C = zeros(r, c);
    for (let i = 0; i < r; i++)
      for (let k = 0; k < n; k++) {
        const a = A[i][k];
        if (a === 0) continue;
        const Bk = B[k], Ci = C[i];
        for (let j = 0; j < c; j++) Ci[j] += a * Bk[j];
      }
    return C;
  }
  function matvec(A, x) {
    return A.map((row) => row.reduce((s, a, j) => s + a * x[j], 0));
  }
  function transpose(A) {
    return A[0].map((_, j) => A.map((row) => row[j]));
  }
  function scale(A, s) {
    return A.map((r) => r.map((v) => v * s));
  }
  function addInto(A, B) {
    for (let i = 0; i < A.length; i++) for (let j = 0; j < A[0].length; j++) A[i][j] += B[i][j];
    return A;
  }
  function sub(A, rows, cols) {
    return rows.map((i) => cols.map((j) => A[i][j]));
  }
  function subv(v, idx) {
    return idx.map((i) => v[i]);
  }
  function maxAbs(A) {
    let m = 0;
    for (const r of A) {
      if (Array.isArray(r)) for (const v of r) m = Math.max(m, Math.abs(v));
      else m = Math.max(m, Math.abs(r));
    }
    return m;
  }

  /* ------------------------------------------------------------------ *
   * Gaussian elimination (no pivoting: FE stiffness / conductivity
   * matrices are symmetric positive definite once properly constrained).
   * Records every forward-elimination stage and every back-substitution
   * line so the UI can display them as a hand calculation.
   * ------------------------------------------------------------------ */
  function gaussSolve(A, b, opts) {
    opts = opts || {};
    const n = b.length;
    const limit = opts.recordLimit == null ? 10 : opts.recordLimit;
    const record = n <= limit;
    const M = A.map((r, i) => r.concat([b[i]]));
    let ref = 0;
    for (let i = 0; i < n; i++) ref = Math.max(ref, Math.abs(A[i][i]));
    if (ref === 0) ref = 1;
    const tol = 1e-10 * ref;
    const steps = [];
    if (record) steps.push({ stage: 'start', matrix: clone(M) });
    for (let p = 0; p < n; p++) {
      const piv = M[p][p];
      if (!(Math.abs(piv) > tol)) {
        return { ok: false, singularAt: p, pivot: piv, steps, recorded: record };
      }
      const mults = [];
      for (let r = p + 1; r < n; r++) {
        const f = M[r][p] / piv;
        if (f !== 0) {
          for (let c = p; c <= n; c++) M[r][c] -= f * M[p][c];
          mults.push({ row: r, factor: f });
        }
        M[r][p] = 0;
      }
      if (record) steps.push({ stage: 'eliminate', pivotRow: p, pivot: piv, mults, matrix: clone(M) });
    }
    const x = vzeros(n);
    const back = [];
    for (let i = n - 1; i >= 0; i--) {
      let s = M[i][n];
      const terms = [];
      for (let j = i + 1; j < n; j++) {
        if (M[i][j] !== 0) terms.push({ j, a: M[i][j], x: x[j] });
        s -= M[i][j] * x[j];
      }
      x[i] = s / M[i][i];
      back.push({ i, rhs: M[i][n], diag: M[i][i], terms, value: x[i] });
    }
    return { ok: true, x, steps, back, upper: M, recorded: record };
  }

  /* ------------------------------------------------------------------ *
   * Number formatting
   * ------------------------------------------------------------------ */
  function cleanStr(s) {
    // strip trailing zeros of a fixed/precision string
    if (s.indexOf('e') >= 0) {
      // toPrecision gave exponent form for an ordinary number such as 5.00e+3 → "5000"
      const v = parseFloat(s);
      return Math.abs(v) < 1e21 ? String(v) : s;
    }
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    if (s === '-0') s = '0';
    return s;
  }
  function splitExp(x, sig) {
    const e = Math.floor(Math.log10(Math.abs(x)));
    let m = x / Math.pow(10, e);
    let ms = m.toPrecision(sig);
    if (Math.abs(parseFloat(ms)) >= 10) return { m: cleanStr((m / 10).toPrecision(sig)), e: e + 1 };
    return { m: cleanStr(ms), e };
  }
  /** HTML number: 1234.5, 0.0123, 6.096×10⁻⁴ */
  function fmt(x, sig) {
    sig = sig || 5;
    if (x === null || x === undefined || Number.isNaN(x)) return '—';
    if (!isFinite(x)) return x > 0 ? '∞' : '−∞';
    if (x === 0) return '0';
    const a = Math.abs(x);
    if (a >= 1e-3 && a < 1e6) {
      return cleanStr(x.toPrecision(sig)).replace(/^-/, '−');
    }
    const { m, e } = splitExp(x, sig);
    return `${m.replace(/^-/, '−')}×10<sup>${e}</sup>`;
  }
  /** Plain-text number (for exports / tooltips). */
  function fmtText(x, sig) {
    sig = sig || 5;
    if (x === 0) return '0';
    if (!isFinite(x)) return String(x);
    const a = Math.abs(x);
    if (a >= 1e-3 && a < 1e6) return cleanStr(x.toPrecision(sig));
    const { m, e } = splitExp(x, sig);
    return `${m}e${e}`;
  }
  /** TeX number. */
  function texNum(x, sig) {
    sig = sig || 5;
    if (x === 0) return '0';
    if (!isFinite(x)) return x > 0 ? '\\infty' : '-\\infty';
    const a = Math.abs(x);
    if (a >= 1e-3 && a < 1e6) return cleanStr(x.toPrecision(sig));
    const { m, e } = splitExp(x, sig);
    return `${m}\\times10^{${e}}`;
  }
  /** Signed TeX number in parentheses when negative: (−3.2) */
  function texPar(x, sig) {
    const s = texNum(x, sig);
    return x < 0 ? `(${s})` : s;
  }
  /** Choose a power-of-ten factor so that matrix entries read nicely. */
  function autoFactor(m) {
    if (m === 0 || !isFinite(m)) return 1;
    if (m >= 1e-2 && m < 1e4) return 1;
    return Math.pow(10, Math.floor(Math.log10(m)));
  }

  /* ------------------------------------------------------------------ *
   * HTML rendering helpers
   * ------------------------------------------------------------------ */
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** inline TeX placeholder; rendered by typeset() */
  const T = (tex) => `<span class="tex" data-tex="${esc(tex)}"></span>`;
  /** display TeX placeholder */
  const TD = (tex) => `<div class="tex texd" data-tex="${esc(tex)}"></div>`;

  function typeset(root) {
    const nodes = (root || document).querySelectorAll('.tex:not([data-done])');
    nodes.forEach((el) => {
      const tex = el.getAttribute('data-tex');
      const display = el.classList.contains('texd');
      if (typeof katex !== 'undefined') {
        try {
          katex.render(tex, el, { throwOnError: false, displayMode: display, strict: 'ignore' });
        } catch (e) {
          el.textContent = tex;
        }
      } else {
        el.textContent = tex;
        el.classList.add('tex-fallback');
      }
      el.setAttribute('data-done', '1');
    });
  }

  /**
   * Render a matrix / vector as an HTML table with brackets.
   * opts: rowLabels, colLabels, cellClass(i,j,v), cellTitle(i,j,v), factor ('auto'|number),
   *       sig, unit, prefix (HTML placed before), brace (true for {vector})
   */
  function renderMatrix(A, opts) {
    opts = opts || {};
    const isVec = !Array.isArray(A[0]);
    const M = isVec ? A.map((v) => [v]) : A;
    const r = M.length, c = r ? M[0].length : 0;
    const mx = maxAbs(M);
    let factor = opts.factor === undefined ? 'auto' : opts.factor;
    if (factor === 'auto') factor = autoFactor(mx);
    const sig = opts.sig || (factor === 1 ? 5 : 4);
    const tiny = mx * 1e-11;
    let h = '<div class="mat-wrap">';
    if (opts.prefix) h += `<div class="mat-prefix">${opts.prefix}</div>`;
    if (factor !== 1) h += `<div class="mat-factor">${fmt(factor, 3)}&thinsp;×</div>`;
    h += `<table class="mat${opts.brace || isVec ? ' brace' : ''}${opts.compact ? ' compact' : ''}">`;
    if (opts.colLabels) {
      h += '<thead><tr>';
      if (opts.rowLabels) h += '<th></th>';
      opts.colLabels.forEach((l) => (h += `<th class="cl">${l}</th>`));
      h += '</tr></thead>';
    }
    h += '<tbody>';
    for (let i = 0; i < r; i++) {
      h += '<tr>';
      if (opts.rowLabels) h += `<th class="rl">${opts.rowLabels[i]}</th>`;
      for (let j = 0; j < c; j++) {
        let v = M[i][j];
        if (Math.abs(v) < tiny) v = 0;
        let cls = [];
        if (j === 0) cls.push('bl');
        if (j === c - 1) cls.push('br');
        if (i === 0) cls.push('bt');
        if (i === r - 1) cls.push('bb');
        if (opts.cellClass) {
          const k = opts.cellClass(i, j, v);
          if (k) cls.push(k);
        }
        const title = opts.cellTitle ? ` title="${esc(opts.cellTitle(i, j, v))}"` : '';
        const txt = typeof v === 'string' ? v : fmt(v / factor, sig);
        h += `<td class="${cls.join(' ')}"${title}>${txt}</td>`;
      }
      h += '</tr>';
    }
    h += '</tbody></table>';
    if (opts.unit) h += `<div class="mat-unit">${opts.unit}</div>`;
    h += '</div>';
    return h;
  }

  /** Simple data table */
  function table(headers, rows, opts) {
    opts = opts || {};
    let h = `<div class="tbl-wrap"><table class="data${opts.cls ? ' ' + opts.cls : ''}"><thead><tr>`;
    headers.forEach((x) => (h += `<th>${x}</th>`));
    h += '</tr></thead><tbody>';
    rows.forEach((row, i) => {
      const rc = opts.rowClass ? opts.rowClass(i) : '';
      h += `<tr${rc ? ` class="${rc}"` : ''}>`;
      row.forEach((x) => (h += `<td>${x}</td>`));
      h += '</tr>';
    });
    h += '</tbody></table></div>';
    return h;
  }

  /* ------------------------------------------------------------------ *
   * Colour maps for contour plots
   * ------------------------------------------------------------------ */
  const MAPS = {
    // blue → white → red (signed quantities, temperature)
    diverging: [
      [0.0, [49, 54, 149]], [0.15, [69, 117, 180]], [0.3, [116, 173, 209]], [0.45, [224, 243, 248]],
      [0.55, [254, 224, 144]], [0.7, [253, 174, 97]], [0.85, [244, 109, 67]], [1.0, [165, 0, 38]],
    ],
    // blue → teal → yellow → red, no white band (temperature)
    thermal: [
      [0.0, [40, 50, 150]], [0.2, [55, 120, 205]], [0.4, [70, 185, 190]], [0.6, [235, 215, 90]], [0.8, [240, 135, 50]], [1.0, [175, 25, 40]],
    ],
    // dark blue → teal → yellow (magnitudes)
    sequential: [
      [0.0, [40, 24, 110]], [0.25, [45, 85, 160]], [0.5, [35, 140, 140]], [0.75, [120, 195, 80]], [1.0, [250, 230, 50]],
    ],
  };
  function colorAt(t, map) {
    const st = MAPS[map || 'diverging'];
    if (!(t >= 0)) t = 0;
    if (t > 1) t = 1;
    for (let k = 1; k < st.length; k++) {
      if (t <= st[k][0]) {
        const [t0, c0] = st[k - 1], [t1, c1] = st[k];
        const u = (t - t0) / (t1 - t0 || 1);
        return c0.map((v, i) => Math.round(v + u * (c1[i] - v)));
      }
    }
    return st[st.length - 1][1];
  }
  const rgb = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;
  function legendGradient(map) {
    const st = MAPS[map || 'diverging'];
    return `linear-gradient(to right, ${st.map(([t, c]) => `${rgb(c)} ${(t * 100).toFixed(0)}%`).join(', ')})`;
  }

  /* ------------------------------------------------------------------ *
   * Small utilities
   * ------------------------------------------------------------------ */
  /* Export: shows the JSON in a dialog (Copy / Download / Close). The dialog
     matters where file downloads are blocked (e.g. sandboxed hosting); the user
     can copy the text and save it as a .json file, then load it with Import. */
  function download(filename, text) {
    const old = document.getElementById('femExport');
    if (old) old.remove();
    const box = document.createElement('div');
    box.id = 'femExport';
    box.className = 'fem-modal';
    box.innerHTML = `<div class="fem-dialog" role="dialog" aria-modal="true" aria-label="Export model">
      <h3>Export model — ${esc(filename)}</h3>
      <p class="note">Download the file, or copy the text into a file named <code>${esc(filename)}</code>. Use <b>Import</b> to load it later.</p>
      <textarea readonly spellcheck="false"></textarea>
      <div class="row"><button class="btn primary" data-x="dl">Download file</button><button class="btn" data-x="copy">Copy to clipboard</button><span class="note" data-x="msg"></span><span style="flex:1"></span><button class="btn" data-x="close">Close</button></div></div>`;
    box.querySelector('textarea').value = text;
    document.body.appendChild(box);
    const msg = box.querySelector('[data-x="msg"]');
    box.addEventListener('click', (ev) => {
      const x = ev.target.closest('[data-x]');
      if (ev.target === box || (x && x.dataset.x === 'close')) return box.remove();
      if (!x) return;
      if (x.dataset.x === 'dl') {
        try {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
          msg.textContent = 'If nothing was saved, downloads are blocked here — use Copy instead.';
        } catch (e) {
          msg.textContent = 'Download is blocked here — use Copy instead.';
        }
      } else if (x.dataset.x === 'copy') {
        const ta = box.querySelector('textarea');
        const done = () => (msg.textContent = 'Copied.');
        const fallback = () => {
          ta.select();
          try { document.execCommand('copy'); done(); } catch (e) { msg.textContent = 'Select the text and copy it manually.'; }
        };
        try { navigator.clipboard.writeText(text).then(done, fallback); } catch (e) { fallback(); }
      }
    });
    document.addEventListener('keydown', function onKey(ev) {
      if (ev.key === 'Escape') { box.remove(); document.removeEventListener('keydown', onKey); }
    });
    box.querySelector('[data-x="dl"]').focus();
  }
  const num = (v, d) => {
    if (v === '' || v === null || v === undefined) return d === undefined ? NaN : d;
    const x = typeof v === 'number' ? v : parseFloat(String(v).replace(/−/g, '-'));
    return x;
  };

  /** Rectangular structured mesh of triangles (used by the mesh generators). */
  function rectMesh(x0, y0, Lx, Ly, nx, ny, pattern) {
    const nodes = [];
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) nodes.push({ x: x0 + (Lx * i) / nx, y: y0 + (Ly * j) / ny });
    const id = (i, j) => j * (nx + 1) + i + 1; // 1-based
    const elements = [];
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const a = id(i, j), b = id(i + 1, j), c = id(i + 1, j + 1), d = id(i, j + 1);
        let alt = pattern === 'alternate' ? (i + j) % 2 === 1 : pattern === 'left';
        if (!alt) {
          elements.push([a, b, c]);
          elements.push([a, c, d]);
        } else {
          elements.push([a, b, d]);
          elements.push([b, c, d]);
        }
      }
    return { nodes, elements };
  }

  return {
    zeros, vzeros, clone, matmul, matvec, transpose, scale, addInto, sub, subv, maxAbs,
    gaussSolve, fmt, fmtText, texNum, texPar, autoFactor, esc, T, TD, typeset,
    renderMatrix, table, colorAt, rgb, legendGradient, download, num, rectMesh,
  };
});
