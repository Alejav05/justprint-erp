// Asistente con ventana: un servidor chico en 127.0.0.1 que sirve la pantalla (asistente/index.html) y hace el trabajo.
// La ventana la abre Edge en modo aplicación, así que no hay nada que instalar aparte del .exe.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARPETA, RUTAS as RUTAS_ARCHIVOS, guardarConfig, guardarEstado, leerConfig, leerEstado, leerPendientes, log } from './config.js';
import { crearErp } from './erp.js';
import * as escritorio from './escritorio.js';
import { combinarPerfiles } from './perfiles.js';
import { enParalelo, esIpv4 } from './red.js';
import { leerEquipo, leerEstado as leerEstadoEquipo } from './snmp.js';
import { desinstalarTarea, instalarTarea, leerMarcaTarea } from './tarea.js';
import { enVentana, faltantes, mandarDiagnosticos, monitorear, relevar, tomar } from './toma.js';
import { VERSION } from './version.js';

export const ERP_POR_DEFECTO = 'https://erp.justprint.com.ar';
const ARCHIVO_VENTANA = () => path.join(CARPETA, 'ventana.json');
const normalizar = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/**
 * Arma la página con los logos adentro. `leer(nombre)` devuelve el contenido de un archivo de la carpeta asistente/.
 * El empaquetador la usa para meter la página dentro del .exe.
 */
export function armarHtml(leer) {
  const b64 = (n) => Buffer.from(leer(n)).toString('base64');
  return String(leer('index.html')).replace('{{LOGO}}', b64('logo-blanco.png')).replaceAll('{{ISO}}', b64('isologo.png')).replace('{{FUENTE}}', b64('figtree.woff2')).replaceAll('{{VERSION}}', VERSION);
}

function cargarHtml() {
  // eslint-disable-next-line no-undef
  if (typeof __ASISTENTE_HTML__ !== 'undefined') return __ASISTENTE_HTML__; // dentro del .exe
  const dir = fileURLToPath(new URL('../asistente/', import.meta.url));
  return armarHtml((n) => fs.readFileSync(path.join(dir, n), n.endsWith('.html') ? 'utf8' : undefined));
}

/** Próximo día de toma: hoy si ya estamos en la ventana de fin de mes, si no el primer día de la ventana de este mes. */
export function proximaToma(cfg, hoy = new Date()) {
  const ultimo = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0).getDate();
  const desde = ultimo - (cfg.dias_antes_del_fin ?? 2);
  if (hoy.getDate() >= desde) return 'hoy';
  return `${desde} de ${MESES[hoy.getMonth()]}`;
}

/** ¿Se pueden modificar los archivos del agente? (en Windows, los que creó SYSTEM o un administrador pueden estar bloqueados). */
export function puedeEscribir() {
  try {
    for (const f of Object.values(RUTAS_ARCHIVOS)) if (fs.existsSync(f)) fs.closeSync(fs.openSync(f, 'r+'));
    return true;
  } catch (e) { return !['EPERM', 'EACCES'].includes(e.code); }
}

const nivelToner = (insumos = []) => {
  const n = insumos.filter((i) => (i.tipo === 'toner' || i.tipo === 'tinta') && i.nivel != null).map((i) => i.nivel);
  return n.length ? Math.min(...n) : null;
};

/** Mensaje entendible para el cliente a partir de un error del ERP o de la red. */
function mensajeAmable(e) {
  if (e.estado === 401) return 'Ese código no funciona: puede estar mal copiado o haber sido desactivado. Pedile uno nuevo a JustPrint.';
  if (e.estado === 0 && /conectar/.test(e.message)) return 'No pudimos conectarnos con JustPrint. Revisá que esta PC tenga internet y probá de nuevo.';
  return e.message;
}

/**
 * Levanta el servidor del asistente. Devuelve { url, cerrar }.
 * `abrir` abre la ventana; `salirSinLatido` cierra el programa cuando se cierra la ventana.
 */
export async function iniciarAsistente({ abrir = true, salirSinLatido = true, fetchFn, sistema = escritorio, windows = ['win32', 'darwin'].includes(process.platform), bandeja = false, alSalir = () => process.exit(0) } = {}) {
  const secreto = crypto.randomBytes(18).toString('base64url');
  const html = cargarHtml();
  let ultimoLatido = Date.now();
  let busqueda = null;

  const erp = (cfg) => crearErp(cfg, { fetchFn });

  function estadoGeneral() {
    const cfg = leerConfig(); const est = leerEstado();
    return {
      version: VERSION, configurado: Boolean(cfg.token && cfg.erp_url), erp_url: cfg.erp_url || ERP_POR_DEFECTO,
      cliente: est.cliente ?? null, agente: est.agente ?? null, esperados: est.esperados ?? null,
      tarea: sistema.tareaInstalada(), ultimo_monitoreo: est.ultimo_monitoreo ?? null, ultimo_chequeo: est.ultimo_chequeo ?? null, ultima_toma: est.ultima_toma ?? null,
      ultimo_relevamiento: est.ultimo_relevamiento ?? null, resumen: est.resumen ?? null,
      proxima_toma: proximaToma(cfg), en_ventana: enVentana(new Date(), cfg.dias_antes_del_fin),
      pendientes: leerPendientes().length, ips: cfg.ips, bandeja: cfg.bandeja !== false, modo_bandeja: bandeja, carpeta: CARPETA, windows, mac: process.platform === 'darwin',
    };
  }

  async function conectar({ token, url }) {
    const t = String(token ?? '').trim();
    const u = String(url || leerConfig().erp_url || ERP_POR_DEFECTO).trim().replace(/\/+$/, '');
    if (!/^jpa_[A-Za-z0-9_-]{20,}$/.test(t)) throw Object.assign(new Error('Ese código no parece completo. Tiene que empezar con jpa_ y ser largo: copialo de nuevo entero.'), { codigo: 400 });
    if (!/^https?:\/\/[^\s/]+/i.test(u)) throw Object.assign(new Error(`La dirección tiene que ser como ${ERP_POR_DEFECTO}`), { codigo: 400 });
    const cfg = { ...leerConfig(), erp_url: u, token: t };
    let r;
    try { r = await erp(cfg).config(); } catch (e) { throw Object.assign(new Error(mensajeAmable(e)), { codigo: 400 }); }
    guardarConfig(cfg);
    guardarEstado({ ...leerEstado(), cliente: r.cliente, agente: r.agente.nombre, esperados: r.equipos.length });
    log(`Asistente: conectado como "${r.agente.nombre}" de ${r.cliente}.`);
    return { cliente: r.cliente, agente: r.agente.nombre, equipos: r.equipos.map(({ serie, marca, modelo, tipo }) => ({ serie, marca, modelo, tipo })) };
  }

  function buscar() {
    if (busqueda && !busqueda.listo) return busqueda;
    const b = { hechas: 0, total: 0, listo: false, fase: 'red' };
    busqueda = b;
    (async () => {
      try {
        const cfg = leerConfig();
        let remoto = null;
        if (cfg.token) try { remoto = await erp(cfg).config(); } catch (e) { if (e.estado === 401) throw new Error(mensajeAmable(e)); b.aviso = mensajeAmable(e); }
        const eq = await relevar(cfg, { alAvanzar: (h, t) => { b.hechas = h; b.total = t; } });
        b.fase = 'detalle';
        const esperados = remoto?.equipos ?? [];
        const deJp = new Set(esperados.map((e) => normalizar(e.serie)));
        const op = { ...cfg.snmp };
        const leidas = [];
        b.impresoras = await enParalelo(eq, 8, async (e) => {
          const jp = Boolean(e.serie) && deJp.has(normalizar(e.serie));
          const st = jp ? await leerEstadoEquipo(e.ip, op).catch(() => ({})) : {};
          if (jp) leidas.push({ ...e, insumos: st.insumos });
          return { ip: e.ip, marca: e.marca, modelo: e.modelo, serie: e.serie, es_color: e.es_color, de_justprint: jp, total: e.total, toner: nivelToner(st.insumos), errores: st.errores ?? [], ...(jp ? { faltan: faltantes({ ...e, insumos: st.insumos }) } : {}) };
        });
        b.impresoras.sort((x, y) => Number(y.de_justprint) - Number(x.de_justprint));
        // A las de JustPrint que no informan todo se les manda el diagnóstico al ERP, en segundo plano.
        if (remoto && leidas.some((x) => faltantes(x).length)) mandarDiagnosticos(erp(cfg), leidas, op).catch(() => {});
        const vistas = new Set(eq.map((e) => normalizar(e.serie)));
        b.faltan = esperados.filter((e) => !vistas.has(normalizar(e.serie))).map(({ serie, marca, modelo }) => ({ serie, marca, modelo }));
        b.esperados = esperados.length;
        const resumen = { encontradas: b.impresoras.filter((x) => x.de_justprint).length, esperados: esperados.length, otras: b.impresoras.filter((x) => !x.de_justprint).length };
        try { guardarEstado({ ...leerEstado(), ultimo_relevamiento: new Date().toISOString(), resumen, ...(remoto ? { cliente: remoto.cliente, agente: remoto.agente.nombre, esperados: esperados.length } : {}) }); } catch { /* solo es el resumen del panel */ }
      } catch (e) { b.error = e.message; } finally { b.listo = true; }
    })();
    return b;
  }

  async function activar({ bandeja: conIcono } = {}) {
    if (!windows) throw new Error('La toma automática se activa en la PC con Windows o Mac del cliente.');
    if (sistema.esAdmin()) (sistema.instalarTarea ?? instalarTarea)(); else await sistema.ejecutarElevado('instalar');
    if (!sistema.tareaInstalada()) throw new Error('No se pudo crear la tarea programada. Probá de nuevo; si sigue, avisá a JustPrint.');
    log('Asistente: toma automática activada.');
    if (conIcono !== undefined) fijarIcono(Boolean(conIcono));
    return { ok: true };
  }

  /** Prende o apaga el ícono al lado del reloj: lo anota, lo deja (o no) arrancando con Windows y lo abre ya. */
  function fijarIcono(activo) {
    const cfg = leerConfig(); cfg.bandeja = activo; guardarConfig(cfg);
    const exe = leerMarcaTarea()?.ejecutable ?? null;
    sistema.fijarArranque?.(activo, exe);
    if (!bandeja) {
      // El ícono que esté andando se cierra (puede ser de una versión vieja) y, si va prendido, se abre el de esta.
      try { process.kill(JSON.parse(fs.readFileSync(path.join(CARPETA, 'bandeja.json'), 'utf8')).pid); } catch { /* no estaba andando */ }
      if (activo) sistema.lanzarBandeja?.(exe);
    }
    log(`Asistente: ícono al lado del reloj ${activo ? 'prendido' : 'apagado'}.`);
    return { bandeja: activo };
  }

  // Resumen de las impresoras de JustPrint del cliente (viene del ERP; se guarda un minuto).
  let resumen = null;
  async function obtenerResumen(forzar = false) {
    if (!forzar && resumen && Date.now() - resumen.en < 60000) return resumen.datos;
    try {
      const datos = await erp(leerConfig()).resumen();
      resumen = { en: Date.now(), datos };
      return datos;
    } catch (e) {
      const m = e.estado === 404 ? 'El sistema de JustPrint todavía no tiene esta pantalla actualizada. Probá de nuevo más tarde.' : mensajeAmable(e);
      throw Object.assign(new Error(m), { codigo: e.estado === 401 ? 400 : 502 });
    }
  }
  let revisando = null;
  function revisar() {
    if (!revisando) {
      revisando = monitorear(leerConfig(), { forzar: true, fetchFn }).catch((e) => log(`Revisar: ${e.message}`)).finally(() => { revisando = null; resumen = null; });
    }
    return { revisando: true };
  }
  async function whatsapp({ texto }) {
    const t = String(texto ?? '').trim().slice(0, 800);
    if (!t) throw Object.assign(new Error('Falta el mensaje.'), { codigo: 400 });
    const num = String((await obtenerResumen()).whatsapp ?? '').replace(/\D/g, '');
    if (!num) throw new Error('No tenemos el WhatsApp de JustPrint.');
    sistema.abrirUrl(`https://wa.me/${num}?text=${encodeURIComponent(t)}`);
    return { ok: true };
  }

  async function desactivar() {
    if (!windows) throw new Error('Solo en Windows o Mac.');
    if (sistema.esAdmin()) (sistema.desinstalarTarea ?? desinstalarTarea)(); else await sistema.ejecutarElevado('desinstalar');
    sistema.fijarArranque?.(false);
    log('Asistente: toma automática desactivada.');
    return { ok: !sistema.tareaInstalada() };
  }

  async function tomarAhora() {
    const cfg = leerConfig();
    const r = await tomar(cfg, { forzar: true, fetchFn });
    return { resultados: (r.resultados ?? []).map(({ serie, ip, estado, motivo }) => ({ serie, ip, estado, motivo })), faltan: (r.faltan ?? []).map(({ serie, marca, modelo }) => ({ serie, marca, modelo })), encontradas: r.equipos?.length ?? 0 };
  }

  async function diagnostico({ ip }) {
    if (!esIpv4(String(ip ?? ''))) throw Object.assign(new Error('Escribí una IP como 192.168.1.50'), { codigo: 400 });
    const cfg = leerConfig();
    const e = await leerEquipo(ip, { ...cfg.snmp, perfiles: combinarPerfiles(cfg.perfiles) });
    if (!e) return { responde: false };
    const st = await leerEstadoEquipo(ip, cfg.snmp).catch(() => ({}));
    return { responde: true, marca: e.marca, modelo: e.modelo, serie: e.serie, negro: e.negro, color: e.color, total: e.total, es_color: e.es_color, insumos: st.insumos ?? [], errores: st.errores ?? [], mensaje: st.mensaje ?? null };
  }

  function agregarIp({ ip }) {
    const v = String(ip ?? '').trim();
    if (!esIpv4(v)) throw Object.assign(new Error('Escribí una IP como 192.168.1.50'), { codigo: 400 });
    const cfg = leerConfig(); if (!cfg.ips.includes(v)) cfg.ips = [...cfg.ips, v]; guardarConfig(cfg);
    return { ips: cfg.ips };
  }

  function quitarIp({ ip }) { const cfg = leerConfig(); cfg.ips = cfg.ips.filter((x) => x !== ip); guardarConfig(cfg); return { ips: cfg.ips }; }

  const RUTAS = {
    'GET /api/estado': () => estadoGeneral(),
    'GET /api/buscar': () => busqueda ?? { listo: true, sin_empezar: true },
    'POST /api/buscar': () => buscar(),
    'POST /api/conectar': conectar,
    'POST /api/activar': activar,
    'POST /api/desactivar': desactivar,
    'POST /api/tomar': tomarAhora,
    'POST /api/monitorear': async () => { const eq = await monitorear(leerConfig(), { forzar: true, fetchFn }); return { leidas: eq?.length ?? 0 }; },
    'POST /api/diagnostico': diagnostico,
    'POST /api/ip': agregarIp,
    'POST /api/ip/quitar': quitarIp,
    'POST /api/consola': () => { sistema.abrirMenuConsola(); return { ok: true }; },
    'POST /api/carpeta': () => { sistema.abrirCarpeta(); return { ok: true }; },
    'POST /api/latido': () => ({ ok: true }),
    'GET /api/resumen': () => obtenerResumen(),
    'GET /api/revisar': () => ({ revisando: Boolean(revisando) }),
    'POST /api/revisar': revisar,
    'POST /api/whatsapp': whatsapp,
    'POST /api/abrir': ({ vista, ancho, alto, x, y }) => {
      const v = /^[a-z-]{1,20}$/.test(String(vista)) ? String(vista) : '';
      const n = (k) => (Number.isFinite(Number(k)) ? Number(k) : undefined);
      sistema.abrirVentana(`${url}${v ? `#${v}` : ''}`, v === 'mini' ? { ancho: n(ancho) ?? 410, alto: n(alto) ?? 680, x: n(x), y: n(y), perfil: 'justprint-contadores-mini' } : {});
      return { ok: true };
    },
    'POST /api/bandeja': ({ activa }) => fijarIcono(Boolean(activa)),
    'POST /api/bandeja/ocultar': () => { const r = fijarIcono(false); if (bandeja) setTimeout(salir, 500); return r; },
    'POST /api/cerrar': () => { if (!bandeja) setTimeout(salir, 200); return { ok: true }; }, // con el ícono, el programa sigue
  };

  const ESCRIBEN = new Set(['/api/conectar', '/api/tomar', '/api/monitorear', '/api/revisar', '/api/ip', '/api/ip/quitar', '/api/bandeja', '/api/bandeja/ocultar']);
  const servidor = http.createServer(async (req, res) => {
    const enviar = (codigo, cuerpo, tipo = 'application/json; charset=utf-8') => {
      res.writeHead(codigo, { 'content-type': tipo, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
      res.end(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo));
    };
    // Solo desde esta PC y con la dirección exacta (evita que una página web de afuera hable con el agente).
    const { port } = servidor.address();
    if (req.headers.host !== `127.0.0.1:${port}`) return enviar(403, { error: 'Prohibido' });
    const [, clave, ...resto] = (req.url ?? '').split('?')[0].split('/');
    if (clave !== secreto) return enviar(404, { error: 'No existe' });
    ultimoLatido = Date.now();
    const ruta = `/${resto.join('/')}`;
    if (req.method === 'GET' && (ruta === '/' || ruta === '')) return enviar(200, html, 'text/html; charset=utf-8');
    const fn = RUTAS[`${req.method} ${ruta}`];
    if (!fn) return enviar(404, { error: 'No existe' });
    if (req.method === 'POST' && !/^application\/json/.test(req.headers['content-type'] ?? '')) return enviar(415, { error: 'Formato inválido' });
    let cuerpo = {};
    if (req.method === 'POST') {
      let datos = ''; for await (const c of req) { datos += c; if (datos.length > 100000) return enviar(413, { error: 'Muy grande' }); }
      try { cuerpo = datos ? JSON.parse(datos) : {}; } catch { return enviar(400, { error: 'Formato inválido' }); }
    }
    try {
      // Si la carpeta quedó a nombre de un administrador (agente viejo instalado así), se pide permiso antes de escribir.
      if (ESCRIBEN.has(ruta) && windows && !puedeEscribir()) await sistema.ejecutarElevado('permisos');
      enviar(200, await fn(cuerpo));
    } catch (e) {
      log(`Asistente: ${ruta}: ${e.message}`);
      enviar(e.codigo ?? 500, { error: mensajeAmable(e) });
    }
  });

  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${servidor.address().port}/${secreto}/`;
  try { fs.mkdirSync(CARPETA, { recursive: true }); fs.writeFileSync(ARCHIVO_VENTANA(), JSON.stringify({ url, pid: process.pid })); } catch { /* sin permisos: no pasa nada */ }

  let reloj = null;
  function cerrar() { clearInterval(reloj); servidor.close(); try { if (JSON.parse(fs.readFileSync(ARCHIVO_VENTANA(), 'utf8')).pid === process.pid) fs.rmSync(ARCHIVO_VENTANA()); } catch { /* ya no está */ } }
  function salir() { cerrar(); alSalir(); }
  // La ventana avisa cada 5 segundos que sigue abierta; si pasan 3 minutos sin noticias (Edge frena los relojes de una
  // ventana minimizada hasta 1 por minuto), se cerró y el programa termina solo.
  if (salirSinLatido) { reloj = setInterval(() => { if (Date.now() - ultimoLatido > 180000 && !(busqueda && !busqueda.listo)) salir(); }, 5000); reloj.unref?.(); }
  // Instalaciones anteriores a la 1.7.2 arrancaban el ícono con el .exe de consola (ventana negra y aviso de Windows
  // al iniciar sesión): se corrige solo al abrir esta versión.
  if (!bandeja && windows && process.platform === 'win32' && leerConfig().bandeja !== false) {
    const exe = leerMarcaTarea()?.ejecutable; if (exe) try { sistema.fijarArranque?.(true, exe); } catch { /* sigue igual */ }
  }
  if (abrir) sistema.abrirVentana(url);
  log(`Asistente abierto en ${url.replace(secreto, '…')}`);
  return { url, cerrar };
}

/** Si ya hay una ventana del asistente abierta, la vuelve a mostrar en vez de abrir otra. */
export async function asistenteYaAbierto(sistema = escritorio) {
  try {
    const { url } = JSON.parse(fs.readFileSync(ARCHIVO_VENTANA(), 'utf8'));
    const r = await fetch(`${url}api/estado`, { signal: AbortSignal.timeout(1500) });
    if (!r.ok || (await r.json()).version !== VERSION) return false; // si quedó abierta una versión vieja, se abre la nueva
    sistema.abrirVentana(url); return true;
  } catch { return false; }
}
