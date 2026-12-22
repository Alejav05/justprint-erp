// Asistente con ventana: el servidor local, la seguridad y el recorrido conectar → buscar → activar.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.JP_AGENTE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-asistente-'));
const { simularImpresora } = await import('./simulador.js');
const { iniciarAsistente, proximaToma, armarHtml } = await import('../src/asistente.js');
const { guardarConfig, leerConfig, POR_DEFECTO } = await import('../src/config.js');

const PUERTO = 16175;
const TOKEN = 'jpa_bueno_123456789012345678901234';
const STD = (modelo, serie, total, extra = {}) => ({ '1.3.6.1.2.1.1.1.0': modelo, '1.3.6.1.2.1.1.2.0': '1.3.6.1.4.1.2435.2.3.9.1', '1.3.6.1.2.1.25.3.2.1.3.1': modelo, '1.3.6.1.2.1.43.5.1.1.17.1': serie, '1.3.6.1.2.1.43.10.2.1.4.1.1': total, ...extra });
const REMOTO = { agente: { id: 1, nombre: 'Recepción' }, cliente: 'Cliente Demo', hoy: '2026-12-22', corte: { periodo: null }, equipos: [{ serie: 'E78901A2N345678', marca: 'Brother', modelo: 'HL-L5100DN' }, { serie: 'FALTA001', marca: 'Lexmark', modelo: 'MX521' }] };
const RESUMEN = { cliente: 'Cliente Demo', hoy: '2026-12-22', whatsapp: '54 9 11 3510-4320', periodos: ['2026-09', '2026-10', '2026-11', '2026-12'], equipos: [{ serie: 'E78901A2N345678', marca: 'Brother', modelo: 'HL-L5100DN', color: false, meses: [null, { negro: 900, color: 0 }, { negro: 1000, color: 0 }, { negro: 400, color: 0, hasta: '2026-12-21' }] }] };
let pedidosResumen = 0;
const fetchFn = async (u, init) => {
  if (init.headers.authorization !== `Bearer ${TOKEN}`) return new Response('{}', { status: 401 });
  if (String(u).endsWith('/api/agente/v1/resumen')) { pedidosResumen += 1; return new Response(JSON.stringify(RESUMEN)); }
  return new Response(JSON.stringify(REMOTO));
};

let sims = []; let asis; let tarea = false; let elevado = []; const abiertas = []; const arranque = []; let lanzadas = 0;
const sistema = {
  tareaInstalada: () => tarea, esAdmin: () => false, abrirVentana() {}, abrirMenuConsola() {}, abrirCarpeta() {}, ejecutarElevado: async (cmd) => { elevado.push(cmd); tarea = cmd === 'instalar'; },
  abrirUrl: (u) => abiertas.push(u), fijarArranque: (activo) => arranque.push(activo), lanzarBandeja: () => { lanzadas += 1; },
};

/** Pedido HTTP crudo, para poder mandar un Host distinto. */
function pedir(url, { method = 'GET', body, host, tipo = 'application/json' } = {}) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const r = http.request({ host: u.hostname, port: u.port, path: u.pathname, method, headers: { host: host ?? u.host, ...(body !== undefined ? { 'content-type': tipo } : {}) } }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, tipo: res.headers['content-type'], texto: d, json: () => JSON.parse(d) }));
    });
    r.on('error', reject); if (body !== undefined) r.write(typeof body === 'string' ? body : JSON.stringify(body)); r.end();
  });
}
const api = async (ruta, body) => { const r = await pedir(`${asis.url}api/${ruta}`, body === undefined ? {} : { method: 'POST', body }); return { status: r.status, datos: r.json() }; };

before(async () => {
  sims = await Promise.all([
    simularImpresora({ address: '127.0.0.31', port: PUERTO, valores: STD('Brother HL-L5100DN series', 'E78901A2N345678', 4321, { '1.3.6.1.2.1.43.11.1.1.5.1.1': 3, '1.3.6.1.2.1.43.11.1.1.6.1.1': 'Black Toner', '1.3.6.1.2.1.43.11.1.1.8.1.1': 100, '1.3.6.1.2.1.43.11.1.1.9.1.1': 12 }) }),
    simularImpresora({ address: '127.0.0.32', port: PUERTO, valores: STD('Epson WF-C5790', 'EPS0001', 50) }),
  ]);
  guardarConfig({ ...POR_DEFECTO, redes: ['127.0.0.40/32'], ips: ['127.0.0.31', '127.0.0.32'], snmp: { ...POR_DEFECTO.snmp, puerto: PUERTO, timeout: 300, reintentos: 0 } });
  asis = await iniciarAsistente({ abrir: false, salirSinLatido: false, fetchFn, sistema, windows: true, alSalir() {} });
});
after(() => { asis?.cerrar(); sims.forEach((s) => s.cerrar()); });

test('la página trae los logos, la fuente y la versión adentro', async () => {
  const r = await pedir(asis.url);
  assert.equal(r.status, 200); assert.match(r.tipo, /text\/html/);
  assert.doesNotMatch(r.texto, /\{\{[A-Z]+\}\}/);
  assert.match(r.texto, /data:image\/png;base64,iVBOR/);
  assert.match(r.texto, /data:font\/woff2;base64,d09G/);
  const html = armarHtml((n) => (n === 'index.html' ? '{{LOGO}}|{{ISO}}|{{ISO}}|{{VERSION}}' : 'x'));
  assert.match(html, /^eA==\|eA==\|eA==\|\d+\.\d+\.\d+$/);
});

test('solo atiende con la dirección secreta y desde 127.0.0.1', async () => {
  const base = new URL(asis.url);
  assert.equal((await pedir(`${base.origin}/api/estado`)).status, 404);
  assert.equal((await pedir(`${base.origin}/otraclave/api/estado`)).status, 404);
  assert.equal((await pedir(`${asis.url}api/estado`, { host: `evil.example:${base.port}` })).status, 403);
  assert.equal((await pedir(`${asis.url}api/conectar`, { method: 'POST', body: 'token=x', tipo: 'application/x-www-form-urlencoded' })).status, 415);
});

test('conectar valida el código y guarda la configuración solo si el ERP lo acepta', async () => {
  let r = await api('conectar', { token: 'cualquiera' });
  assert.equal(r.status, 400); assert.match(r.datos.error, /jpa_/);
  r = await api('conectar', { token: 'jpa_malo_1234567890123456789012' });
  assert.equal(r.status, 400); assert.match(r.datos.error, /no funciona/);
  assert.equal(leerConfig().token, '');
  r = await api('conectar', { token: TOKEN });
  assert.equal(r.status, 200);
  assert.deepEqual([r.datos.cliente, r.datos.agente, r.datos.equipos.length], ['Cliente Demo', 'Recepción', 2]);
  assert.equal(leerConfig().token, TOKEN);
  assert.equal(leerConfig().erp_url, 'https://erp.justprint.com.ar');
  const e = (await api('estado')).datos;
  assert.deepEqual([e.configurado, e.cliente, e.tarea], [true, 'Cliente Demo', false]);
});

test('buscar marca las impresoras de JustPrint, lee el toner y avisa las que faltan', async () => {
  let b = (await api('buscar', {})).datos;
  for (let i = 0; !b.listo && i < 100; i += 1) { await new Promise((r) => setTimeout(r, 100)); b = (await api('buscar')).datos; }
  assert.equal(b.error, undefined);
  assert.deepEqual(b.impresoras.map((x) => [x.serie, x.de_justprint, x.toner]), [['E78901A2N345678', true, 12], ['EPS0001', false, null]]);
  assert.deepEqual(b.faltan.map((x) => x.serie), ['FALTA001']);
  assert.deepEqual((await api('estado')).datos.resumen, { encontradas: 1, esperados: 2, otras: 1 });
});

test('activar y desactivar piden permiso de administrador a Windows', async () => {
  let r = await api('activar', {});
  assert.equal(r.status, 200); assert.equal(tarea, true);
  assert.equal((await api('estado')).datos.tarea, true);
  r = await api('desactivar', {});
  assert.equal(r.status, 200); assert.deepEqual(elevado, ['instalar', 'desinstalar']);
  sistema.ejecutarElevado = async () => { throw new Error('No se dio el permiso de Windows.'); };
  r = await api('activar', {});
  assert.equal(r.status, 500); assert.match(r.datos.error, /permiso/);
});

test('ícono al lado del reloj: prendido por defecto, se apaga y se vuelve a prender', async () => {
  assert.equal((await api('estado')).datos.bandeja, true);
  sistema.ejecutarElevado = async (cmd) => { tarea = cmd === 'instalar'; };
  assert.equal((await api('activar', { bandeja: true })).status, 200);
  assert.deepEqual([arranque.at(-1), lanzadas], [true, 1]);
  assert.equal((await api('bandeja', { activa: false })).datos.bandeja, false);
  assert.equal(leerConfig().bandeja, false); assert.equal(arranque.at(-1), false);
  assert.equal((await api('estado')).datos.bandeja, false);
  await api('bandeja', { activa: true });
  assert.deepEqual([leerConfig().bandeja, arranque.at(-1), lanzadas], [true, true, 2]);
});

test('resumen de las impresoras y pedido por WhatsApp con el mensaje armado', async () => {
  const r = (await api('resumen')).datos;
  assert.deepEqual([r.cliente, r.equipos.length, r.equipos[0].meses[2].negro], ['Cliente Demo', 1, 1000]);
  await api('resumen'); assert.equal(pedidosResumen, 1, 'el resumen se guarda un rato');
  assert.equal((await api('whatsapp', { texto: '  ' })).status, 400);
  const texto = 'Hola, necesito toner para la Brother HL-L5100DN (serie E78901A2N345678). Cliente Demo & Cía';
  assert.equal((await api('whatsapp', { texto })).status, 200);
  assert.equal(abiertas.at(-1), `https://wa.me/5491135104320?text=${encodeURIComponent(texto)}`);
  assert.equal(new URL(abiertas.at(-1)).searchParams.get('text'), texto);
});

test('IPs fijas y diagnóstico de una impresora', async () => {
  assert.equal((await api('ip', { ip: '999.1.1.1' })).status, 400);
  assert.deepEqual((await api('ip', { ip: '10.0.5.20' })).datos.ips, ['127.0.0.31', '127.0.0.32', '10.0.5.20']);
  assert.deepEqual((await api('ip/quitar', { ip: '10.0.5.20' })).datos.ips, ['127.0.0.31', '127.0.0.32']);
  const d = (await api('diagnostico', { ip: '127.0.0.31' })).datos;
  assert.deepEqual([d.responde, d.serie, d.total], [true, 'E78901A2N345678', 4321]);
  assert.equal(d.insumos[0].nivel, 12);
});

test('próxima toma: el primer día de la ventana de fin de mes', () => {
  assert.equal(proximaToma({ dias_antes_del_fin: 2 }, new Date(2026, 11, 22)), '29 de diciembre');
  assert.equal(proximaToma({ dias_antes_del_fin: 2 }, new Date(2027, 1, 10)), '26 de febrero');
  assert.equal(proximaToma({ dias_antes_del_fin: 2 }, new Date(2026, 11, 30)), 'hoy');
});
