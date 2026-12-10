/* Verification of the thermal FEM engine against the provided test cases and analytical checks.
 * Run with:  node tests/verify.js   (from the thermal-learning-tool folder) */
'use strict';
const path = require('path');
const TH = require(path.join(__dirname, '..', 'thermal-core.js'));
const CASES = require(path.join(__dirname, '..', 'thermal-cases.js'));

let fails = 0;
function check(label, got, want, relTol, absTol) {
  const ok = Math.abs(got - want) <= Math.max(absTol || 0, Math.abs(want) * (relTol === undefined ? 0.005 : relTol));
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label.padEnd(50)} got ${got.toPrecision(7).padStart(13)}   expected ${String(+want.toPrecision(7)).padStart(11)}`);
}
function run(id) {
  const R = TH.solve(CASES.byId(id));
  if (R.errors.length) throw new Error(id + ': ' + R.errors.join('\n'));
  return R;
}
function balance(R) {
  const b = R.balance;
  const inn = b.genIn + b.fluxIn + b.pointIn + b.reactIn;
  check('energy balance: heat in − heat convected out', inn - b.convOut, 0, 0, 1e-9 * Math.max(1, Math.abs(inn)));
}

console.log('\n=== Logan Example 13.2 (1D, lateral + end convection) ===');
let R = run('logan132');
const fp = 4 * Math.PI;
check('k(1)[0][0] / 4π = 2', R.elements[0].kmat[0][0] / fp, 2, 1e-12);
check('k(1)[0][1] / 4π = −1/2', R.elements[0].kmat[0][1] / fp, -0.5, 1e-12);
check('k(3)[1][1] / 4π = 3 (end convection)', R.elements[2].kmat[1][1] / fp, 3, 1e-12);
check('K[1][1] / 4π = 4 (Eq. 13.4.47)', R.K[1][1] / fp, 4, 1e-12);
check('t2 (°F)  Eq. 13.4.49', R.T[1], 25.4, 0.003);
check('t3 (°F)', R.T[2], 3.24, 0.005);
check('t4 (°F)', R.T[3], 0.54, 0.01);
check('q(1) = −k dT/dx  Btu/(h·in²)  Eq. 13.4.52', R.elements[0].flux, 174.6, 0.002);
check('heat rate through element 1 (Btu/h) Eq. 13.4.53', R.elements[0].rate, 2194, 0.002);
balance(R);

console.log('\n=== Test-case Eq. 13.4.41 (1D, end convection) ===');
R = run('logan131');
check('AK/L = 0.5236', R.elements[0].kc[0][0], 0.5236, 1e-4);
check('K55 = 0.7418', R.K[4][4], 0.7418, 1e-4);
check('F5 = hAT∞ = 2.182', R.F[4], 2.182, 1e-3);
check('modified F2 = +52.36 (Eq. 13.4.41)', R.Fmod[1], 52.36, 1e-4);
check('t2 (°F)  Eq. 13.4.42', R.T[1], 85.93, 2e-4);
check('t3 (°F)', R.T[2], 71.87, 2e-4);
check('t4 (°F)', R.T[3], 57.81, 2e-4);
check('t5 (°F)', R.T[4], 43.75, 2e-4);
balance(R);

console.log('\n=== Heat-generating rod (1D, generation + flux + convection) ===');
R = run('genrod');
const ref = CASES.byId('genrod').reference.T;
Object.entries(ref).forEach(([n, v]) => check(`T${n} vs exact 315 − 25x − 250x²`, R.T[n - 1], v, 1e-10));
check('heat out at right end = (QL + q)A = 55 W', R.balance.convOut, 55, 1e-10);
balance(R);

console.log('\n=== Furnace wall (2D, two materials, convection both faces) ===');
R = run('furnace');
const hi = 3.333e-3, ho = 5.556e-4, ki = 2.222e-4, ko = 2.778e-5, Li = 0.75, Lo = 5 / 12;
const Rt = 1 / hi + Li / ki + Lo / ko + 1 / ho;
const q = (3000 - 80) / Rt;
const Tin = 3000 - q / hi, Tmid = Tin - (q * Li) / ki, Tout = 80 + q / ho;
console.log(`      analytical: q = ${q.toPrecision(6)} Btu/(s·ft²), T_inner = ${Tin.toFixed(2)}, T_interface = ${Tmid.toFixed(2)}, T_outer = ${Tout.toFixed(2)} °F`);
check('inner surface T (node 1)', R.T[0], Tin, 1e-9);
check('inner surface T (node 6)', R.T[5], Tin, 1e-9);
check('interface T (node 3)', R.T[2], Tmid, 1e-9);
check('outer surface T (node 5)', R.T[4], Tout, 1e-9);
check('flux qx in fire brick element', R.elements[0].flux[0], q, 1e-9);
check('flux qx in insulating element', R.elements[7].flux[0], q, 1e-9);
balance(R);

console.log('\n=== Plate (2D, generation + edge flux + convection + fixed T) ===');
R = run('plate');
const b = R.balance;
check('heat generated = Q·A·t = 20 W', b.genIn, 20, 1e-12);
check('edge flux in = q·L·t = 10 W', b.fluxIn, 10, 1e-12);
console.log(`      heat removed at fixed edge = ${(-b.reactIn).toFixed(4)} W, convected = ${b.convOut.toFixed(4)} W, max T = ${Math.max(...R.T).toFixed(3)} °C`);
balance(R);

console.log('\n=== Invalid-input detection ===');
const m1 = JSON.parse(JSON.stringify(CASES.byId('genrod')));
m1.nodes[4].hEnd = 0; // no convection, no prescribed temperature → only flux BCs
R = TH.solve(m1);
console.log(R.errors.some((e) => /singular/.test(e)) ? 'PASS  pure-flux (non-unique) model detected' : (fails++, 'FAIL  non-unique model not detected'));
const m2 = JSON.parse(JSON.stringify(CASES.byId('logan132')));
m2.elements[1].k = -3;
R = TH.solve(m2);
console.log(R.errors.some((e) => /conductivity/.test(e)) ? 'PASS  negative conductivity detected' : (fails++, 'FAIL  negative k not detected'));
const m3 = JSON.parse(JSON.stringify(CASES.byId('logan132')));
m3.nodes[0].T = -500;
R = TH.solve(m3);
console.log(R.errors.some((e) => /absolute zero/.test(e)) ? 'PASS  temperature below absolute zero detected' : (fails++, 'FAIL  absolute-zero check'));
const m4 = JSON.parse(JSON.stringify(CASES.byId('plate')));
m4.nodes[6] = { ...m4.nodes[6], x: 0.1, y: 0 }; // collapses an element
R = TH.solve(m4);
console.log(R.errors.some((e) => /degenerate/.test(e)) ? 'PASS  degenerate triangle detected' : (fails++, 'FAIL  degenerate triangle'));

console.log(`\n${fails ? fails + ' check(s) FAILED' : 'All checks passed.'}`);
process.exit(fails ? 1 : 0);
