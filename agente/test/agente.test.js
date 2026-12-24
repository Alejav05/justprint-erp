import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.JP_AGENTE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-agente-'));
const { simularImpresora } = await import('./simulador.js');
const { leerEquipo } = await import('../src/snmp.js');
const { detectarMarca, leerBloqueBrother } = await import('../src/perfiles.js');
const { expandirCidr, redesLocales, direccionesARecorrer } = await import('../src/red.js');
const { enVentana, tomar, faltantes, mandarDiagnosticos } = await import('../src/toma.js');
const { leerEstado: leerEstadoSnmp, tonerBrother } = await import('../src/snmp.js');
const { leerPendientes } = await import('../src/config.js');
const { xmlTarea, plistTarea, ETIQUETA_MAC } = await import('../src/tarea.js');

const PUERTO = 16161;
const STD = (descr, objId, modelo, serie, total) => ({ '1.3.6.1.2.1.1.1.0': descr, '1.3.6.1.2.1.1.2.0': objId, '1.3.6.1.2.1.25.3.2.1.3.1': modelo, '1.3.6.1.2.1.43.5.1.1.17.1': serie, '1.3.6.1.2.1.43.10.2.1.4.1.1': total });
export const IMPRESORAS = {
  '127.0.0.2': { ...STD('HP ETHERNET', '1.3.6.1.4.1.11.2.3.9.1', 'HP Color LaserJet M479fdw', 'CNBRP12345', 15000), '1.3.6.1.4.1.11.2.3.9.4.2.1.4.1.2.6.0': 12000, '1.3.6.1.4.1.11.2.3.9.4.2.1.4.1.2.7.0': 3000 },
  '127.0.0.3': { ...STD('Lexmark CX725', '1.3.6.1.4.1.641.1.1', 'Lexmark CX725', '7531LX00ABC', 9000), '1.3.6.1.4.1.641.2.1.5.1.0': 9000, '1.3.6.1.4.1.641.2.1.5.2.0': 7000, '1.3.6.1.4.1.641.2.1.5.3.0': 2000 },
  // Konica Minolta de la variante "7.2.1.5": negro = copias + impresiones, color igual.
  '127.0.0.4': { ...STD('KONICA MINOLTA bizhub C300i', '1.3.6.1.4.1.18334.1.2.1', 'KONICA MINOLTA bizhub C300i', 'A9K1021000123', 50000),
    '1.3.6.1.4.1.18334.1.1.1.5.7.2.1.5.1.1': 10000, '1.3.6.1.4.1.18334.1.1.1.5.7.2.1.5.1.2': 25000, '1.3.6.1.4.1.18334.1.1.1.5.7.2.1.5.2.1': 5000, '1.3.6.1.4.1.18334.1.1.1.5.7.2.1.5.2.2': 10000 },
  '127.0.0.5': STD('Brother NC-8300h', '1.3.6.1.4.1.2435.2.3.9.1', 'Brother HL-L5100DN series', 'E78901A2N345678', 4321),
  // Brother color: los contadores vienen en el bloque binario brInfoCounter (ejemplo publicado de una MFC-L8650CDW).
  '127.0.0.7': { ...STD('Brother NC-8200w', '1.3.6.1.4.1.2435.2.3.9.1', 'Brother MFC-L8650CDW series', 'E7777C1N000111', 8698),
    '1.3.6.1.4.1.2435.2.3.9.4.2.1.5.5.10.0': Buffer.from('000104000021fa01010400000e2a020104000013ffffffd0ffffffff', 'hex') },
  // Un equipo que no es impresora: responde SNMP pero no la Printer-MIB.
  // Brother que no informa la Printer-MIB de insumos, pero sí su bloque de mantenimiento (toner negro al 80%).
  '127.0.0.8': { ...STD('Brother NC-8300w', '1.3.6.1.4.1.2435.2.3.9.1', 'Brother MFC-L6900DW series', 'U64209F6N229056', 51000),
    '1.3.6.1.4.1.2435.2.3.9.4.2.1.5.5.8.0': Buffer.from('6f010400001f40ffffffff', 'hex') },
  '127.0.0.6': { '1.3.6.1.2.1.1.1.0': 'Switch', '1.3.6.1.2.1.1.2.0': '1.3.6.1.4.1.9.1.1' },
};

let sims = [];
before(async () => { sims = await Promise.all(Object.entries(IMPRESORAS).map(([address, valores]) => simularImpresora({ address, port: PUERTO, valores }))); });
after(() => { sims.forEach((s) => s.cerrar()); });

const op = { puerto: PUERTO, timeout: 400, reintentos: 0 };

test('lee negro y color según la marca', async () => {
  const hp = await leerEquipo('127.0.0.2', op);
  assert.deepEqual([hp.marca, hp.serie, hp.negro, hp.color, hp.total], ['HP', 'CNBRP12345', 12000, 3000, 15000]);
  const lx = await leerEquipo('127.0.0.3', op);
  assert.deepEqual([lx.marca, lx.negro, lx.color, lx.total], ['Lexmark', 7000, 2000, 9000]);
  const km = await leerEquipo('127.0.0.4', op);
  assert.deepEqual([km.marca, km.negro, km.color, km.total], ['Konica Minolta', 35000, 15000, 50000], 'prueba la segunda variante de OID y suma copias + impresiones');
  const br = await leerEquipo('127.0.0.5', op);
  assert.deepEqual([br.marca, br.negro, br.color, br.total], ['Brother', null, null, 4321], 'Brother monocromo sin bloque: total estándar');
  const bc = await leerEquipo('127.0.0.7', op);
  assert.deepEqual([bc.marca, bc.negro, bc.color, bc.total], ['Brother', 3626, 5072, 8698], 'Brother color: negro y color del bloque binario');
});

test('lo que no es una impresora, o no responde, se ignora', async () => {
  assert.equal(await leerEquipo('127.0.0.6', op), null);
  assert.equal(await leerEquipo('127.0.0.9', op), null);
});

test('el bloque de contadores de Brother se lee aunque traiga separadores FF FF FF', () => {
  assert.deepEqual(leerBloqueBrother(Buffer.from('0001040000ffffff fb2bffffffff'.replace(/ /g, ''), 'hex')), { 0: 64299 }, 'DCP-7065DN (monocromo)');
  assert.deepEqual(leerBloqueBrother(Buffer.from('000104000021fa01010400000e2a020104000013ffffffd0ffffffff', 'hex')), { 0: 8698, 1: 3626, 2: 5072 });
  assert.deepEqual(leerBloqueBrother('no es un bloque'), {});
});

test('la marca se detecta por sysObjectID o por la descripción', () => {
  assert.equal(detectarMarca('1.3.6.1.4.1.18334.1', ''), 'konica');
  assert.equal(detectarMarca('.1.3.6.1.4.1.2435.2', ''), 'brother');
  assert.equal(detectarMarca('1.3.6.1.4.1.99999', 'Develop ineo+ 250i'), 'konica');
  assert.equal(detectarMarca(null, 'algo raro'), null);
});

test('redes: expande CIDR, toma las de las placas y no recorre redes enormes enteras', () => {
  assert.equal(expandirCidr('192.168.1.0/24').length, 254);
  assert.deepEqual(expandirCidr('10.0.0.8/30'), ['10.0.0.9', '10.0.0.10']);
  assert.throws(() => expandirCidr('10.0.0.0/8'));
  const fake = { eth0: [{ family: 'IPv4', address: '192.168.5.33', netmask: '255.255.255.0', internal: false }], lo: [{ family: 'IPv4', address: '127.0.0.1', netmask: '255.0.0.0', internal: true }],
    wifi: [{ family: 'IPv4', address: '10.20.30.40', netmask: '255.255.0.0', internal: false }], apipa: [{ family: 'IPv4', address: '169.254.1.1', netmask: '255.255.0.0', internal: false }] };
  assert.deepEqual(redesLocales(fake), ['192.168.5.0/24', '10.20.30.0/24']);
  assert.deepEqual(direccionesARecorrer({ redes: ['10.0.0.8/30'], ips: ['10.0.0.9', '172.16.0.5'] }), ['10.0.0.9', '172.16.0.5', '10.0.0.10']);
});

test('la ventana de toma: últimos días del mes y hasta el 10 del siguiente', () => {
  assert.equal(enVentana(new Date(2026, 10, 27)), false, '27 de noviembre (30 días): todavía no');
  assert.equal(enVentana(new Date(2026, 10, 28)), true);
  assert.equal(enVentana(new Date(2026, 1, 26)), true, 'febrero de 28 días: desde el 26');
  assert.equal(enVentana(new Date(2026, 11, 5)), true);
  assert.equal(enVentana(new Date(2026, 11, 15)), false);
});

const cfg = { erp_url: 'https://erp.test', token: 'jpa_x', redes: ['127.0.0.0/29'], ips: [], snmp: op, paralelo: 8, dias_antes_del_fin: 2, perfiles: {} };
function erpFalso({ equipos = [], falla = false } = {}) {
  const llamadas = [];
  const fetchFn = async (url, init) => {
    llamadas.push({ url, init, cuerpo: init.body ? JSON.parse(init.body) : null });
    if (url.endsWith('/config')) return new Response(JSON.stringify({ agente: { id: 1, nombre: 'A' }, cliente: 'Cliente', corte: { periodo: '2026-11' }, equipos }), { status: 200 });
    if (falla) throw new TypeError('fetch failed');
    const c = JSON.parse(init.body);
    return new Response(JSON.stringify({ fecha: '2026-11-28', resultados: c.lecturas.map((l) => ({ serie: l.serie, estado: 'aprobada' })) }), { status: 200 });
  };
  return { llamadas, fetchFn };
}

test('a fin de mes toma y manda todas las impresoras con el token', async () => {
  const e = erpFalso({ equipos: [{ serie: 'CNBRP12345', tomado: false }, { serie: 'NOESTA1', marca: 'HP', modelo: 'X', tomado: false }] });
  const r = await tomar(cfg, { fetchFn: e.fetchFn, ahora: new Date(2026, 10, 29) });
  assert.equal(r.equipos.length, 4);
  assert.deepEqual(r.faltan.map((x) => x.serie), ['NOESTA1']);
  const envio = e.llamadas.find((l) => l.url.endsWith('/lecturas'));
  assert.equal(envio.init.headers.authorization, 'Bearer jpa_x');
  assert.equal(envio.cuerpo.tomada_en, '2026-11-29'); assert.equal(envio.cuerpo.prueba, false);
  assert.deepEqual(envio.cuerpo.lecturas.map((l) => l.serie).sort(), ['7531LX00ABC', 'A9K1021000123', 'CNBRP12345', 'E78901A2N345678']);
});

test('fuera de fin de mes, o con todo tomado, la tarea no hace nada', async () => {
  const e = erpFalso({ equipos: [{ serie: 'CNBRP12345', tomado: false }] });
  assert.equal((await tomar(cfg, { fetchFn: e.fetchFn, ahora: new Date(2026, 10, 15) })).omitida, 'fuera_de_ventana');
  const t = erpFalso({ equipos: [{ serie: 'CNBRP12345', tomado: true }] });
  assert.equal((await tomar(cfg, { fetchFn: t.fetchFn, ahora: new Date(2026, 10, 29) })).omitida, 'completa');
  assert.ok(!t.llamadas.some((l) => l.url.endsWith('/lecturas')));
});

test('si el envío falla, la toma queda guardada y se manda en la próxima corrida', async () => {
  const caido = erpFalso({ equipos: [{ serie: 'CNBRP12345', tomado: false }], falla: true });
  await tomar(cfg, { fetchFn: caido.fetchFn, ahora: new Date(2026, 10, 29) });
  assert.equal(leerPendientes().length, 1);
  const ok = erpFalso({ equipos: [{ serie: 'CNBRP12345', tomado: false }] });
  await tomar(cfg, { fetchFn: ok.fetchFn, ahora: new Date(2026, 10, 30) });
  const envios = ok.llamadas.filter((l) => l.url.endsWith('/lecturas'));
  assert.deepEqual(envios.map((x) => x.cuerpo.tomada_en), ['2026-11-29', '2026-11-30'], 'primero la pendiente, con su fecha original');
  assert.equal(leerPendientes().length, 0);
});

test('la tarea programada de Windows corre a diario y recupera las corridas perdidas', () => {
  const x = xmlTarea('C:\\Program Files\\JustPrint\\agente-contadores.exe', 'tarea');
  assert.match(x, /<StartWhenAvailable>true<\/StartWhenAvailable>/);
  assert.match(x, /<UserId>S-1-5-18<\/UserId>/);
  assert.match(x, /<Arguments>tarea<\/Arguments>/);
});

test('en Mac la toma queda en launchd como root, con la misma agenda y escapando la ruta', async () => {
  const x = plistTarea('/Users/Shared/JustPrint/Contadores/agente-contadores-1.7.0', ['tarea']);
  assert.match(x, new RegExp(`<key>Label</key><string>${ETIQUETA_MAC.replace(/\./g, '\\.')}</string>`));
  assert.match(x, /<array><string>\/Users\/Shared\/JustPrint\/Contadores\/agente-contadores-1\.7\.0<\/string><string>tarea<\/string><\/array>/);
  assert.deepEqual([...x.matchAll(/<key>Hour<\/key><integer>(\d+)<\/integer>/g)].map((m) => Number(m[1])), [9, 12, 15, 18]);
  assert.match(x, /<key>RunAtLoad<\/key><true\/>/);
  assert.match(plistTarea('/a&b<c', []), /\/a&amp;b&lt;c/);
  const { SCRIPT_BANDEJA_MAC } = await import('../src/bandeja.js');
  assert.doesNotThrow(() => new Function(SCRIPT_BANDEJA_MAC), 'el script del ícono de Mac es JavaScript válido');
  for (const r of ["'abrir'", "'revisar'", "'bandeja/ocultar'", "abrir('mini')", "abrir('pedir-toner')"]) assert.ok(SCRIPT_BANDEJA_MAC.includes(r), r);
});

test('color o monocromo: por los colorantes, si no por los insumos y si no por el contador color', async () => {
  const { esColor } = await import('../src/snmp.js');
  assert.equal(esColor(['black', 'cyan', 'magenta', 'yellow']), true);
  assert.equal(esColor(['black']), false);
  assert.equal(esColor([], ['Black Toner Cartridge', 'Drum Unit']), false);
  assert.equal(esColor([], ['Cyan Toner', 'Black Toner']), true);
  assert.equal(esColor([], [], 1200), true);
  assert.equal(esColor([], [], 0), null);
  assert.equal(esColor([], ['Waste toner box']), false);
});

test('toner de Brother por su bloque propio cuando no informa la Printer-MIB, y diagnóstico automático al ERP', async () => {
  assert.deepEqual(tonerBrother(Buffer.from('6f010400001f40710104000003e8', 'hex')).map((x) => [x.color, x.nivel]), [['negro', 80], ['magenta', 10]]);
  const st = await leerEstadoSnmp('127.0.0.8', op);
  assert.deepEqual(st.insumos.map((i) => [i.nombre, i.nivel]), [['Toner negro', 80]]);
  assert.deepEqual(faltantes({ insumos: st.insumos, negro: 1 }), []);
  assert.deepEqual(faltantes({ insumos: [], total: null, negro: null }), ['sin_toner', 'sin_contadores']);
  // Sin toner: se manda el diagnóstico una sola vez por versión, y solo de las impresoras de JustPrint.
  const enviados = [];
  const erp = { config: async () => ({ equipos: [{ serie: 'E78901A2N345678' }] }), diagnostico: async (d) => { enviados.push(d); return { id: 1 }; } };
  const datos = [{ ip: '127.0.0.5', serie: 'E78901A2N345678', marca: 'Brother', modelo: 'HL-L5100DN', insumos: [], negro: 4321 }, { ip: '127.0.0.3', serie: '7531LX00ABC', marca: 'Lexmark', insumos: [] }];
  await mandarDiagnosticos(erp, datos, op);
  await mandarDiagnosticos(erp, datos, op);
  assert.equal(enviados.length, 1);
  assert.deepEqual([enviados[0].serie, enviados[0].motivos], ['E78901A2N345678', ['sin_toner']]);
  assert.equal(enviados[0].datos['1.3.6.1.2.1.43.5.1.1.17.1'], 'E78901A2N345678');
  assert.equal(enviados[0].datos['1.3.6.1.2.1.1.1.0'], 'Brother NC-8300h');
});

test('copia sin consola para el ícono: cambia el Subsystem del encabezado PE', async () => {
  const { fijarSubsistema } = await import('../src/tarea.js');
  const pe = Buffer.alloc(0x200); pe.write('MZ', 0); pe.writeUInt32LE(0x80, 0x3c); pe.write('PE\0\0', 0x80, 'latin1'); pe.writeUInt16LE(3, 0x80 + 24 + 68);
  assert.equal(fijarSubsistema(pe, 2).readUInt16LE(0x80 + 24 + 68), 2);
  assert.throws(() => fijarSubsistema(Buffer.alloc(0x200), 2), /No es un ejecutable/);
});
