// Las dos vistas de costos: Negocio (el equipo entero cuando entra) y Contable (su cuota de cada mes). La diferencia es siempre el costo residual.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar, entrar } from './ayuda.js';
import { cronograma, movimientosDe, recalcularEquipo, residualDe } from '../src/lib/amortizacion.js';
import { hoy } from '../src/lib/fechas.js';

const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const suma = (l) => r2(l.reduce((t, x) => t + x.importe, 0));
const equipo = (extra = {}) => ({ id: 1, marca: 'Brother', modelo: 'X', numero_serie: 'S1', estado: 'instalado', fecha_adquisicion: '2025-01-01', vida_util_meses: 36, created_at: '2025-01-01', ...extra });
const asig = (cliente_id, desde, hasta = null, extra = {}) => ({ cliente_id, contrato_id: cliente_id, desde, hasta, ...extra });
const mes = (n) => { const [a, m] = hoy().slice(0, 7).split('-').map(Number); const t = a * 12 + (m - 1) - n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };

/** Negocio + costo residual = Contable, para cada titular; y en la empresa, los pases entre clientes suman cero cada mes. */
function cierra(e, asigs, costo, op, rotulo) {
  const p = cronograma(e, asigs, costo, op); const de = (l, id) => suma(l.filter((x) => x.cliente_id === id));
  const contable = [...p.filas, ...(p.perdida ? [{ cliente_id: null, importe: p.perdida.importe, mes: p.perdida.fecha.slice(0, 7) }] : [])];
  // El resultado resta: ingresos - negocio + residual = ingresos - contable.
  for (const id of new Set([...contable, ...p.negocio].map((x) => x.cliente_id))) assert.ok(Math.abs(de(p.negocio, id) - residualDe(p, id) - de(contable, id)) < 0.011, `${rotulo}: titular ${id}`);
  for (const m of new Set([...p.negocio, ...p.compras].map((x) => x.mes))) assert.ok(Math.abs(suma(p.negocio.filter((x) => x.mes === m)) - suma(p.compras.filter((x) => x.mes === m))) < 0.011, `${rotulo}: pases de ${m}`);
  return p;
}

test('el equipo usado entra al cliente siguiente con su costo residual, y las dos vistas cierran', () => {
  const p = cierra(equipo(), [asig(10, '2025-01-01', '2025-12-31'), asig(20, '2026-02-01')], 720, { hasta: '2026-03-15' }, 'pase');
  const de = (id, m) => p.negocio.find((x) => x.cliente_id === id && x.mes === m)?.importe;
  assert.equal(de(10, '2025-01'), 720); assert.equal(de(10, '2025-12'), -480); assert.equal(de(20, '2026-02'), 460); // 720 - 13 cuotas de 20
  assert.equal(residualDe(p, 20), 420); assert.equal(residualDe(p, 10), 0); assert.equal(suma(p.compras), 720);
});

test('un equipo que cambia de cliente en el mismo mes no se cuenta dos veces', () => {
  const p = cierra(equipo(), [asig(10, '2025-01-01', '2025-06-10'), asig(20, '2025-06-11')], 720, { hasta: '2025-06-30' }, 'mismo mes');
  assert.equal(suma(p.negocio.filter((x) => x.mes === '2025-06')), 0);
});

test('un accesorio posterior amortiza desde su mes y no cambia los anteriores', () => {
  const asigs = [asig(10, '2025-01-01')]; const sin = cronograma(equipo(), asigs, 720, { hasta: '2026-12-31' });
  const con = cierra(equipo(), asigs, 720, { hasta: '2026-12-31', accesorios: [{ fecha: '2026-07-10', importe_usd: 180 }] }, 'accesorio');
  assert.deepEqual(con.filas.filter((f) => f.mes < '2026-07'), sin.filas.filter((f) => f.mes < '2026-07'));
  assert.equal(con.filas.find((f) => f.mes === '2026-07').importe, 30); // 20 + 180 en los 18 meses que quedan
  assert.equal(con.negocio.find((x) => x.mes === '2026-07').importe, 180);
  const tarde = cierra(equipo(), asigs, 720, { hasta: '2028-06-30', accesorios: [{ fecha: '2028-05-10', importe_usd: 50 }] }, 'vida cumplida');
  assert.equal(tarde.filas.at(-1).importe, 50); assert.equal(tarde.filas.at(-1).mes, '2028-05'); assert.equal(residualDe(tarde), 0);
});

test('la venta deja ganancia o pérdida contra el costo residual', () => {
  const baja = (venta_usd) => cierra(equipo({ estado: 'baja', fecha_baja: '2026-01-20', venta_usd }), [asig(10, '2025-01-01', '2025-12-31')], 720, { hasta: '2026-03-01' }, `venta ${venta_usd}`);
  assert.equal(baja(500).perdida.importe, -40); assert.equal(baja(300).perdida.importe, 160); assert.equal(baja(null).perdida.importe, 460); // residual 460
  assert.equal(suma(baja(500).compras), 220); assert.equal(residualDe(baja(500)), 0);
});

test('la cuenta cierra en cualquier historia: pases, huecos, accesorios, reemplazos y bajas', () => {
  let s = 7; const azar = (n) => { s = (s * 1103515245 + 12345) % 2147483648; return s % n; }; const dia = (n) => new Date(Date.UTC(2025, 0, 1) + n * 86400000).toISOString().slice(0, 10);
  for (let k = 0; k < 400; k += 1) {
    const asigs = []; let d = azar(40);
    for (let i = 0; i < 1 + azar(5); i += 1) { const largo = 1 + azar(300); asigs.push(asig(10 * (1 + azar(3)), dia(d), dia(d + largo), azar(4) === 0 ? { cuota_continuada_usd: 5 + azar(30), continua_hasta: dia(d + azar(900)).slice(0, 7) } : {})); d += largo + azar(3) * azar(60); }
    if (azar(2)) asigs.at(-1).hasta = null;
    const baja = asigs.at(-1).hasta && azar(2); const e = equipo({ vida_util_meses: 1 + azar(48), fecha_adquisicion: dia(azar(60)), ...(baja ? { estado: 'baja', fecha_baja: dia(d + 5), venta_usd: azar(2) ? azar(900) : null } : {}) });
    const accesorios = Array.from({ length: azar(4) }, () => ({ fecha: dia(azar(1300)), importe_usd: 1 + azar(20000) / 100 }));
    for (const hasta of [dia(azar(400)), dia(600 + azar(900))]) cierra(e, asigs, 1 + azar(200000) / 100, { hasta, accesorios }, `caso ${k}`);
  }
});

test('la compra se nombra como compra y el pase como pase', () => {
  const p = cronograma(equipo(), [asig(10, '2025-01-01', '2025-12-31'), asig(20, '2026-01-01')], 720, { hasta: '2026-03-15' });
  const t = (id) => movimientosDe({ ...p, e: equipo() }, { pases: true }).filter((x) => x.cliente_id === id).map((x) => x.concepto);
  assert.deepEqual(t(10), ['Compra: Brother X · S1', 'Sale con su costo residual: Brother X · S1']); assert.deepEqual(t(20), ['Entra con su costo residual: Brother X · S1']);
});

let ctx; let A; let B; let cA; let cB; let eq; let dir;
before(async () => {
  ctx = await montar(); const db = ctx.db; dir = await entrar(ctx.app, 'direccion@demo.local');
  await db('costos').del(); await db('equipos').update({ costo_adquisicion: null, costo_usd: null });
  const alta = async (n) => { const c = (await db('clientes').insert({ razon_social: n, estado: 'activo' }))[0]; return [c, (await db('contratos').insert({ cliente_id: c, nombre: `C ${n}`, estado: 'vigente', moneda: 'USD', fecha_inicio: `${mes(12)}-01` }))[0]]; };
  [A, cA] = await alta('Vista A'); [B, cB] = await alta('Vista B');
  const mod = (await db('modelos_equipo').insert({ marca: 'HP', modelo: 'V', tipo: 'monocromo' }))[0];
  eq = (await db('equipos').insert({ modelo_id: mod, numero_serie: 'VIS-1', estado: 'instalado', moneda: 'USD', costo_adquisicion: 720, costo_usd: 720, vida_util_meses: 36, fecha_adquisicion: `${mes(5)}-01` }))[0];
  const fin = new Date(Date.parse(`${mes(1)}-01`) - 86400000).toISOString().slice(0, 10);
  await db('asignaciones_equipo').insert([{ equipo_id: eq, contrato_id: cA, desde: `${mes(5)}-01`, hasta: fin, contador_inicial_negro: 0, contador_inicial_color: 0 }, { equipo_id: eq, contrato_id: cB, desde: `${mes(1)}-01`, contador_inicial_negro: 0, contador_inicial_color: 0 }]);
  await db('costos').insert({ fecha: `${mes(3)}-05`, concepto: 'Toner', tipo: 'insumo', importe: 30, moneda: 'USD', importe_usd: 30, cliente_id: A, origen: 'manual' });
  await recalcularEquipo(db, eq);
});
after(async () => { await ctx.cerrar(); });
const pedir = async (q) => (await dir.llamar('GET', `/api/costos?${q}`)).json();

test('Costos: Negocio muestra la compra entera; Contable, las cuotas; el residual es el mismo', async () => {
  const n = await pedir('vista=negocio'); const c = await pedir('vista=contable');
  assert.equal(n.total_usd, 750); assert.equal(c.total_usd, 150); // 720 + 30 contra 6 cuotas de 20 + 30
  assert.equal(n.residual_usd, 600); assert.equal(c.residual_usd, 600); assert.equal(n.residual_equipos, 1);
  assert.deepEqual(n.costos.filter((x) => x.origen === 'negocio').map((x) => [x.periodo, x.importe_usd, x.cliente]), [[mes(5), 720, 'Toda la empresa']], 'el pase entre clientes no es un gasto de la empresa');
  assert.deepEqual(n.por_cliente.map((x) => [x.nombre, x.usd]), [['Vista B', 640], ['Vista A', 110]]);
  const a = await pedir(`vista=negocio&cliente_id=${A}`); assert.equal(a.total_usd, 110); assert.equal(a.residual_usd, 0); assert.ok(a.costos.some((x) => x.importe_usd === -640));
  const b = await pedir(`vista=negocio&cliente_id=${B}`); assert.equal(b.total_usd, 640); assert.equal(b.residual_usd, 600);
  assert.equal((await pedir('vista=negocio&tipo=insumo')).total_usd, 30); assert.equal((await pedir('vista=negocio&q=vis-1')).total_usd, 720); assert.equal((await pedir('vista=negocio&cliente_id=0')).total_usd, 0);
  assert.equal((await pedir('')).vista, 'contable');
  assert.equal((await (await entrar(ctx.app, 'matias@demo.local')).llamar('GET', '/api/costos?vista=negocio')).statusCode, 403);
});

test('la ficha del cliente y Dirección cierran: Negocio + costo residual = Contable', async () => {
  for (const [id, residual] of [[A, 0], [B, 600]]) {
    const n = (await dir.llamar('GET', `/api/clientes/${id}/negocio`)).json(); assert.equal(n.residual, residual);
    assert.equal(r2(n.foto.completa.rentabilidad + n.residual), n.foto.amortizada.rentabilidad); assert.ok(n.serie.every((s) => Math.abs(s.acum_recupero + s.residual - s.acum_resultado) < 0.011));
  }
  const b = (await dir.llamar('GET', `/api/clientes/${B}/negocio`)).json(); assert.equal(b.equipos[0].costo_al_entrar, 640); assert.equal(b.equipos[0].cuota, 20); assert.equal(b.equipos[0].residual, 600); assert.equal(b.recupero.invertido, 640);
  const r = (await dir.llamar('GET', '/api/tableros/direccion')).json().resultado; assert.equal(r2(r.usd - r.negocio.usd), r.residual); assert.equal(r.negocio.costos, 750);
  assert.equal(r.negocio.serie.find((m) => m.periodo === mes(5)).costos, 720);
});

test('vida útil y accesorios se corrigen en cada equipo; quitar un accesorio devuelve su costo', async () => {
  const ver = async () => (await dir.llamar('GET', `/api/equipos/${eq}/costo`)).json();
  const costo = { costo_adquisicion: 720, moneda: 'USD' };
  assert.equal((await dir.llamar('PATCH', `/api/equipos/${eq}/costo`, { ...costo, vida_util_meses: 24 })).statusCode, 200); let c = await ver(); assert.equal(c.vida_util_meses, 24); assert.equal(c.cuota, 30); assert.equal(c.valor_en_libros, 540);
  assert.equal((await dir.llamar('PATCH', `/api/equipos/${eq}/costo`, costo)).statusCode, 200); assert.equal((await ver()).vida_util_meses, 24, 'si no se manda, no cambia');
  assert.equal((await dir.llamar('PATCH', `/api/equipos/${eq}/costo`, { ...costo, vida_util_meses: 0 })).statusCode, 400);
  await dir.llamar('PATCH', `/api/equipos/${eq}/costo`, { ...costo, vida_util_meses: 36 });
  assert.equal((await dir.llamar('POST', `/api/equipos/${eq}/accesorios`, { fecha: '2999-01-01', concepto: 'Bandeja', importe: 10 })).json().error, 'fecha_futura');
  const antes = await ver(); const alta = await dir.llamar('POST', `/api/equipos/${eq}/accesorios`, { fecha: `${mes(0)}-01`, concepto: 'Bandeja', importe: 62 }); assert.equal(alta.statusCode, 201);
  c = await ver(); assert.equal(c.costo_usd, 782); assert.equal(c.cuota, 22); assert.deepEqual(c.meses.slice(0, -1), antes.meses.slice(0, -1), 'los meses anteriores no cambian'); // 62 en los 31 meses que quedan
  assert.equal((await dir.llamar('DELETE', `/api/equipos/${eq}/accesorios/${alta.json().id}`)).json().vuelve_a_costos, false); assert.equal((await ver()).costo_usd, 720);
  const k = (await ctx.db('costos').insert({ fecha: `${mes(0)}-01`, concepto: 'Pedestal', tipo: 'insumo', importe: 31, moneda: 'USD', importe_usd: 31, cliente_id: B, equipo_id: eq, origen: 'manual' }))[0];
  await dir.llamar('POST', `/api/costos/${k}/pasar-a-accesorio`); const [ac] = (await ver()).accesorios; assert.equal(ac.concepto, 'Pedestal');
  assert.equal((await dir.llamar('DELETE', `/api/equipos/${eq}/accesorios/${ac.id}`)).json().vuelve_a_costos, true); assert.equal((await ctx.db('costos').where({ id: k }).first()).deleted_at, null);
  const tec = await entrar(ctx.app, 'matias@demo.local'); assert.equal((await tec.llamar('POST', `/api/equipos/${eq}/accesorios`, { fecha: hoy(), concepto: 'Bandeja', importe: 1 })).statusCode, 403);
  assert.ok(Object.keys((await dir.llamar('GET', `/api/equipos/${eq}`)).json()).every((x) => !/costo|venta|vida_util/.test(x)), 'la ficha no trae nada del costo');
});

test('dar de baja con precio de venta: ganancia, corrección del precio y permiso', async () => {
  const mod = (await ctx.db('modelos_equipo').first()).id;
  const nuevo = async (serie) => { const id = (await ctx.db('equipos').insert({ modelo_id: mod, numero_serie: serie, estado: 'deposito', moneda: 'USD', costo_adquisicion: 360, costo_usd: 360, vida_util_meses: 36, fecha_adquisicion: `${mes(1)}-01` }))[0]; await recalcularEquipo(ctx.db, id); return id; };
  const v = await nuevo('VIS-2'); assert.equal((await dir.llamar('PATCH', `/api/equipos/${v}/venta`, { importe: 10 })).json().error, 'no_esta_de_baja');
  assert.equal((await dir.llamar('POST', `/api/equipos/${v}/mover`, { accion: 'baja', motivo: 'Vendido', venta_importe: 400 })).statusCode, 200);
  const ver = async () => (await dir.llamar('GET', `/api/equipos/${v}/costo`)).json(); let c = await ver(); assert.equal(c.venta.resultado, 60); assert.equal(c.valor_en_libros, 0); // residual 340
  const f = (await dir.llamar('GET', '/api/flota')).json(); assert.equal(f.perdidas, -60);
  assert.equal((await pedir(`vista=negocio&q=VIS-2`)).total_usd, -40); // 360 de compra menos 400 de venta
  await dir.llamar('PATCH', `/api/equipos/${v}/venta`, { importe: 100 }); c = await ver(); assert.equal(c.venta.resultado, -240);
  await dir.llamar('PATCH', `/api/equipos/${v}/venta`, { importe: null }); c = await ver(); assert.equal(c.venta, null); assert.equal(c.perdida_baja, 340);
});
