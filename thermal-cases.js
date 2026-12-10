/* thermal-cases.js — built-in demonstration / verification models (run without extra input). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./lib/fem-common.js'));
  else root.THERMAL_CASES = factory(root.FEM);
})(typeof self !== 'undefined' ? self : this, function (FEM) {
  'use strict';
  const N1 = (x, o) => Object.assign({ x, fixT: false, T: 0, Q: 0, hEnd: 0, TinfEnd: 0, qEnd: 0 }, o || {});
  const N2 = (x, y, o) => Object.assign({ x, y, fixT: false, T: 0, Q: 0 }, o || {});

  /* 1D-a: Logan Example 13.2 — rod with lateral + end convection */
  function logan132() {
    const el = { k: 3, A: 4 * Math.PI, P: 4 * Math.PI, h: 1, Tinf: 0, Q: 0, q: 0 };
    return {
      id: 'logan132', dim: '1D',
      title: '1D — Logan Example 13.2: rod with lateral and end convection',
      description:
        'Rod 9 in long, radius 2 in (A = 4π in², P = 4π in), k = 3 Btu/(h·in·°F). Left end held at 200 °F; convection h = 1 Btu/(h·in²·°F) to T∞ = 0 °F over the perimeter and at the right end. Three 3-in elements.',
      reference: {
        source: 'Logan, Example 13.2 (Eqs. 13.4.44–13.4.53): t₂ = 25.4 °F, t₃ = 3.24 °F, t₄ = 0.54 °F; q⁽¹⁾ = 174.6 Btu/(h·in²); heat rate through element 1 = 2194 Btu/h.',
        T: { 2: 25.4, 3: 3.24, 4: 0.54 },
      },
      units: { L: 'in', E: 'Btu/h', T: '°F' },
      nodes: [N1(0, { fixT: true, T: 200 }), N1(3), N1(6), N1(9, { hEnd: 1, TinfEnd: 0 })],
      elements: [{ n: [1, 2], ...el }, { n: [2, 3], ...el }, { n: [3, 4], ...el }],
    };
  }

  /* 1D-b: reproduces Eq. 13.4.41–13.4.42 of the provided test-case page */
  function logan131() {
    const el = { k: 1 / 6, A: 10 * Math.PI, P: 0, h: 0, Tinf: 0, Q: 0, q: 0 };
    return {
      id: 'logan131', dim: '1D',
      title: '1D — insulated rod with end convection (test-case Eq. 13.4.41)',
      description:
        'Rod 40 in long, four 10-in elements, insulated lateral surface. Left end at 100 °F, right end convects to T∞ = 10 °F. Properties k = 1/6 Btu/(h·in·°F) (= 2 Btu/(h·ft·°F)), A = 10π in², h = 1/144 Btu/(h·in²·°F) (= 1 Btu/(h·ft²·°F)) reproduce the matrix printed in Eq. 13.4.41: AK/L = 0.5236, hA = 0.2182, hAT∞ = 2.182.',
      reference: {
        source: 'Test-case page, Eqs. 13.4.41–13.4.42: t₂ = 85.93 °F, t₃ = 71.87 °F, t₄ = 57.81 °F, t₅ = 43.75 °F.',
        T: { 2: 85.93, 3: 71.87, 4: 57.81, 5: 43.75 },
      },
      units: { L: 'in', E: 'Btu/h', T: '°F' },
      nodes: [N1(0, { fixT: true, T: 100 }), N1(10), N1(20), N1(30), N1(40, { hEnd: 1 / 144, TinfEnd: 10 })],
      elements: [{ n: [1, 2], ...el }, { n: [2, 3], ...el }, { n: [3, 4], ...el }, { n: [4, 5], ...el }],
    };
  }

  /* 1D-c: heat generation + specified flux + convection (analytical check) */
  function genRod() {
    const el = { k: 20, A: 0.01, P: 0.4, h: 0, Tinf: 20, Q: 1e4, q: 0 };
    const x = [0, 0.125, 0.25, 0.375, 0.5];
    return {
      id: 'genrod', dim: '1D',
      title: '1D — heat generation, end heat flux and end convection',
      description:
        'Rod 0.5 m long (A = 0.01 m², lateral surface insulated), k = 20 W/(m·°C), uniform heat generation Q = 10⁴ W/m³. A heat flux of 500 W/m² enters the left end; the right end convects to air (h = 25 W/(m²·°C), T∞ = 20 °C). No temperature is prescribed — convection fixes the temperature level.',
      reference: {
        source: 'Exact solution T(x) = 315 − 25x − 250x² °C (−kT″ = Q, −kT′(0) = 500, −kT′(L) = h(T(L) − 20)). Linear elements with consistent loads reproduce it exactly at the nodes.',
        T: { 1: 315, 2: 307.96875, 3: 293.125, 4: 270.46875, 5: 240 },
      },
      units: { L: 'm', E: 'W', T: '°C' },
      nodes: x.map((v, i) => N1(v, i === 0 ? { qEnd: 500 } : i === 4 ? { hEnd: 25, TinfEnd: 20 } : {})),
      elements: [1, 2, 3, 4].map((i) => ({ n: [i, i + 1], ...el })),
    };
  }

  /* 2D-a: two-layer furnace wall (provided test case 2) */
  function furnace() {
    const Li = 9 / 12, Lo = 5 / 12, H = 0.5;
    const xs = [0, Li / 2, Li, Li + Lo / 2, Li + Lo];
    const nodes = [];
    [0, H].forEach((y) => xs.forEach((x) => nodes.push(N2(+x.toPrecision(12), y))));
    const id = (i, j) => j * xs.length + i + 1;
    const elements = [];
    for (let i = 0; i < xs.length - 1; i++) {
      const fire = xs[i + 1] <= Li + 1e-12;
      const mat = { kxx: fire ? 2.222e-4 : 2.778e-5, kyy: fire ? 2.222e-4 : 2.778e-5, t: 1, Q: 0 };
      elements.push({ n: [id(i, 0), id(i + 1, 0), id(i + 1, 1)], ...mat });
      elements.push({ n: [id(i, 0), id(i + 1, 1), id(i, 1)], ...mat });
    }
    return {
      id: 'furnace', dim: '2D',
      title: '2D — two-layer furnace wall with convection on both faces',
      description:
        'Fire brick (9 in, k = 2.222×10⁻⁴ Btu/(s·ft·°F)) and insulating brick (5 in, k = 2.778×10⁻⁵) modelled as a 2D strip 0.5 ft high and 1 ft thick, in ft–Btu/s–°F units. Inner face: h = 3.333×10⁻³ Btu/(s·ft²·°F) to furnace gas at 3000 °F. Outer face: h = 5.556×10⁻⁴ to room air at 80 °F. Top and bottom edges are insulated (no edge condition = zero flux).',
      reference: {
        source: 'Series thermal resistances per unit area: R = 1/hᵢ + Lᵢ/kᵢ + Lₒ/kₒ + 1/hₒ ⇒ q = (3000 − 80)/R ≈ 0.1426 Btu/(s·ft²); inner surface ≈ 2957.2 °F, interface ≈ 2475.8 °F, outer surface ≈ 336.7 °F.',
        analytic: true,
      },
      units: { L: 'ft', E: 'Btu/s', T: '°F' },
      nodes,
      elements,
      edges: [
        { a: id(0, 0), b: id(0, 1), type: 'conv', h: 3.333e-3, Tinf: 3000, q: 0 },
        { a: id(4, 0), b: id(4, 1), type: 'conv', h: 5.556e-4, Tinf: 80, q: 0 },
      ],
    };
  }

  /* 2D-b: plate with generation, edge flux, convection and a prescribed temperature */
  function plate() {
    const m = FEM.rectMesh(0, 0, 0.2, 0.1, 4, 2, 'alternate');
    const nodes = m.nodes.map((p) => N2(+p.x.toPrecision(12), +p.y.toPrecision(12), Math.abs(p.x) < 1e-12 ? { fixT: true, T: 100 } : {}));
    const elements = m.elements.map((c) => ({ n: c, kxx: 45, kyy: 45, t: 0.01, Q: 1e5 }));
    const edges = [];
    const nx = 4, ny = 2;
    for (let i = 0; i < nx; i++) edges.push({ a: i + 1, b: i + 2, type: 'flux', h: 0, Tinf: 0, q: 5000 }); // bottom y = 0
    for (let j = 0; j < ny; j++) edges.push({ a: j * (nx + 1) + nx + 1, b: (j + 1) * (nx + 1) + nx + 1, type: 'conv', h: 100, Tinf: 25, q: 0 }); // right x = 0.2
    return {
      id: 'plate', dim: '2D',
      title: '2D — steel plate with heat generation, edge heat flux and convection',
      description:
        'Plate 0.2 m × 0.1 m, 10 mm thick, k = 45 W/(m·°C), uniform heat generation Q = 10⁵ W/m³. Left edge held at 100 °C, bottom edge receives a heat flux of 5000 W/m², right edge convects to 25 °C air with h = 100 W/(m²·°C), top edge insulated. 4 × 2 generated mesh (16 elements).',
      reference: {
        source: 'Energy balance check: heat generated (20 W) + heat flux in (10 W) = heat removed at the 100 °C edge + heat convected from the right edge.',
      },
      units: { L: 'm', E: 'W', T: '°C' },
      nodes,
      elements,
      edges,
    };
  }

  const list = [logan132(), logan131(), genRod(), furnace(), plate()];
  return { list, byId: (id) => list.find((c) => c.id === id) };
});
