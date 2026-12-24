import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar, entrar } from './ayuda.js';
import { cobranza, impresion, porVencer, resultado, servicio, sumarMeses, ventas } from '../src/lib/direccion.js';
import { hoy } from '../src/lib/fechas.js';
import { mosaico } from '../public/direccion.js';
import { crearGraficos } from '../public/graficos.js';

const nombre = (id) => `C${id}`; const periodos = ['2026-10', '2026-11'];

test('resultado: ingresos por mes del servicio, aunque se emita después, menos costos; la flota resta en el total y no se le carga a nadie', () => {
  const r = resultado({ periodos, nombre, tipo: (t) => t,
    facturas: [{ cliente_id: 1, estado: 'cobrada', periodo: '2026-10', fecha_emision: '2026-11-03', neto_usd: 100 }, { cliente_id: 2, estado: 'emitida', periodo: '2026-10', fecha_emision: null, neto_usd: 50 }, { cliente_id: 1, estado: 'borrador', periodo: '2026-11', neto_usd: 999 }, { cliente_id: 1, estado: 'cobrada', periodo: '2026-01', fecha_emision: '2026-02-01', neto_usd: 7 }],
    costos: [{ fecha: '2026-11-01', tipo: 'insumo', importe_usd: 30, cliente_id: 1 }, { fecha: '2026-10-01', tipo: 'mano', importe_usd: 80, cliente_id: 2 }, { fecha: '2026-11-01', tipo: 'insumo', importe_usd: 10, cliente_id: null }] });
  assert.deepEqual(r.serie, [{ periodo: '2026-10', ingresos: 150, costos: 80 }, { periodo: '2026-11', ingresos: 0, costos: 40 }]);
  assert.deepEqual([r.usd, r.margen, r.generales], [30, 20, 10]); assert.deepEqual(r.clientes.map((c) => [c.cliente, c.usd]), [['C1', 70], ['C2', -30]]); assert.deepEqual(r.tipos, [{ tipo: 'mano', usd: 80 }, { tipo: 'insumo', usd: 40 }]);
  assert.equal(resultado({ periodos, nombre, tipo: (t) => t, facturas: [], costos: [] }).margen, null);
});

test('cobranza: cada deuda en su color, el cliente con el peor, y lo cobrado en el mes en que entró', () => {
  const f = (cliente_id, vencimiento, usd) => ({ cliente_id, vencimiento, usd });
  const r = cobranza({ periodos, hoy: '2026-12-01', nombre, saldoUsd: (x) => x.usd, facturas: [f(1, '2026-12-20', 10), f(1, '2026-09-01', 20), f(2, '2026-11-25', 5)], aplicaciones: [{ fecha_cobro: '2026-11-08', importe: 121, total: 242, neto_usd: 200 }, { fecha_cobro: '2026-01-01', importe: 1, total: 1, neto_usd: 1 }] });
  assert.deepEqual(Object.values(r.tramos).map((t) => [t.n, t.usd]), [[1, 10], [1, 5], [1, 20]]); assert.deepEqual(r.clientes.map((c) => [c.cliente, c.usd, c.color, c.facturas]), [['C1', 30, 'rojo', 2], ['C2', 5, 'amarillo', 1]]);
  assert.deepEqual(r.cobrado, [{ periodo: '2026-10', cobrado: 0 }, { periodo: '2026-11', cobrado: 100 }]);
});

test('servicio: el cumplimiento cuenta solo tickets medibles y sin datos queda vacío', () => {
  const r = servicio({ periodos, mes: (x) => x.slice(0, 7), vencido: (t) => t.v, tickets: [{ abierto_en: '2026-10-30', resuelto_en: '2026-11-02', sla_medible: 1, sla_cumplido: 1 }, { abierto_en: '2026-11-01', resuelto_en: '2026-11-02', sla_medible: 1, sla_cumplido: 0 }, { abierto_en: '2026-11-01', resuelto_en: '2026-11-02', sla_medible: 0, sla_cumplido: null }],
    abiertos: [{ cliente_id: 1, cliente: 'A SA', nombre_comercial: 'A', asignado_a: null, v: true }, { cliente_id: 1, cliente: 'A SA', nombre_comercial: 'A', asignado_a: 4, tecnico: 'Lu', v: false }] });
  assert.deepEqual(r.serie, [{ periodo: '2026-10', abiertos: 1, resueltos: 0, pct_sla: null }, { periodo: '2026-11', abiertos: 2, resueltos: 3, pct_sla: 50 }]);
  assert.deepEqual([r.vencidos, r.sin_asignar], [1, 1]); assert.deepEqual(r.clientes, [{ cliente_id: 1, cliente: 'A', n: 2, vencidos: 1 }]); assert.deepEqual(r.tecnicos.map((t) => t.tecnico), ['Sin asignar', 'Lu']);
});

test('impresión: la parte de JustPrint se mide solo donde se conocen los dos lados', () => {
  const c = (id, paginas_por_mes, otras_por_mes, cambio) => ({ id, nombre: nombre(id), paginas_por_mes, otras_por_mes, otras: 1, cambio });
  const r = impresion({ serie: [], parque: [], clientes: [c(1, 300, 100, -20), c(2, 5000, null, 40), c(3, null, 50, 5)] });
  assert.deepEqual([r.parte, r.medidos], [75, 1]); assert.deepEqual(r.crecer.map((x) => x.cliente_id), [1, 3]); assert.deepEqual(r.cambian.map((x) => x.cambio), [-20, 40]);
  assert.equal(impresion({ serie: [], parque: [], clientes: [] }).parte, null);
});

test('ventas y vencimientos: lo cerrado no cuenta y lo más próximo va primero', () => {
  const l = (id, etapa, usd, f) => ({ id, empresa: `E${id}`, etapa, valor_estimado_usd: usd, proxima_accion_fecha: f });
  const v = ventas({ etapas: [['nuevo', 'Nuevo'], ['ganado', 'Ganado']], hoy: '2026-12-10', leads: [l(1, 'nuevo', 100, '2026-12-20'), l(2, 'nuevo', null, '2026-12-01'), l(3, 'ganado', 900, '2026-12-01')] });
  assert.deepEqual(v.etapas, [{ etapa: 'Nuevo', n: 2, usd: 100 }]); assert.deepEqual(v.proximos.map((x) => [x.id, x.vencida]), [[2, true], [1, false]]);
  assert.deepEqual(porVencer([{ id: 1, fecha_inicio: '2025-01-15', duracion_meses: 24 }, { id: 2, fecha_inicio: '2025-01-01', duracion_meses: 12 }, { id: 3, fecha_inicio: '2025-01-01', duracion_meses: null }, { id: 4, fecha_inicio: '2026-06-01', duracion_meses: 24 }], '2027-03-01').map((c) => [c.id, c.vence]), [[2, '2026-01-01'], [1, '2027-01-15']]);
});

test('mosaico: cada cliente ocupa según su abono, sin salirse ni pisarse', () => {
  const v = [645, 610, 600, 340, 180, 20]; const total = v.reduce((a, b) => a + b); const m = mosaico(v.map((valor) => ({ valor })), 100, 38);
  assert.equal(m.length, v.length); assert.deepEqual(mosaico([], 100, 38), []);
  m.forEach((c, i) => { assert.ok(Math.abs(c.w * c.h - (v[i] / total) * 3800) < 0.01); assert.ok(c.x >= -0.01 && c.y >= -0.01 && c.x + c.w <= 100.01 && c.y + c.h <= 38.01);
    for (const o of m.slice(i + 1)) assert.ok(c.x + c.w <= o.x + 0.01 || o.x + o.w <= c.x + 0.01 || c.y + c.h <= o.y + 0.01 || o.y + o.h <= c.y + 0.01); });
});

test('miniatura: un mes en pérdida baja desde el cero, en rojo, y no parece un mes sin datos', () => {
  const nodo = (tag, props, ...hijos) => ({ tag, ...props, hijos: hijos.flat() });
  const { chispa } = crearGraficos({ h: nodo, columna: (c) => c, mesCorto: (p) => p, fecha: (f) => f });
  const dibujar = (valores) => chispa(valores.map((paginas, i) => ({ periodo: `2026-0${i + 1}`, paginas }))).hijos.map((c) => c.barras);
  const [gana, pierde, nada] = dibujar([100, -50, 0]);
  assert.equal(pierde.fill, 'var(--r)'); assert.equal(gana.y + gana.height, pierde.y); assert.ok(Math.abs(gana.height - 2 * pierde.height) < 1e-9);
  assert.ok(gana.y >= 0 && pierde.y + pierde.height <= 32); assert.equal(nada.fill, 'var(--borde)');
  const [a, b] = dibujar([100, 50]); assert.deepEqual([a.y, a.height, b.y, b.height], [2, 30, 17, 15], 'sin pérdidas, todo apoya abajo');
});

let ctx; before(async () => { ctx = await montar(); }); after(async () => { await ctx.cerrar(); });
test('el tablero trae todos los bloques, y los que piden otro permiso faltan si no se tiene', async () => {
  const s = await entrar(ctx.app, 'direccion@demo.local'); const r = await s.llamar('GET', '/api/tableros/direccion'); assert.equal(r.statusCode, 200, r.body); const t = r.json();
  for (const k of ['cierre', 'resultado', 'cobranza', 'servicio', 'impresion', 'ventas', 'abonos', 'por_vencer']) assert.ok(t[k], k);
  assert.equal(t.impresion.serie.length, 12); assert.equal(t.servicio.serie.length, 12); assert.equal(t.tickets.lista[0]?.descripcion, undefined, 'de los tickets sale lo justo');
  const evo = (await s.llamar('GET', '/api/evolucion')).json(); assert.deepEqual(Object.keys(evo).sort(), ['clientes', 'periodos']);
  // Un rol propio con el tablero y nada más.
  const permiso = await ctx.db('permisos').where({ clave: 'tableros.direccion' }).first(); const u = await ctx.db('usuarios').where({ email: 'julia@demo.local' }).first();
  await ctx.db('rol_permiso').where({ rol_id: u.rol_id }).del(); await ctx.db('rol_permiso').insert({ rol_id: u.rol_id, permiso_id: permiso.id });
  const j = (await (await entrar(ctx.app, 'julia@demo.local')).llamar('GET', '/api/tableros/direccion')).json();
  assert.deepEqual([j.cierre, j.resultado, j.impresion, j.ventas], [null, null, null, null]); assert.ok(j.cobranza);
});

test('clientes por abono: uno inactivo con contrato vigente no se muestra ni suma, y vuelve si se reactiva', async () => {
  const s = await entrar(ctx.app, 'direccion@demo.local'); const ver = async (q = '') => (await s.llamar('GET', `/api/tableros/direccion${q}`)).json();
  const antes = await ver(); const [id] = await ctx.db('clientes').insert({ razon_social: 'Prueba Baja SA', estado: 'activo' });
  for (const [monto_mensual, facturable] of [[100, true], [40, false]]) {
    const [contrato_id] = await ctx.db('contratos').insert({ cliente_id: id, nombre: `General ${monto_mensual}`, estado: 'vigente', moneda: 'USD', fecha_inicio: '2025-01-01' });
    await ctx.db('contrato_condiciones').insert({ contrato_id, vigente_desde: '2025-01-01', monto_mensual, facturable });
  }
  const resumen = (t) => [t.abono_mensual, t.abono_no_facturable, t.contratos_vigentes, t.clientes.activo, t.abonos.length]; const [m, n, c, a, l] = resumen(antes);
  assert.deepEqual(resumen(await ver()), [m + 100, n + 40, c + 2, a + 1, l + 1]);
  await ctx.db('clientes').where({ id }).update({ estado: 'inactivo' });
  const baja = await ver(); assert.deepEqual(resumen(baja), resumen(antes)); assert.ok(!baja.abonos.some((x) => x.cliente_id === id));
  const todas = await ver('?alcance=todos'); assert.ok(!todas.abonos.some((x) => x.cliente_id === id)); assert.ok(Math.abs(todas.abonos.reduce((t, x) => t + x.usd, 0) - todas.abono_mensual) < 0.05);
});

test('negocio del cliente: la factura cuenta en su mes de servicio y el ritmo no promedia el mes en curso sin facturar', async () => {
  const p = (n) => sumarMeses(`${hoy().slice(0, 7)}-01`, -n).slice(0, 7); const [id] = await ctx.db('clientes').insert({ razon_social: 'Mes Vencido SA', estado: 'activo' });
  for (const n of [4, 3, 2, 1]) await ctx.db('facturas').insert({ cliente_id: id, periodo: p(n), estado: 'cobrada', fecha_emision: `${p(n - 1)}-01`, neto_usd: 100, total: 100, moneda: 'USD' });
  const s = await entrar(ctx.app, 'direccion@demo.local'); const n = (await s.llamar('GET', `/api/clientes/${id}/negocio`)).json();
  assert.deepEqual(n.serie.map((x) => [x.mes, x.ingresos]), [[p(4), 100], [p(3), 100], [p(2), 100], [p(1), 100], [p(0), 0]]);
  assert.deepEqual([n.ritmo.meses_base, n.ritmo.aporte_mensual], [3, 100]);
});
