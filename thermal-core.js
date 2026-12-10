/* thermal-core.js — steady-state heat conduction with 1D two-node elements and
 * 2D three-node (linear triangular) elements. Every intermediate quantity is kept
 * so the user interface can show the hand calculation step by step.
 * Runs in the browser (window.THERMAL) and in Node (require) for verification. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./lib/fem-common.js'));
  else root.THERMAL = factory(root.FEM);
})(typeof self !== 'undefined' ? self : this, function (FEM) {
  'use strict';
  const { zeros, vzeros, matmul, transpose, scale, sub, subv, gaussSolve } = FEM;
  const isNum = (v) => typeof v === 'number' && isFinite(v);
  const val = (v) => (isNum(v) ? v : 0);
  const ABS_ZERO = { '°F': -459.67, '°C': -273.15, K: 0 };

  function solve(model) {
    const R = { errors: [], warnings: [], model, dim: model.dim === '2D' ? '2D' : '1D' };
    const err = (m) => R.errors.push(m);
    const warn = (m) => R.warnings.push(m);
    const nodes = model.nodes || [];
    const nn = nodes.length;
    R.nn = nn;
    R.ndof = nn;
    const units = model.units || { L: 'm', E: 'W', T: '°C' };
    const tmin = ABS_ZERO[units.T];
    const checkT = (v, what) => {
      if (!isNum(v)) { err(`${what} must be a number.`); return; }
      if (tmin !== undefined && v < tmin) err(`${what} = ${v} ${units.T} is below absolute zero.`);
    };
    if (R.dim === '1D') build1D(); else build2D();
    if (R.errors.length) return R;
    finish();
    return R;

    /* ------------------------------------------------------------ 1D */
    function build1D() {
      if (nn < 2) err('At least two nodes are required.');
      if (!(model.elements || []).length) err('At least one element is required.');
      nodes.forEach((n, i) => {
        if (!isNum(n.x)) err(`Node ${i + 1}: x must be a number.`);
        if (n.fixT) checkT(n.T, `Node ${i + 1}: prescribed temperature`);
        if (n.Q && !isNum(n.Q)) err(`Node ${i + 1}: point heat source must be a number.`);
        if (n.hEnd && (!isNum(n.hEnd) || n.hEnd < 0)) err(`Node ${i + 1}: end convection coefficient h must be ≥ 0.`);
        if (n.hEnd) checkT(n.TinfEnd, `Node ${i + 1}: ambient temperature T∞`);
        if (n.qEnd && !isNum(n.qEnd)) err(`Node ${i + 1}: end heat flux must be a number.`);
      });
      const used = new Array(nn).fill(0);
      const elements = [];
      (model.elements || []).forEach((e, k) => {
        const tag = `Element ${k + 1}`;
        const ids = (e.n || []).map(Number);
        if (ids.length !== 2 || ids.some((v) => !Number.isInteger(v) || v < 1 || v > nn) || ids[0] === ids[1]) {
          err(`${tag}: nodes i, j must be two different node numbers from 1 to ${nn}.`);
          return;
        }
        ids.forEach((v) => used[v - 1]++);
        const [I, J] = ids.map((v) => v - 1);
        if (!isNum(nodes[I].x) || !isNum(nodes[J].x)) return;
        const xi = nodes[I].x, xj = nodes[J].x;
        const L = Math.abs(xj - xi);
        if (!(L > 0)) { err(`${tag}: nodes ${ids[0]} and ${ids[1]} have the same x, so the element length is zero.`); return; }
        if (!isNum(e.k) || e.k <= 0) err(`${tag}: thermal conductivity k must be positive.`);
        if (!isNum(e.A) || e.A <= 0) err(`${tag}: cross-sectional area A must be positive.`);
        const h = val(e.h), P = val(e.P), Q = val(e.Q), q = val(e.q), Tinf = val(e.Tinf);
        if (h < 0) err(`${tag}: convection coefficient h must be ≥ 0.`);
        if ((h > 0 || q !== 0) && !(P > 0)) err(`${tag}: perimeter P must be positive when lateral convection or lateral heat flux is applied.`);
        if (h > 0) checkT(e.Tinf, `${tag}: ambient temperature T∞`);
        if (R.errors.length) return;
        const kc = scale([[1, -1], [-1, 1]], (e.k * e.A) / L);
        const kh = scale([[2, 1], [1, 2]], (h * P * L) / 6);
        const fQ = [(Q * e.A * L) / 2, (Q * e.A * L) / 2];
        const fq = [(q * P * L) / 2, (q * P * L) / 2];
        const fh = [(h * Tinf * P * L) / 2, (h * Tinf * P * L) / 2];
        elements.push({
          index: k, ids, I, J, dofs: [I, J], xi, xj, L, k: e.k, A: e.A, P, h, Tinf, Q, q,
          kc, kh, kend: zeros(2, 2), fQ, fq, fh, fend: [0, 0], ends: [],
        });
      });
      nodes.forEach((n, i) => {
        if (!used[i] && !n.fixT) err(`Node ${i + 1} is not connected to any element, so its temperature is undetermined. Connect it, delete it, or prescribe its temperature.`);
      });
      if (R.errors.length) { R.elements = elements; return; }
      // end conditions (convection / flux at a node) are added to the element that owns that end
      nodes.forEach((n, i) => {
        const hE = val(n.hEnd), qE = val(n.qEnd);
        if (!hE && !qE) return;
        const owners = elements.filter((e) => e.dofs.includes(i));
        if (!owners.length) return;
        if (owners.length > 1) warn(`Node ${i + 1} is shared by ${owners.length} elements (not a free end). Its end convection / flux is applied through element ${owners[0].index + 1} using that element's area.`);
        if (n.fixT) warn(`Node ${i + 1} has a prescribed temperature, so its end convection / flux only changes the heat-rate reaction at that node, not the temperatures.`);
        const e = owners[0];
        const loc = e.dofs.indexOf(i);
        const hA = hE * e.A, hAT = hE * val(n.TinfEnd) * e.A, qA = qE * e.A;
        e.kend[loc][loc] += hA;
        e.fend[loc] += hAT + qA;
        e.ends.push({ node: i, loc, h: hE, Tinf: val(n.TinfEnd), q: qE, hA, hAT, qA });
      });
      elements.forEach((e) => {
        e.kmat = [0, 1].map((a) => [0, 1].map((b) => e.kc[a][b] + e.kh[a][b] + e.kend[a][b]));
        e.f = [0, 1].map((a) => e.fQ[a] + e.fq[a] + e.fh[a] + e.fend[a]);
        e.nd = 2;
      });
      R.elements = elements;
    }

    /* ------------------------------------------------------------ 2D */
    function build2D() {
      if (nn < 3) err('At least three nodes are required.');
      if (!(model.elements || []).length) err('At least one triangular element is required.');
      nodes.forEach((n, i) => {
        if (!isNum(n.x) || !isNum(n.y)) err(`Node ${i + 1}: x and y must be numbers.`);
        if (n.fixT) checkT(n.T, `Node ${i + 1}: prescribed temperature`);
        if (n.Q && !isNum(n.Q)) err(`Node ${i + 1}: point heat source must be a number.`);
      });
      const used = new Array(nn).fill(0);
      const elements = [];
      (model.elements || []).forEach((e, k) => {
        const tag = `Element ${k + 1}`;
        const ids = (e.n || []).map(Number);
        if (ids.length !== 3 || ids.some((v) => !Number.isInteger(v) || v < 1 || v > nn)) { err(`${tag}: nodes i, j, m must be integers from 1 to ${nn}.`); return; }
        if (new Set(ids).size < 3) { err(`${tag}: the three node numbers must be different.`); return; }
        ids.forEach((v) => used[v - 1]++);
        const [I, J, M] = ids.map((v) => v - 1);
        const P = [I, J, M].map((q) => nodes[q]);
        if (P.some((p) => !isNum(p.x) || !isNum(p.y))) return;
        const [xi, xj, xm] = P.map((p) => p.x), [yi, yj, ym] = P.map((p) => p.y);
        const alpha = [xj * ym - yj * xm, xm * yi - ym * xi, xi * yj - yi * xj];
        const beta = [yj - ym, ym - yi, yi - yj];
        const gamma = [xm - xj, xi - xm, xj - xi];
        const twoA = xi * (yj - ym) + xj * (ym - yi) + xm * (yi - yj);
        const Lmax = Math.max(Math.hypot(xj - xi, yj - yi), Math.hypot(xm - xj, ym - yj), Math.hypot(xi - xm, yi - ym));
        if (!(Lmax > 0) || !(Math.abs(twoA) > 1e-9 * Lmax * Lmax)) { err(`${tag} (nodes ${ids.join(', ')}) is degenerate: zero area (collinear or coincident nodes).`); return; }
        if (twoA < 0) warn(`${tag}: nodes ${ids.join(' → ')} are numbered clockwise (2A < 0). The tool still works ([B] uses the signed 2A, the volume uses |A|), but counter-clockwise numbering is the usual convention.`);
        const kxx = e.kxx, kyy = isNum(e.kyy) ? e.kyy : e.kxx, t = e.t, Q = val(e.Q);
        if (!isNum(kxx) || kxx <= 0 || !isNum(kyy) || kyy <= 0) err(`${tag}: conductivities kxx and kyy must be positive.`);
        if (!isNum(t) || t <= 0) err(`${tag}: thickness t must be positive.`);
        if (e.Q && !isNum(e.Q)) err(`${tag}: heat generation must be a number.`);
        if (R.errors.length) return;
        const A = Math.abs(twoA) / 2;
        const Braw = [beta, gamma];
        const B = scale(Braw, 1 / twoA);
        const D = [[kxx, 0], [0, kyy]];
        const Bt = transpose(B);
        const BtD = matmul(Bt, D);
        const kc = scale(matmul(BtD, B), t * A);
        const fQ = [1, 1, 1].map(() => (Q * A * t) / 3);
        elements.push({
          index: k, ids, I, J, M, dofs: [I, J, M], xs: [xi, xj, xm], ys: [yi, yj, ym], alpha, beta, gamma, twoA, A, t, kxx, kyy, Q,
          Braw, B, Bt, D, BtD, kc, kh: zeros(3, 3), fQ, fq: [0, 0, 0], fh: [0, 0, 0], edges: [],
        });
      });
      nodes.forEach((n, i) => {
        if (!used[i] && !n.fixT) err(`Node ${i + 1} is not connected to any element, so its temperature is undetermined. Connect it, delete it, or prescribe its temperature.`);
      });
      const edges = [];
      (model.edges || []).forEach((g, q) => {
        const tag = `Edge condition ${q + 1}`;
        const a = Number(g.a), b = Number(g.b);
        if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < 1 || a > nn || b > nn || a === b) { err(`${tag}: nodes a, b must be two different node numbers from 1 to ${nn}.`); return; }
        const owners = elements.filter((e) => e.ids.includes(a) && e.ids.includes(b));
        if (!owners.length) { err(`${tag}: nodes ${a}–${b} are not an edge of any element.`); return; }
        if (owners.length > 1) warn(`${tag}: edge ${a}–${b} is an interior edge (shared by elements ${owners.map((e) => e.index + 1).join(', ')}). Boundary conditions normally act on the outer boundary; it is applied through element ${owners[0].index + 1}.`);
        const type = g.type === 'flux' ? 'flux' : 'conv';
        if (type === 'conv') {
          if (!isNum(g.h) || g.h < 0) { err(`${tag}: h must be ≥ 0.`); return; }
          checkT(g.Tinf, `${tag}: ambient temperature T∞`);
        } else if (!isNum(g.q)) { err(`${tag}: heat flux q must be a number.`); return; }
        const e = owners[0];
        const pa = nodes[a - 1], pb = nodes[b - 1];
        const L = Math.hypot(pb.x - pa.x, pb.y - pa.y);
        const la = e.ids.indexOf(a), lb = e.ids.indexOf(b);
        const rec = { index: q, a, b, elem: e.index, type, L, t: e.t, la, lb };
        if (type === 'conv') {
          const c = (g.h * e.t * L) / 6;
          rec.h = g.h; rec.Tinf = g.Tinf; rec.kfac = c;
          rec.kloc = [[2 * c, c], [c, 2 * c]];
          rec.f = [(g.h * g.Tinf * e.t * L) / 2, (g.h * g.Tinf * e.t * L) / 2];
          e.kh[la][la] += 2 * c; e.kh[lb][lb] += 2 * c; e.kh[la][lb] += c; e.kh[lb][la] += c;
          e.fh[la] += rec.f[0]; e.fh[lb] += rec.f[1];
        } else {
          rec.q = g.q;
          rec.f = [(g.q * e.t * L) / 2, (g.q * e.t * L) / 2];
          e.fq[la] += rec.f[0]; e.fq[lb] += rec.f[1];
        }
        e.edges.push(q);
        edges.push(rec);
      });
      R.edges = edges;
      elements.forEach((e) => {
        e.kmat = e.kc.map((r, a) => r.map((v, b) => v + e.kh[a][b]));
        e.f = [0, 1, 2].map((a) => e.fQ[a] + e.fq[a] + e.fh[a]);
        e.nd = 3;
      });
      R.elements = elements;
    }

    /* ------------------------------------------------------------ common */
    function finish() {
      const els = R.elements;
      const K = zeros(nn, nn);
      const Kc = zeros(nn, nn);
      els.forEach((e) => {
        for (let a = 0; a < e.nd; a++)
          for (let b = 0; b < e.nd; b++) {
            K[e.dofs[a]][e.dofs[b]] += e.kmat[a][b];
            Kc[e.dofs[a]][e.dofs[b]] += e.kc[a][b];
          }
      });
      const Fpt = vzeros(nn), FQ = vzeros(nn), Fq = vzeros(nn), Fh = vzeros(nn);
      nodes.forEach((n, i) => (Fpt[i] = val(n.Q)));
      els.forEach((e) => e.dofs.forEach((d, a) => {
        FQ[d] += e.fQ[a];
        Fq[d] += e.fq[a] + (R.dim === '1D' ? e.ends.filter((x) => x.loc === a).reduce((s, x) => s + x.qA, 0) : 0);
        Fh[d] += e.fh[a] + (R.dim === '1D' ? e.ends.filter((x) => x.loc === a).reduce((s, x) => s + x.hAT, 0) : 0);
      }));
      const F = Fpt.map((v, i) => v + FQ[i] + Fq[i] + Fh[i]);
      Object.assign(R, { K, Kc, F, Fpt, FQ, Fq, Fh, stage: 'formulated' });

      const presc = [], free = [], Tp = [];
      nodes.forEach((n, i) => {
        if (n.fixT) { presc.push(i); Tp.push(n.T); if (val(n.Q)) warn(`Node ${i + 1} has a prescribed temperature and a point heat source; the source only changes the heat-rate reaction at that node.`); }
        else free.push(i);
      });
      R.presc = presc; R.free = free; R.Tp = Tp;
      const Kff = sub(K, free, free), Kfp = sub(K, free, presc);
      const Kfp_Tp = Kfp.map((r) => r.reduce((s, v, j) => s + v * Tp[j], 0));
      const rhs = subv(F, free).map((v, i) => v - Kfp_Tp[i]);
      Object.assign(R, { Kff, Kfp, Ff: subv(F, free), Kfp_Tp, rhs });
      // textbook (Logan) alternative: keep full size, zero rows/cols of known T, 1 on diagonal
      const Kmod = K.map((r) => r.slice()), Fmod = F.slice();
      const pset = new Set(presc);
      for (let i = 0; i < nn; i++) if (!pset.has(i)) presc.forEach((p, k) => (Fmod[i] -= K[i][p] * Tp[k]));
      presc.forEach((p, k) => {
        for (let j = 0; j < nn; j++) { Kmod[p][j] = 0; Kmod[j][p] = 0; }
        Kmod[p][p] = 1;
        Fmod[p] = Tp[k];
      });
      R.Kmod = Kmod; R.Fmod = Fmod;

      let Tf = [];
      if (free.length) {
        const sol = gaussSolve(Kff, rhs, { recordLimit: 10 });
        R.gauss = sol;
        if (!sol.ok) {
          const hasConv = els.some((e) => (e.kh && FEM.maxAbs(e.kh) > 0) || (e.kend && FEM.maxAbs(e.kend) > 0));
          err(`The reduced conductivity matrix is singular (zero pivot at node ${free[sol.singularAt] + 1}), so the temperatures cannot be determined uniquely. ` +
            (!presc.length && !hasConv ? 'There is no prescribed temperature and no convection: conduction alone only fixes temperature differences, never the temperature level. Prescribe at least one temperature or add a convection boundary.' : 'Part of the model is probably isolated from every prescribed-temperature or convection boundary.'));
          R.stage = 'formulated';
          return;
        }
        Tf = sol.x;
      }
      const T = vzeros(nn);
      free.forEach((d, k) => (T[d] = Tf[k]));
      presc.forEach((d, k) => (T[d] = Tp[k]));
      R.T = T;
      R.stage = 'solved';

      // heat-rate reactions at prescribed-temperature nodes (heat that must enter the body there)
      R.reactions = presc.map((p) => {
        let KT = 0;
        const terms = [];
        for (let j = 0; j < nn; j++) if (K[p][j] !== 0) { KT += K[p][j] * T[j]; terms.push({ j, K: K[p][j], T: T[j] }); }
        return { node: p, KT, F: F[p], R: KT - F[p], terms };
      });

      // gradients and fluxes
      els.forEach((e) => {
        e.Te = e.dofs.map((d) => T[d]);
        if (R.dim === '1D') {
          e.grad = (e.Te[1] - e.Te[0]) / (e.xj - e.xi);
          e.flux = -e.k * e.grad;
          e.rate = e.flux * e.A;
          e.Bvec = [-1 / (e.xj - e.xi), 1 / (e.xj - e.xi)];
          e.convLoss = e.h * e.P * e.L * ((e.Te[0] + e.Te[1]) / 2 - e.Tinf) + e.ends.reduce((s, x) => s + x.h * e.A * (T[x.node] - x.Tinf), 0);
        } else {
          e.grad = e.B.map((r) => r.reduce((s, v, j) => s + v * e.Te[j], 0));
          e.flux = [-e.kxx * e.grad[0], -e.kyy * e.grad[1]];
          e.fluxMag = Math.hypot(e.flux[0], e.flux[1]);
          e.fluxDir = (Math.atan2(e.flux[1], e.flux[0]) * 180) / Math.PI;
          e.centroid = [(e.xs[0] + e.xs[1] + e.xs[2]) / 3, (e.ys[0] + e.ys[1] + e.ys[2]) / 3];
          e.Tc = (e.Te[0] + e.Te[1] + e.Te[2]) / 3;
        }
      });
      // energy balance
      const genIn = FQ.reduce((a, b) => a + b, 0);
      const fluxIn = Fq.reduce((a, b) => a + b, 0);
      const pointIn = Fpt.reduce((a, b) => a + b, 0);
      const reactIn = R.reactions.reduce((a, r) => a + r.R, 0);
      let convOut = 0;
      const convParts = [];
      if (R.dim === '1D') {
        els.forEach((e) => {
          if (e.h) { const v = e.h * e.P * e.L * ((e.Te[0] + e.Te[1]) / 2 - e.Tinf); convOut += v; convParts.push({ where: `lateral surface of element ${e.index + 1}`, v }); }
          e.ends.forEach((x) => { if (x.h) { const v = x.h * e.A * (T[x.node] - x.Tinf); convOut += v; convParts.push({ where: `end at node ${x.node + 1}`, v }); } });
        });
      } else {
        R.edges.filter((g) => g.type === 'conv').forEach((g) => {
          const v = g.h * g.t * g.L * ((T[g.a - 1] + T[g.b - 1]) / 2 - g.Tinf);
          convOut += v;
          convParts.push({ where: `edge ${g.a}–${g.b}`, v });
        });
      }
      R.balance = { genIn, fluxIn, pointIn, reactIn, convOut, convParts };
    }
  }

  function assembleUpTo(R, upTo) {
    const K = zeros(R.nn, R.nn);
    for (let q = 0; q <= upTo && q < R.elements.length; q++) {
      const e = R.elements[q];
      for (let a = 0; a < e.nd; a++) for (let b = 0; b < e.nd; b++) K[e.dofs[a]][e.dofs[b]] += e.kmat[a][b];
    }
    return K;
  }

  return { solve, assembleUpTo, ABS_ZERO };
});
