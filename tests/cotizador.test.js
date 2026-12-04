import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularCotizacion, resultadoCon, serieRecupero } from '../public/cotizador.js';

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
