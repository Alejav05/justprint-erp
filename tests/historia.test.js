import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar, entrar as entrarSinCache } from './ayuda.js';
import { episodiosDeError, lineaDeEquipo, nivelesDeToner, paginasDeEquipo, parquePorMes, tendencia } from '../src/lib/historia.js';
import { ultimosPeriodos } from '../src/routes/cliente_panel.js';
import { hoy } from '../src/lib/fechas.js';

let ctx; let cliente; let equipo; let insumo; let contrato; const ses = new Map();
const entrar = async (e) => { if (!ses.has(e)) ses.set(e, await entrarSinCache(ctx.app, e)); return ses.get(e); };
const stock = async () => (await ctx.db('movimientos_insumo').where({ insumo_id: insumo })).reduce((t, m) => t + (m.tipo === 'salida' ? -m.cantidad : m.cantidad), 0);
const periodos = ultimosPeriodos(hoy(), 12); const mes = (atras) => periodos[11 - atras];

before(async () => {
  ctx = await montar(); const { db } = ctx;
  cliente = (await db('clientes').where({ razon_social: 'Cliente Prueba SRL' }).first()).id;
  [contrato] = await db('contratos').insert({ cliente_id: cliente, nombre: 'Historia', estado: 'vigente', moneda: 'USD', fecha_inicio: '2024-01-01' });
  [insumo] = await db('insumos').insert({ codigo: 'TN-H1', descripcion: 'Tóner de historia', costo_referencia: 50, moneda: 'USD' });
  await db('movimientos_insumo').insert({ insumo_id: insumo, tipo: 'entrada', cantidad: 10, motivo: 'compra' });
  const [modelo] = await db('modelos_equipo').insert({ marca: 'Brother', modelo: 'HL-H1', tipo: 'monocromo' });
  [equipo] = await db('equipos').insert({ modelo_id: modelo, numero_serie: 'HIST-1', codigo_qr: 'JP-HIST1', estado: 'instalado' });
  await db('asignaciones_equipo').insert({ equipo_id: equipo, contrato_id: contrato, desde: `${mes(7)}-01`, contador_inicial_negro: 0, contador_inicial_color: 0 });
  // 1.000 por mes durante tres meses y después 2.000.
  let n = 0;
  for (let a = 6; a >= 1; a -= 1) { n += a > 3 ? 1000 : 2000; await db('lecturas_contador').insert({ equipo_id: equipo, fecha: `${mes(a)}-28`, periodo: mes(a), contador_negro: n, contador_color: 0, origen: 'automatica' }); }
  const [agente] = await db('agentes_contadores').insert({ cliente_id: cliente, nombre: 'Central', token_hash: 'h', token_pista: 'x', activo: true });
  const ajena = (serie, fecha, total) => db('lecturas_agente').insert({ agente_id: agente, numero_serie: serie, marca: 'HP', modelo: 'M404', contador_negro: total, contador_total: total, fecha, periodo: fecha.slice(0, 7), estado: 'no_registrado' });
  await ajena('OTRA-1', `${mes(5)}-01`, 0); await ajena('OTRA-1', `${mes(1)}-28`, 4000);
  await ajena('SEFUE', `${mes(6)}-01`, 10); await ajena('SEFUE', `${mes(5)}-01`, 500);
  await db('estado_equipos').insert({ agente_id: agente, equipo_id: equipo, fecha: `${mes(1)}-10`, errores: JSON.stringify(['atasco']), insumos: JSON.stringify([{ nombre: 'Black', tipo: 'toner', color: 'negro', nivel: 40 }]) });
});
after(async () => { await ctx.cerrar(); });

test('páginas por mes de un equipo que pasó por dos clientes: cada mes se cuenta una sola vez', () => {
  const l = (fecha, n) => ({ fecha, per: fecha.slice(0, 7), contador_negro: n, contador_color: 0 });
  const asigs = [{ desde: '2026-01-01', hasta: '2026-03-10', contador_inicial_negro: 0, contador_inicial_color: 0 }, { desde: '2026-03-10', hasta: null, contador_inicial_negro: 250, contador_inicial_color: 0 }];
  const r = paginasDeEquipo(asigs, [l('2026-01-31', 100), l('2026-02-28', 200), l('2026-03-10', 250), l('2026-03-31', 400)], ['2026-01', '2026-02', '2026-03']);
  assert.deepEqual(r.map((x) => x.negro), [100, 100, 200]);
});

test('errores seguidos son un solo episodio y el toner sale por color', () => {
  const e = (fecha, errores, nivel) => ({ fecha, errores, insumos: [{ nombre: 'Black', tipo: 'toner', color: 'negro', nivel }, { nombre: 'Drum', tipo: 'tambor', nivel: 90 }] });
  const dias = [e('2026-05-01', ['atasco'], 50), e('2026-05-02', ['atasco'], 48), e('2026-05-20', ['atasco'], 20)];
  assert.deepEqual(episodiosDeError(dias).map((x) => [x.desde, x.dias]), [['2026-05-01', 2], ['2026-05-20', 1]]);
  assert.deepEqual(nivelesDeToner(dias).map((s) => [s.color, s.puntos.length]), [['negro', 3]]);
});

test('la línea del equipo junta el movimiento con la instalación aunque la hora caiga al día siguiente', () => {
  const l = lineaDeEquipo({ equipo: {}, asignaciones: [{ desde: '2026-02-01', hasta: '2026-06-01', razon_social: 'ACME', cliente_id: 3, contador_inicial_negro: 10, contador_final_negro: 90 }],
    movimientos: [{ fecha: '2026-02-02 01:00:00', motivo: 'Instalación en cliente', origen: 'Depósito', usuario: 'Ana' }, { fecha: '2026-06-01 15:00:00', motivo: 'Cambio de local', destino: 'Depósito' }, { fecha: '2026-07-01', motivo: 'Baja: roto' }] });
  assert.deepEqual(l.map((x) => x.titulo), ['Baja: roto', 'Retirado de ACME', 'Instalado en ACME']);
  assert.equal(l[1].detalle, 'a Depósito · Cambio de local · contador 90'); assert.equal(l[2].usuario, 'Ana');
});

test('parque por mes y tendencia', () => {
  const p = parquePorMes(['2026-01', '2026-02', '2026-03'], [{ equipo_id: 1, desde: '2026-01-05', hasta: '2026-02-10' }, { equipo_id: 2, desde: '2026-02-10', hasta: null }], [{ visto_primero: '2026-01-02', visto_ultimo: '2026-01-20' }], '2026-03-31');
  assert.deepEqual(p.map((x) => [x.nuestras, x.otras]), [[1, 1], [1, 0], [1, 0]]);
  const s = (n) => ({ negro: n, color: 0, equipos: n ? 1 : 0 });
  assert.deepEqual(tendencia([100, 100, 100, 150, 150, 150, 5].map(s)), { por_mes: 150, cambio: 50 });
  assert.deepEqual(tendencia([0, 0, 0, 150, 0, 0, 5].map(s)), { por_mes: null, cambio: null }, 'con una sola toma no se compara');
});

test('evolución: lista y detalle del cliente, con las impresoras de otros', async () => {
  const dir = await entrar('direccion@demo.local');
  const x = (await dir.llamar('GET', '/api/evolucion')).json().clientes.find((c) => c.id === cliente);
  assert.ok(x); assert.equal(x.serie.length, 12); assert.equal(x.otras, 1, 'la que dejó de verse no cuenta'); assert.ok(x.otras_por_mes > 0); assert.ok(x.parte > 0 && x.parte < 100);
  const d = (await dir.llamar('GET', `/api/clientes/${cliente}/evolucion`)).json();
  const e = d.nuestros.find((n) => n.id === equipo); assert.equal(e.instalado, true); assert.equal(e.paginas.find((p) => p.periodo === mes(2)).paginas, 2000);
  assert.deepEqual(d.de_otros.map((o) => [o.numero_serie, o.presente]).sort(), [['OTRA-1', true], ['SEFUE', false]]);
  assert.ok(d.linea.some((l) => l.titulo === 'Dejó de verse HP M404')); assert.ok(d.linea.some((l) => l.titulo.startsWith('Instalamos')));
  assert.equal((await dir.llamar('GET', '/api/clientes/99999/evolucion')).statusCode, 404);
});

test('evolución: pide el permiso y respeta la cartera', async () => {
  const roles = await ctx.db('usuarios').whereNull('deleted_at').select('email'); let sinPermiso = 0; let limitados = 0;
  for (const { email } of roles) {
    let s; try { s = await entrar(email); } catch { continue; }
    const me = (await s.llamar('GET', '/api/me')).json(); if (!me.permisos) continue;
    const r = await s.llamar('GET', '/api/evolucion');
    if (!me.permisos.includes('contadores.ver')) { assert.equal(r.statusCode, 403, email); sinPermiso += 1; continue; }
    assert.equal(r.statusCode, 200, email);
    const ve = (await s.llamar('GET', `/api/clientes/${cliente}`)).statusCode === 200;
    assert.equal(r.json().clientes.some((c) => c.id === cliente), ve, email); if (!ve) limitados += 1;
    assert.equal((await s.llamar('GET', `/api/clientes/${cliente}/evolucion`)).statusCode, ve ? 200 : 404, email);
  }
  assert.ok(sinPermiso + limitados > 0);
});

test('ficha del equipo: páginas, toner y una sola línea', async () => {
  const e = (await (await entrar('direccion@demo.local')).llamar('GET', `/api/equipos/${equipo}`)).json();
  assert.equal(e.paginas.length, 12); assert.equal(e.toner[0].puntos[0].nivel, 40);
  assert.ok(e.linea.some((l) => l.tipo === 'error' && l.titulo === 'Papel atascado')); assert.ok(e.linea.some((l) => l.titulo.startsWith('Instalado en')));
});

test('anular un remito devuelve el stock, saca el costo y deja el motivo', async () => {
  const head = await entrar('head.tecnico@demo.local'); const antes = await stock();
  const { id } = (await head.llamar('POST', '/api/remitos/entrega', { cliente_id: cliente, items: [{ insumo_id: insumo, cantidad: 3 }] })).json();
  assert.equal(await stock(), antes - 3); assert.equal(await ctx.db('costos').where({ remito_id: id }).whereNull('deleted_at').first() != null, true);
  assert.equal((await head.llamar('GET', `/api/remitos/${id}`)).json().puede_anular, true);
  assert.equal((await head.llamar('POST', `/api/remitos/${id}/anular`, { motivo: '' })).statusCode, 400);
  assert.equal((await (await entrar('julia@demo.local')).llamar('POST', `/api/remitos/${id}/anular`, { motivo: 'no puedo' })).statusCode, 403);
  const r = await head.llamar('POST', `/api/remitos/${id}/anular`, { motivo: 'Cliente equivocado' }); assert.equal(r.statusCode, 200, r.body);
  assert.equal(await stock(), antes); assert.equal(await ctx.db('costos').where({ remito_id: id }).whereNull('deleted_at').first(), undefined);
  const d = (await head.llamar('GET', `/api/remitos/${id}`)).json();
  assert.equal(d.estado, 'anulado'); assert.equal(d.anulacion.motivo, 'Cliente equivocado'); assert.ok(d.anulacion.usuario); assert.equal(d.puede_firmar, false); assert.equal(d.puede_anular, false);
  assert.equal((await head.llamar('POST', `/api/remitos/${id}/anular`, { motivo: 'otra vez' })).json().error, 'remito_anulado'); assert.equal(await stock(), antes, 'no se devuelve dos veces');
  assert.equal((await head.llamar('POST', `/api/remitos/${id}/enviar`, { canal: 'mail', destino: 'a@b.com', manual: true })).json().error, 'remito_anulado');
  const token = (await ctx.db('remitos').where({ id }).first()).token;
  assert.match((await ctx.app.inject({ method: 'GET', url: `/r/${token}` })).body, /fue anulado/);
  assert.equal((await head.llamar('GET', `/api/remitos/${id}/pdf`)).statusCode, 200);
});

test('no se anula lo firmado, ni una conformidad de servicio, ni un costo que ya pasó al equipo', async () => {
  const head = await entrar('head.tecnico@demo.local'); const nuevo = async () => (await head.llamar('POST', '/api/remitos/entrega', { cliente_id: cliente, items: [{ insumo_id: insumo, cantidad: 1 }] })).json().id;
  const firmado = await nuevo(); await ctx.db('remitos').where({ id: firmado }).update({ estado: 'firmado' });
  const servicio = await nuevo(); await ctx.db('remitos').where({ id: servicio }).update({ tipo: 'servicio' });
  const accesorio = await nuevo(); await ctx.db('costos').where({ remito_id: accesorio }).update({ deleted_at: '2026-01-01' });
  const antes = await stock();
  for (const [id, e] of [[firmado, 'ya_firmado'], [servicio, 'es_servicio'], [accesorio, 'costo_en_equipo']]) assert.equal((await head.llamar('POST', `/api/remitos/${id}/anular`, { motivo: 'error de carga' })).json().error, e);
  assert.equal(await stock(), antes); assert.equal((await ctx.db('remitos').where({ id: accesorio }).first()).estado, 'emitido');
});
