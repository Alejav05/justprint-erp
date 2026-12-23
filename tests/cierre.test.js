import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar, entrar as entrarSinCache } from './ayuda.js';
import { armarCierre, ajustesDelCierre } from '../src/lib/cierre.js';
import { hoy } from '../src/lib/fechas.js';

let ctx; let K; const ses = new Map(); const P = '2026-10';
const entrar = async (e) => { if (!ses.has(e)) ses.set(e, await entrarSinCache(ctx.app, e)); return ses.get(e); };
const cierre = async (s) => (await s.llamar('GET', `/api/facturacion/cierre?periodo=${P}`)).json();
const estadoDe = async (id) => (await ctx.db('facturas').where({ id }).first()).estado;

before(async () => {
  ctx = await montar(); const { db } = ctx;
  await db('contratos').update({ estado: 'rescindido' }); // solo cuentan los de esta prueba
  await db('cotizaciones_usd').insert({ fecha: hoy(), valor: 1000, fuente: 'BNA' });
  const [entidad] = await db('entidades_facturantes').insert({ razon_social: 'Emisora SA', cuit: '30-71646173-0' });
  const [modelo] = await db('modelos_equipo').insert({ marca: 'Brother', modelo: 'CI-1', tipo: 'monocromo' });
  const alta = async (nombre, { lectura, moneda = 'USD', ipc = null, facturable = true, monto = 100 }) => {
    const [c] = await db('clientes').insert({ razon_social: nombre, estado: 'activo' });
    const [ct] = await db('contratos').insert({ cliente_id: c, nombre: 'Abono', estado: 'vigente', moneda, fecha_inicio: '2026-01-01', entidad_facturante_id: entidad, plazo_pago_dias: 10, ajuste_ipc_meses: ipc ? 3 : null, ajuste_ipc_base: ipc });
    await db('contrato_condiciones').insert({ contrato_id: ct, vigente_desde: '2026-01-01', monto_mensual: monto, franquicia_negro: 1000, franquicia_color: 0, excedente_negro: 0.1, excedente_color: 0, facturable });
    const [e] = await db('equipos').insert({ modelo_id: modelo, numero_serie: `CI-${nombre}`, estado: 'instalado' });
    await db('asignaciones_equipo').insert({ equipo_id: e, contrato_id: ct, desde: '2026-01-01', contador_inicial_negro: 0, contador_inicial_color: 0 });
    if (lectura) await db('lecturas_contador').insert({ equipo_id: e, fecha: '2026-10-30', periodo: P, contador_negro: lectura, contador_color: 0, origen: 'tecnico' });
    return { c, ct };
  };
  K = { listo: await alta('Alfa', { lectura: 1500 }), sinLectura: await alta('Beta', {}), ajuste: await alta('Gama', { lectura: 100, moneda: 'ARS', ipc: '2026-07', monto: 100000 }), interno: await alta('Delta', { lectura: 100, facturable: false }) };
});
after(async () => { await ctx.cerrar(); });

test('un paso no se da por terminado si el anterior todavía tiene algo', () => {
  const vacio = armarCierre({ periodo: P, filas: [], hoy: '2026-11-05' });
  assert.equal(vacio.siguiente, null); assert.ok(Object.values(vacio.pasos).every((p) => p.estado === 'nada'));
  const f = { contrato_id: 1, cliente_id: 1, cliente: 'A', contrato: 'x', estado: 'completo', faltan: [], contadores: { total: 2, cargados: 2 }, neto: 10, abono: 10, neto_usd: 10, factura_id: null };
  const r = armarCierre({ periodo: P, filas: [f], hoy: '2026-11-05' });
  assert.deepEqual(Object.values(r.pasos).map((p) => p.estado), ['listo', 'nada', 'pendiente', 'espera', 'espera', 'espera']); assert.equal(r.siguiente, 'borradores');
});

test('solo traban los ajustes que rigen desde el período o antes', () => {
  const a = (estado, desde) => ({ estado, desde });
  assert.equal(ajustesDelCierre([a('listo', '2026-10'), a('revisar', '2026-09'), a('listo', '2026-11'), a('ya_ajustado', '2026-10'), a('periodo_facturado', '2026-08')], P).length, 2);
});

test('el cierre dice qué falta en cada paso y avanza a medida que se resuelve', async () => {
  const s = await entrar('julia@demo.local'); let r = await cierre(s);
  assert.equal(r.siguiente, 'contadores');
  assert.deepEqual(r.pasos.contadores.items.map((x) => [x.cliente, x.faltan]), [['Beta', ['CI-Beta']]]); assert.deepEqual([r.pasos.contadores.hechos, r.pasos.contadores.total], [3, 4]);
  assert.deepEqual(r.pasos.ajustes.items.map((x) => [x.cliente, x.estado, x.desde]), [['Gama', 'faltan_ipc', '2026-10']]);
  assert.equal(r.pasos.borradores.items.length, 4); assert.equal(r.pasos.borradores.items.find((x) => x.cliente === 'Gama').ajuste_pendiente, true);
  const alfa = r.pasos.borradores.items.find((x) => x.cliente === 'Alfa'); assert.deepEqual([alfa.neto, alfa.excedente], [150, 50]);
  assert.equal(r.pasos.emitir.estado, 'espera'); assert.equal(r.resumen.por_facturar_usd, 250, 'Alfa 150 + Gama 100; lo interno no suma');

  await s.llamar('POST', '/api/facturacion/generar', { periodo: P, contrato_ids: Object.values(K).map((x) => x.ct), sin_contadores: true });
  r = await cierre(s);
  assert.equal(r.pasos.contadores.estado, 'listo', 'facturado con solo el abono, ya no traba'); assert.equal(r.pasos.borradores.estado, 'listo'); assert.equal(r.pasos.ajustes.items.length, 0, 'facturado el mes, ese ajuste ya no se puede aplicar');
  assert.equal(r.pasos.emitir.items.length, 4); assert.equal(r.siguiente, 'emitir');

  for (const f of r.pasos.emitir.items) await s.llamar('POST', `/api/facturas/${f.id}/emitir`, { fecha_emision: '2026-11-02' });
  r = await cierre(s);
  assert.equal(r.pasos.enviar.total, 3, 'lo interno no se envía'); assert.equal(r.pasos.enviar.items[0].tiene_pdf, false);
  assert.equal(r.pasos.cobrar.items.length, 4); assert.equal(r.pasos.cobrar.items[0].vence, '2026-11-12'); assert.equal(r.resumen.sin_comprobante.facturas, 1);
  K.factura = r.pasos.cobrar.items.find((x) => x.cliente === 'Alfa').id;
  await s.llamar('POST', `/api/facturas/${K.factura}/envio-manual`, { fecha: '2026-11-03' });
  assert.equal((await cierre(s)).pasos.enviar.hechos, 1);
});

test('un cobro se corrige: cambia el importe, la factura se reacomoda y queda en la auditoría', async () => {
  const s = await entrar('julia@demo.local'); const total = 181.5; // 150 + IVA
  const { id } = (await s.llamar('POST', '/api/cobros', { cliente_id: K.listo.c, importe: total, moneda: 'USD', aplicaciones: [{ factura_id: K.factura, importe: total }] })).json();
  assert.equal(await estadoDe(K.factura), 'cobrada');
  assert.equal((await s.llamar('PATCH', `/api/cobros/${id}`, { importe: 81.5, medio: 'cheque', referencia: 'Ch 12' })).statusCode, 200);
  assert.equal(await estadoDe(K.factura), 'cobrada_parcial');
  const det = (await s.llamar('GET', `/api/facturas/${K.factura}`)).json(); assert.equal(det.saldo, 100);
  assert.deepEqual(det.cobros, [{ id, fecha_cobro: hoy(), medio: 'cheque', referencia: 'Ch 12', importe: 81.5, repartido: false }]);
  const pasa = await s.llamar('PATCH', `/api/cobros/${id}`, { importe: 200 }); assert.equal(pasa.json().error, 'supera_saldo'); assert.equal(pasa.json().saldo, total);
  assert.equal((await s.llamar('PATCH', `/api/cobros/${id}`, { fecha_cobro: '2099-01-01' })).statusCode, 400); assert.equal((await s.llamar('PATCH', `/api/cobros/${id}`, {})).statusCode, 400);
  await s.llamar('PATCH', `/api/cobros/${id}`, { referencia: null }); assert.equal((await ctx.db('cobros').where({ id }).first()).referencia, null);
  const log = await ctx.db('audit_log').where({ tabla: 'cobros', accion: 'editar', registro_id: String(id) }).orderBy('id').first();
  assert.equal(JSON.parse(log.antes).importe, total); assert.equal(JSON.parse(log.despues).importe, 81.5);

  assert.equal((await s.llamar('DELETE', `/api/cobros/${id}`)).statusCode, 200);
  assert.equal(await estadoDe(K.factura), 'emitida'); assert.equal((await s.llamar('GET', `/api/facturas/${K.factura}`)).json().cobros.length, 0);
  assert.equal((await s.llamar('DELETE', `/api/cobros/${id}`)).statusCode, 404); assert.ok(await ctx.db('audit_log').where({ tabla: 'cobros', accion: 'eliminar', registro_id: String(id) }).first());
});

test('un cobro con saldo sin aplicar deja cambiar la fecha pero no el importe; borrarlo libera la factura', async () => {
  const s = await entrar('julia@demo.local');
  const { id } = (await s.llamar('POST', '/api/cobros', { cliente_id: K.listo.c, importe: 200, moneda: 'USD', aplicaciones: [{ factura_id: K.factura, importe: 181.5 }] })).json();
  assert.equal((await s.llamar('PATCH', `/api/cobros/${id}`, { importe: 190 })).json().error, 'cobro_repartido');
  assert.equal((await s.llamar('PATCH', `/api/cobros/${id}`, { fecha_cobro: '2026-11-20', importe: 200 })).statusCode, 200, 'mandar el mismo importe no molesta');
  assert.equal((await s.llamar('GET', `/api/facturas/${K.factura}`)).json().cobros[0].repartido, true);
  await s.llamar('DELETE', `/api/cobros/${id}`); assert.equal(await estadoDe(K.factura), 'emitida');
});

test('sin permiso no se ve el cierre ni se tocan los cobros', async () => {
  const m = await entrar('matias@demo.local');
  assert.equal((await m.llamar('GET', `/api/facturacion/cierre?periodo=${P}`)).statusCode, 403);
  assert.equal((await m.llamar('PATCH', '/api/cobros/1', { medio: 'cheque' })).statusCode, 403); assert.equal((await m.llamar('DELETE', '/api/cobros/1')).statusCode, 403);
});
