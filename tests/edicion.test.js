// Corregir lo ya cargado: tickets, equipos e insumos. Y las pestañas de la ficha del cliente.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar, entrar as entrarSinCache } from './ayuda.js';
import { pestanaDe, pestanasCliente } from '../public/ficha_cliente.js';

let ctx; let ids;
const sesiones = new Map();
const entrar = async (email) => { if (!sesiones.has(email)) sesiones.set(email, await entrarSinCache(ctx.app, email)); return sesiones.get(email); };
before(async () => {
  ctx = await montar(); const { db } = ctx;
  const prueba = (await db('clientes').where({ razon_social: 'Cliente Prueba SRL' }).first()).id;
  const [lejos] = await db('sedes').insert({ cliente_id: prueba, nombre: 'Córdoba', zona: 'resto' });
  const juju = (await db('clientes').where({ razon_social: 'The Juju' }).first()).id;
  const [ajena] = await db('sedes').insert({ cliente_id: juju, nombre: 'Ajena', zona: 'caba' });
  ids = { prueba, juju, lejos, ajena, equipo: (await db('equipos').where({ numero_serie: 'PRUEBA-003' }).first()).id, matias: (await db('usuarios').where({ email: 'matias@demo.local' }).first()).id };
});
after(async () => { await ctx.cerrar(); });
const crear = async (extra = {}) => (await (await entrar('sofia@demo.local')).llamar('POST', '/api/tickets', { cliente_id: ids.prueba, asunto: 'Ticket a corregir', ...extra })).json().id;
const fila = (tabla, id) => ctx.db(tabla).where({ id }).first();

test('corregir un ticket cambia solo lo enviado y queda en el historial y en la auditoría', async () => {
  const s = await entrar('sofia@demo.local'); const id = await crear({ prioridad: 'alta', tipo: 'insumos' });
  const r = await s.llamar('PATCH', `/api/tickets/${id}`, { asunto: 'Falta tóner negro' });
  assert.equal(r.statusCode, 200, r.body);
  const t = (await s.llamar('GET', `/api/tickets/${id}`)).json();
  assert.deepEqual([t.asunto, t.prioridad, t.tipo, t.puede_editar], ['Falta tóner negro', 'alta', 'insumos', true]);
  assert.match(t.eventos.at(-1).comentario, /el asunto/);
  assert.ok(await ctx.db('audit_log').where({ tabla: 'tickets', registro_id: String(id), accion: 'editar' }).first());
  const n = t.eventos.length;
  await s.llamar('PATCH', `/api/tickets/${id}`, { asunto: 'Falta tóner negro' });
  assert.equal((await s.llamar('GET', `/api/tickets/${id}`)).json().eventos.length, n, 'sin cambios no deja rastro');
});

test('cambiar la sede o el tipo recalcula el SLA desde la apertura; los migrados siguen sin SLA', async () => {
  const s = await entrar('sofia@demo.local'); const id = await crear(); const antes = await fila('tickets', id);
  await s.llamar('PATCH', `/api/tickets/${id}`, { sede_id: ids.lejos });
  let t = await fila('tickets', id); assert.equal(t.sla_horas, 48); assert.ok(t.vence_sla > antes.vence_sla);
  await s.llamar('PATCH', `/api/tickets/${id}`, { tipo: 'insumos' });
  t = await fila('tickets', id); assert.equal(Boolean(t.sla_medible), false); assert.equal(t.vence_sla, null);
  await s.llamar('PATCH', `/api/tickets/${id}`, { tipo: 'soporte', sede_id: antes.sede_id });
  t = await fila('tickets', id); assert.equal(t.sla_horas, 24); assert.equal(String(t.vence_sla), String(antes.vence_sla));
  await ctx.db('tickets').where({ id }).update({ sla_medible: false, sla_horas: null, vence_sla: null });
  await s.llamar('PATCH', `/api/tickets/${id}`, { sede_id: ids.lejos });
  assert.equal(Boolean((await fila('tickets', id)).sla_medible), false);
});

test('no se corrige un ticket ajeno, cerrado, ni con la sede de otro cliente', async () => {
  const s = await entrar('sofia@demo.local'); const id = await crear();
  assert.equal((await s.llamar('PATCH', `/api/tickets/${id}`, { sede_id: ids.ajena })).json().error, 'sede_invalida');
  const eq = await ctx.db('equipos').insert({ modelo_id: (await ctx.db('modelos_equipo').first()).id, numero_serie: 'SUELTO-1', estado: 'deposito' });
  assert.equal((await s.llamar('PATCH', `/api/tickets/${id}`, { equipo_id: eq[0] })).json().error, 'equipo_invalido');
  const m = await entrar('matias@demo.local');
  assert.equal((await m.llamar('PATCH', `/api/tickets/${id}`, { asunto: 'No es mío' })).statusCode, 404);
  assert.equal((await (await entrar('nicolas@demo.local')).llamar('PATCH', `/api/tickets/${id}`, { asunto: 'Solo lo veo' })).statusCode, 403);
  await ctx.db('tickets').where({ id }).update({ asignado_a: ids.matias, estado: 'asignado' });
  assert.equal((await m.llamar('PATCH', `/api/tickets/${id}`, { prioridad: 'urgente' })).statusCode, 200, 'el técnico que lo tiene, sí');
  await ctx.db('tickets').where({ id }).update({ estado: 'cerrado' });
  assert.equal((await s.llamar('PATCH', `/api/tickets/${id}`, { asunto: 'Tarde' })).json().error, 'ticket_cerrado');
});

test('corregir la serie de un equipo actualiza su código; la historia no se toca', async () => {
  const head = await entrar('head.tecnico@demo.local'); const lecturas = await ctx.db('lecturas_contador').where({ equipo_id: ids.equipo }).count({ n: '*' }).first();
  await ctx.db('equipos').where({ id: ids.equipo }).update({ codigo_qr: 'JP-PRUEBA003', costo_adquisicion: null });
  assert.equal((await head.llamar('PATCH', `/api/equipos/${ids.equipo}`, { numero_serie: 'SUELTO-1' })).json().error, 'serie_repetida');
  const r = await head.llamar('PATCH', `/api/equipos/${ids.equipo}`, { numero_serie: 'PRUEBA-03B', observaciones: 'Bandeja extra', fecha_adquisicion: '2026-01-15' });
  assert.equal(r.statusCode, 200, r.body);
  const e = await fila('equipos', ids.equipo); assert.deepEqual([e.numero_serie, e.codigo_qr, e.observaciones], ['PRUEBA-03B', 'JP-PRUEBA03B', 'Bandeja extra']);
  assert.deepEqual(await ctx.db('lecturas_contador').where({ equipo_id: ids.equipo }).count({ n: '*' }).first(), lecturas);
  assert.equal((await (await entrar('sofia@demo.local')).llamar('PATCH', `/api/equipos/${ids.equipo}`, { observaciones: 'x' })).statusCode, 403);
});

test('no pasa de color a monocromo con lecturas, ni cambia la fecha si ya tiene costo', async () => {
  const head = await entrar('head.tecnico@demo.local'); const e = await ctx.db('equipos as e').join('modelos_equipo as m', 'm.id', 'e.modelo_id').where('e.id', ids.equipo).select('m.tipo').first();
  const [otro] = await ctx.db('modelos_equipo').insert({ marca: 'Otra', modelo: 'X1', tipo: e.tipo === 'color' ? 'monocromo' : 'color' });
  const [igual] = await ctx.db('modelos_equipo').insert({ marca: 'Otra', modelo: 'X2', tipo: e.tipo });
  await ctx.db('lecturas_contador').insert({ equipo_id: ids.equipo, fecha: '2026-06-30', contador_negro: 900000, contador_color: 0, origen: 'tecnico' });
  assert.equal((await head.llamar('PATCH', `/api/equipos/${ids.equipo}`, { modelo_id: otro })).json().error, 'tipo_con_lecturas');
  assert.equal((await head.llamar('PATCH', `/api/equipos/${ids.equipo}`, { modelo_id: igual })).statusCode, 200);
  await ctx.db('equipos').where({ id: ids.equipo }).update({ costo_adquisicion: 500 });
  assert.equal((await head.llamar('PATCH', `/api/equipos/${ids.equipo}`, { fecha_adquisicion: '2026-02-01' })).json().error, 'fecha_con_costo');
});

test('corregir un insumo no toca su stock ni su costo', async () => {
  const s = await entrar('sofia@demo.local');
  const [a] = await ctx.db('insumos').insert({ codigo: 'ED-1', descripcion: 'Toner', costo_referencia: 30, moneda: 'USD' }); await ctx.db('insumos').insert({ codigo: 'ED-2', descripcion: 'Otro' });
  await ctx.db('movimientos_insumo').insert({ insumo_id: a, tipo: 'entrada', cantidad: 3 });
  assert.equal((await s.llamar('PATCH', `/api/insumos/${a}`, { codigo: 'ED-2' })).json().error, 'codigo_repetido');
  assert.equal((await s.llamar('PATCH', `/api/insumos/${a}`, { descripcion: 'Tóner negro', stock_minimo: 5 })).statusCode, 200);
  const i = (await s.llamar('GET', `/api/insumos/${a}`)).json(); assert.deepEqual([i.descripcion, i.stock_minimo, i.stock], ['Tóner negro', 5, 3]);
  assert.equal(Number((await fila('insumos', a)).costo_referencia), 30);
  assert.equal((await (await entrar('nicolas@demo.local')).llamar('PATCH', `/api/insumos/${a}`, { stock_minimo: 1 })).statusCode, 403);
});

test('el monitoreo de un cliente trae solo ese cliente', async () => {
  const dir = await entrar('direccion@demo.local');
  for (const c of [ids.prueba, ids.juju]) await dir.llamar('POST', '/api/contadores/agentes', { cliente_id: c, nombre: 'PC' });
  assert.equal((await dir.llamar('GET', '/api/monitoreo')).json().clientes.length, 2);
  assert.deepEqual((await dir.llamar('GET', `/api/monitoreo?cliente=${ids.juju}`)).json().clientes.map((c) => c.cliente_id), [ids.juju]);
});

test('la ficha del cliente muestra solo lo permitido y conserva las direcciones anteriores', () => {
  const d = { sedes: [1], contactos: [1, 2], contratos: [1] }; const todo = pestanasCliente({ puede: () => true, d });
  assert.equal(todo.length, 10);
  for (const k of ['resumen', 'negocio', 'costos', 'contactos', 'sedes', 'equipos', 'contratos', 'documentos', 'portal', 'seguimiento', 'cartera']) assert.ok(todo.some((p) => p.partes.some((x) => x.clave === k)), k);
  assert.equal(pestanaDe(todo, 'costos').texto, 'Negocio'); assert.equal(pestanaDe(todo, 'inventada').texto, 'Resumen');
  const tecnico = pestanasCliente({ puede: (p) => ['tickets.ver', 'equipos.ver', 'insumos.ver'].includes(p), d: { sedes: [], contactos: [] } });
  assert.deepEqual(tecnico.map((p) => p.texto), ['Resumen', 'Equipos', 'Servicio', 'Documentos', 'Contactos y datos']);
  assert.ok(!pestanasCliente({ puede: () => true, ocultos: ['tickets'], d }).some((p) => p.texto === 'Servicio'));
});
