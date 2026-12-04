import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularCotizacion, resultadoCon, serieRecupero, repartir, calcularGrupo } from '../public/cotizador.js';

const base = { tipo: 'color', equipo: 900, meses: 24, kC: 45, kR: 2500, cC: 55, cR: 1500, mC: 55, mR: 1500, yC: 55, yR: 1500, uiC: 120, uiR: 25000, vM: 1000, vC: 200, margen: 35, service: 10 };
const cerca = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);

test('color: costo por página, abono y excedentes con margen sobre el precio', () => {
  const r = calcularCotizacion(base);
  cerca(r.pagMono, 45 / 2500 + 120 / 25000);
  cerca(r.pagColor, 45 / 2500 + 3 * 55 / 1500 + 120 / 25000);
  cerca(r.amortizacion, 37.5);
  cerca(r.costo, 37.5 + 1000 * r.pagMono + 200 * r.pagColor + 10);
  cerca(r.abono * 0.65, r.costo);
  cerca(r.excMono * 0.65, r.pagMono); cerca(r.excColor * 0.65, r.pagColor);
  const res = resultadoCon(r, r.abono, 900);
  cerca(res.margen, 0.35); assert.equal(res.recupero, 11);
});

test('monocromo: ignora tóneres color y páginas color', () => {
  const r = calcularCotizacion({ ...base, tipo: 'mono', cR: 0 });
  assert.equal(r.valido, true); assert.equal(r.pagColor, 0); assert.equal(r.excColor, 0);
  cerca(r.costo, 37.5 + 1000 * r.pagMono + 10);
});

test('abono a mano: margen real y equipo que no se paga', () => {
  const r = calcularCotizacion(base);
  assert.ok(resultadoCon(r, 120, 900).margen < 0.35);
  assert.equal(resultadoCon(r, 50, 900).recupero, null);
  assert.equal(calcularCotizacion({ ...base, meses: 0 }).valido, false);
});

test('serie de recupero: arranca con el equipo en contra y cruza cero en el mes de break even', () => {
  const r = calcularCotizacion(base); const s = serieRecupero(r, r.abono, 900, 24);
  assert.equal(s.length, 24); const mes = s.findIndex((v) => v >= 0) + 1;
  assert.equal(mes, resultadoCon(r, r.abono, 900).recupero);
});

test('grupo: reparte la bolsa en partes iguales y respeta las páginas fijadas a mano', () => {
  const a = { id: 1, cant: 2 }; const b = { id: 2, cant: 1, pM: 1000 };
  const r = repartir([a, b], 3000, 'pM');
  assert.deepEqual(r.porItem, [1000, 1000]); assert.equal(r.excede, false);
  assert.equal(repartir([a, { ...b, pM: 5000 }], 3000, 'pM').excede, true);
});

test('grupo color: el abono suma cada unidad con sus páginas y el excedente pondera por páginas', () => {
  const eq = { modelo: 'X', equipo: 900, kC: 45, kR: 2500, cC: 55, cR: 1500, mC: 55, mR: 1500, yC: 55, yR: 1500, uiC: 120, uiR: 25000 };
  const g = calcularGrupo([{ ...eq, cant: 2 }], 'color', { meses: 24, margen: 35, service: 10, vM: 2000, vC: 400 });
  const uno = calcularCotizacion({ ...eq, tipo: 'color', meses: 24, margen: 35, service: 10, vM: 1000, vC: 200 });
  cerca(g.abono, 2 * uno.abono); cerca(g.excMono, uno.excMono); cerca(g.excColor, uno.excColor);
  assert.equal(g.unidades, 2); assert.equal(g.equipo, 1800); assert.equal(g.valido, true);
  const mono = calcularGrupo([{ modelo: 'A', cant: 1, equipo: 300, kC: 60, kR: 6000, uiC: 100, uiR: 50000 }, { modelo: 'B', cant: 1, equipo: 300, kC: 60, kR: 3000, uiC: 100, uiR: 50000, pM: 3000 }], 'mono', { meses: 24, margen: 0, service: 0, vM: 4000 });
  cerca(mono.excMono, (1000 * (0.01 + 0.002) + 3000 * (0.02 + 0.002)) / 4000);
});
