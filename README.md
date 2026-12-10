# Thermal FEM Tutor: 1D and 2D steady-state heat conduction

An interactive learning tool for steady heat conduction with the finite element method:

- **1D:** 2-node line elements for rods, fins and plane walls, with lateral and end convection.
- **2D:** 3-node linear triangles for plates and cross-sections.

It shows every step of the hand calculation:

- element conductivity matrices (conduction plus convection) and element force vectors from heat generation, heat flux and convection
- assembly
- prescribed temperatures and the reduced system
- Gaussian elimination for the nodal temperatures
- heat-rate reactions and an energy balance
- temperature gradients and heat flux with a stated sign convention
- the 1D temperature profile, and 2D contours with heat-flux arrows

All calculations run locally in the browser using the tool's own FEM code. No
AI or external service is used at runtime.

---

## 1. Running the tool

| Option | How |
|---|---|
| Hosted link | **https://labeebyousuf.github.io/thermal-fem-tutor/** opens in any browser, with no account or install. |
| Single file | Double-click `Thermal-FEM-Tutor.html` (submitted next to this folder). Everything is in that one file, so it can be emailed or uploaded on its own. |
| Local, no install | Double-click `index.html`. It runs in any modern browser. |
| Local web server (optional) | In this folder, run `python3 -m http.server 8000`, then open `http://localhost:8000`. |

- Equations are typeset with KaTeX, which loads from a CDN. Offline, the tool still works and equations show as plain text.
- The current model is saved in the browser and comes back when you reopen the page.

**Automated verification (optional, needs Node.js):**

```bash
node tests/verify.js
```

---

## 2. Files

| File | Purpose |
|---|---|
| `index.html` | Page shell. |
| `app.js` | User interface: input tables, step pages, drawings, profile and contour plots. |
| `thermal-core.js` | FEM engine (`THERMAL.solve(model)`) for 1D and 2D: validation, element matrices, assembly, BCs, solve, reactions, flux, energy balance. Works in a browser or in Node. |
| `thermal-cases.js` | Built-in test cases. |
| `lib/fem-common.js` | Shared matrix utilities, Gaussian elimination with recorded steps, formatting, colour maps. |
| `lib/styles.css` | Styling. |
| `tests/verify.js` | Command-line verification against textbook and analytical results. |
| `tools/build-standalone.js` | Rebuilds the single-file version: `node tools/build-standalone.js ../Thermal-FEM-Tutor.html`. |

---

## 3. User guide

The left sidebar lists 8 solution steps. Every step updates automatically when
the model changes. **New 1D** and **New 2D** start a blank model of that type.
**Import / Export** load and save the model as JSON.

### Step 1: Model definition

**Problem settings:**

- Title.
- Model type: 1D (2-node elements) or 2D (3-node triangles).
- Unit system: US (in or ft, Btu/h or Btu/s, °F) or SI (m or mm, W, °C or K). The derived units for k, h, Q̇ and q are shown below the selector.

**1D model:**

- **Nodes:**
  - x position.
  - *fix T* with a prescribed temperature.
  - Point heat source Q_p.
  - At a free end: end convection h and T∞ (over the cross-section A), and an end heat flux q (positive = heat entering).
- **Elements:**
  - Nodes i, j.
  - Conductivity k, cross-sectional area A, perimeter P.
  - Lateral convection h and T∞ (along the surface P·L).
  - Internal heat generation Q̇ (per volume).
  - Lateral heat flux q (positive = entering).
  - Set h = 0 and q = 0 for an insulated lateral surface, e.g. a plane wall per unit area.
- **Mesh generator:** n equal elements from x₀ to x₀+L, all with the same properties.

**2D model:**

- **Nodes:** x, y, *fix T* and T, and a point source Q_p.
- **Elements:** nodes i, j, m (counter-clockwise recommended), conductivities kxx and kyy (orthotropic allowed), thickness t, and generation Q̇.
- **Edge conditions:** pick boundary edge a–b, then either:
  - **convection** with h and T∞, or
  - **heat flux** q (positive = entering).
- Edges with no condition are insulated (q = 0).
- **Helpers:**
  - Rectangular mesh generator.
  - Prescribed temperature along a line x = c or y = c.
  - Convection or flux on every boundary edge along a line.
  - Heat generation on every element.

**Model view:**

- Prescribed temperatures are blue squares.
- Convection edges are green dashed lines.
- Flux edges have red arrows.
- Elements with heat generation are tinted orange.
- Click an element to select it.
- There is **no limit** on nodes or elements. For big models the full matrix printouts are replaced by summaries, but all results, tables and plots are still produced.

### Steps 2–8

| Step | What you see |
|---|---|
| 2 · Shape functions & [B] | 1D: N₁ = 1 − x̂/L, N₂ = x̂/L, B = [−1/L, 1/L]. 2D: α, β, γ with the coordinate substitutions, 2A, Nᵢ, Nⱼ, Nₘ, and the 2×3 gradient matrix [B]. A table covers all elements. |
| 3 · Element [k] and {f} | For the selected element, each part is shown separately with numbers substituted. Conduction matrix: kA/L[1 −1; −1 1] in 1D, tA[B]ᵀ[D][B] in 2D. Convection matrix: hPL/6[2 1; 1 2] and end hA in 1D, htL/6[2 1; 1 2] per edge in 2D. Force vectors: generation (Q̇AL/2 or Q̇At/3), flux (qPL/2, qA, or qtL/2) and convection (hT∞PL/2, hT∞A, or hT∞tL/2). Then the totals [k] and {f}. |
| 4 · Global assembly | Local→global node map. A slider adds elements one at a time and highlights the changed entries. "Focus" isolates the selected element. Shows the assembled [K] and {F} split by source. |
| 5 · Boundary conditions | Known and unknown temperatures, and the partition [K_ff]{T_f} = {F_f} − [K_fp]{T_p}. Also Logan's equivalent "modified matrix" form (rows of known T replaced by identity rows, known terms moved to the right-hand side), so both textbook methods can be followed. |
| 6 · Nodal temperatures | Gaussian elimination step by step (all pivots, multipliers and intermediate matrices when there are ≤ 10 unknowns), back-substitution, residual check and the temperature table. |
| 7 · Heat flux & energy balance | Per element: gradient, then **q = −k dT/dx** (1D) or **{q} = −[D][B]{T}** (2D), with magnitude, direction and heat rate. Heat-rate reactions at prescribed-T nodes: R = Σ K T − F, positive = heat supplied to the body there. An energy balance: generation + flux in + point sources + reactions = heat convected out. |
| 8 · Temperature & flux plots | 1D: the T(x) profile and a rod coloured by temperature, with element flux and heat-rate tables. 2D: a smooth temperature contour (linear interpolation inside each triangle), isotherms, and heat-flux arrows (which always cross isotherms from hot to cold), plus extremes and a reference comparison. |

**Sign convention** (stated in the tool):

- Heat flux q is positive in the +x (or +y) direction: q = −k ∂T/∂x, so heat flows from hot to cold.
- A specified boundary heat flux is positive when heat **enters** the body.
- Convection removes heat at h(T − T∞) per unit area. A negative value in the energy balance means heat enters from the fluid.

### Error and stability checks

- **Invalid numbers:**
  - Non-numeric input.
  - k ≤ 0 (or kxx, kyy ≤ 0).
  - A ≤ 0, t ≤ 0, or h < 0.
  - P ≤ 0 when lateral convection or flux is used.
  - Temperatures below absolute zero, for the chosen unit system.
- **Geometry:**
  - Zero-length 1D elements.
  - Degenerate (zero-area) triangles.
  - Clockwise triangles (warning only).
  - Invalid or repeated node numbers.
  - Edge conditions on segments that are not element edges, or on interior edges (warning).
- **Topology:** nodes not connected to any element.
- **Non-unique solution:** a model with only fluxes and no prescribed temperature and no convection (pure Neumann) has a singular [K]. The tool finds the zero pivot, names the node, and explains that a temperature or convection condition is needed.
- **Warnings for ineffective input:** a source or end condition placed on a prescribed-temperature node only changes that node's reaction, and the tool says so.

---

## 4. Test cases and verification

| Case | Type | Covers | Verified result |
|---|---|---|---|
| **Logan Example 13.2** (assignment test case 1) | 1D | Conduction, lateral convection, end convection, prescribed T. k = 3 Btu/(h·in·°F), r = 2 in (A = 4π in², P = 4π in), L = 3 × 3 in, h = 1, T∞ = 0, T₁ = 200 °F. | k⁽¹⁾/4π = [2 −½; −½ 2], k⁽³⁾₂₂/4π = 3, K₂₂/4π = 4. **t₂ = 25.41, t₃ = 3.24, t₄ = 0.54 °F**. q⁽¹⁾ = 174.6 Btu/(h·in²), heat rate 2194 Btu/h. All match the book; the energy balance closes. |
| **Eq. 13.4.41 case** (assignment test case 1, part of Ex. 13.1) | 1D | Insulated rod, end convection, prescribed T. | AK/L = 0.5236, K₅₅ = 0.7418, F₅ = 2.182, modified F₂ = 52.36. **t₂…t₅ = 85.94, 71.88, 57.81, 43.75 °F**. Matches Eq. 13.4.42. |
| **Heat-generating rod** | 1D (SI) | **Heat source** Q̇, end **heat flux**, end **convection**. | Matches the exact solution T = 315 − 25x − 250x² at every node (FEM is nodally exact here). Heat out = (Q̇L + q)A = 55 W. Energy balance closes. |
| **Furnace wall** (assignment test case 2) | 2D | Two materials in series, **convection** on both faces. Fire brick 9 in, k = 2.222×10⁻⁴; insulation 5 in, k = 2.778×10⁻⁵ Btu/(s·ft·°F). hᵢ = 3.333×10⁻³ with T_f = 3000 °F; hₒ = 5.556×10⁻⁴ with T_a = 80 °F. | Analytical series-resistance solution: q = 0.14262 Btu/(s·ft²). FEM gives **T_inner = 2957.21, T_interface = 2475.82, T_outer = 336.70 °F**, and the same q in both layers. Exact match (the 2D model reproduces the 1D solution). |
| **Steel plate** | 2D (SI) | **Heat generation**, edge **heat flux**, edge **convection**, prescribed-T edge, alternating-diagonal mesh. | Generation = Q̇At = 20 W, flux in = qLt = 10 W. Removed at the fixed edge = 20.19 W, convected = 9.81 W. The energy balance closes to round-off. Max T = 132.95 °C. |
| **Invalid input** | — | Pure-flux model, negative k, T below absolute zero, degenerate triangle. | Each one is detected and reported. |

Together these cover all three required loadings (heat source, flux and
convection) in both 1D and 2D.

Output of `node tests/verify.js` (excerpt):

```
PASS  t2 (°F)  Eq. 13.4.49                    got 25.40541   expected 25.4
PASS  q(1) = −k dT/dx  Btu/(h·in²)  Eq. 13.4.52  got 174.5946  expected 174.6
PASS  t5 (°F)                                 got 43.75000   expected 43.75
PASS  T3 vs exact 315 − 25x − 250x²           got 293.1250   expected 293.125
PASS  interface T (node 3)                    got 2475.820   expected 2475.82
PASS  pure-flux (non-unique) model detected
All checks passed.
```

---

## 5. Model file format (JSON)

1D:

```json
{
  "dim": "1D", "title": "Rod",
  "units": { "L": "in", "E": "Btu/h", "T": "°F" },
  "nodes": [ { "x": 0, "fixT": true, "T": 200 }, { "x": 2 },
             { "x": 4, "hEnd": 1, "TinfEnd": 0, "qEnd": 0, "Q": 0 } ],
  "elements": [ { "n": [1, 2], "k": 3, "A": 12.566, "P": 12.566, "h": 1, "Tinf": 0, "Q": 0, "q": 0 },
                { "n": [2, 3], "k": 3, "A": 12.566, "P": 12.566, "h": 1, "Tinf": 0, "Q": 0, "q": 0 } ]
}
```

2D:

```json
{
  "dim": "2D", "title": "Plate",
  "units": { "L": "m", "E": "W", "T": "°C" },
  "nodes": [ { "x": 0, "y": 0, "fixT": true, "T": 100 }, { "x": 0.1, "y": 0 }, { "x": 0.1, "y": 0.1 } ],
  "elements": [ { "n": [1, 2, 3], "kxx": 45, "kyy": 45, "t": 0.01, "Q": 0 } ],
  "edges": [ { "a": 2, "b": 3, "type": "conv", "h": 100, "Tinf": 25 },
             { "a": 1, "b": 2, "type": "flux", "q": 5000 } ]
}
```

---

## 6. AI usage disclosure

- **Development:** this tool was built with help from an AI coding assistant (Anthropic's Claude, via Claude Code). The assistant helped write the source code, the test cases, the verification script and this guide, working from the assignment statement and the provided test-case pages (Logan Examples 13.1 and 13.2, and the furnace-wall problem).
- **Verification:** the FEM results were checked independently against the textbook values and analytical solutions (`tests/verify.js`). The interface was tested in a browser.
- **Runtime:** the tool uses **no AI**. Every number comes from the deterministic FEM code in `thermal-core.js` and `lib/fem-common.js`, running locally in the browser.
