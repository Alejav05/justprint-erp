// JustPrint ERP — pantalla. Sin librerías: todo se arma con nodos del DOM (nunca con innerHTML sobre datos).
import { crearCobranzas } from './cobranzas.js';
import { crearConfiguracion } from './configuracion.js';
import { crearContratos } from './contratos.js';
import { crearCrm } from './crm.js';
import { crearContadores } from './contadores.js';
import { crearMonitoreo } from './monitoreo.js';
import { crearCotizador } from './cotizador.js';
import { crearPanelCliente } from './cliente_panel.js';
import { crearCostos } from './costos.js';
import { crearEquiposNegocio } from './equipos_negocio.js';
import { crearDocumentos } from './documentos.js';
import { crearRemitos } from './remitos.js';
import { crearPortalAdmin } from './portal_admin.js';
import { crearColumnas } from './graficos.js';
import { crearBuscador } from './buscador.js';
import { crearDe, esFicha, menuDe, ubicar } from './menu.js';
const raiz = document.getElementById('app');
const estado = { me: null, filtros: {} };
/** Filtros de un listado: se conservan al entrar a una ficha y volver. */
const recordar = (clave, inicial) => (estado.filtros[clave] ??= { ...inicial });

/* ---------- utilidades ---------- */
const TAGS_SVG = new Set(['svg', 'path', 'rect', 'g', 'text', 'line', 'title', 'circle', 'polygon']);
function agregar(el, hijos) {
  for (const c of hijos.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
}
function h(tag, attrs, ...hijos) {
  const el = TAGS_SVG.has(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  agregar(el, hijos);
  return el;
}
/** Cajón lateral para formularios y detalles. `cuerpo(cerrar)` devuelve el contenido. */
function cajonLateral(titulo, cuerpo) {
  const previo = document.activeElement; const velo = h('div', { class: 'cajon-velo' }); const el = h('aside', { class: 'cajon', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo });
  const cerrar = () => { velo.remove(); el.remove(); document.removeEventListener('keydown', tecla); document.body.style.overflow = ''; previo?.focus?.(); };
  const tecla = (ev) => { if (ev.key === 'Escape') cerrar(); };
  velo.addEventListener('click', cerrar); document.addEventListener('keydown', tecla); document.body.style.overflow = 'hidden';
  el.append(h('div', { class: 'cajon-cab' }, h('h2', null, titulo), h('button', { class: 'cajon-cerrar', type: 'button', 'aria-label': 'Cerrar', onclick: cerrar }, h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d: 'M6 6l12 12M18 6L6 18' })))), h('div', { class: 'cajon-cuerpo' }, cuerpo(cerrar)));
  document.body.append(velo, el); el.querySelector('input,select,textarea,button.btn')?.focus(); return cerrar;
}

/** Aviso breve que se va solo. */
const toast = (t) => { document.querySelector('.aviso-flotante')?.remove(); const el = h('div', { class: 'aviso-flotante', role: 'status' }, t); document.body.append(el); setTimeout(() => el.remove(), 2600); };

const vaciar = (el) => { while (el.firstChild) el.firstChild.remove(); return el; };
const usd = (n) => `USD ${Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 0 })}`;
const usd2 = (n) => `USD ${Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const monto = (n, moneda) => (moneda === 'ARS' ? '$ ' : 'USD ') + Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fecha = (iso) => { const m = String(iso ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : '—'; };
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const mesCorto = (p) => MESES[Number(p.slice(5, 7)) - 1];
const puede = (clave) => estado.me?.permisos.includes(clave);
const chip = (texto, tipo = 'mudo') => h('span', { class: `chip chip-${tipo}` }, texto);
const ESTADO_CLIENTE = { activo: ['Activo', 'ok'], prospecto: ['Prospecto', 'info'], inactivo: ['Inactivo', 'mudo'] };
const chipEstado = (e) => chip(...(ESTADO_CLIENTE[e] ?? [e, 'mudo']));

async function api(ruta, { metodo = 'GET', cuerpo } = {}) {
  const r = await fetch(ruta, {
    method: metodo, credentials: 'same-origin',
    headers: cuerpo ? { 'Content-Type': 'application/json' } : undefined, body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  if (r.status === 401 && ruta !== '/api/auth/login') { estado.me = null; mostrarIngreso(); throw new Error('sesion'); }
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(datos.error ?? 'error'); e.estado = r.status; e.datos = datos; throw e; }
  return datos;
}

const ICONOS = {
  inicio: 'M3 11l9-8 9 8M5 10v10h14V10',
  clientes: 'M16 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M9.5 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM21 20v-2a4 4 0 0 0-3-3.9M16 3.1a3.5 3.5 0 0 1 0 6.8',
  hunting: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 12h.01',
  contratos: 'M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h6',
  servicio: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  tickets: 'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z',
  contadores: 'M4 18a8 8 0 1 1 16 0M12 18l4-6M12 18h.01',
  monitoreo: 'M3 12h4l3-8 4 16 3-8h4',
  cotizador: 'M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01',
  equipos: 'M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z',
  remitos: 'M6 3h9l4 4v14H6zM14 3v5h5M9 14l2 2 4-4',
  insumos: 'M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  facturacion: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  costos: 'M3 6h18M3 12h18M3 18h12M19 15v6M16 18h6',
  'ajustes-ipc': 'M4 18l5-6 4 3 7-9M15 6h5v5',
  flota: 'M3 17h18M5 17V9l7-4 7 4v8M9 17v-5h6v5',
  cobranzas: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v10M15 9.5c-.6-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2s1.2 1.7 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.5-.5-3-1.5',
  conformidades: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.3 6.8 19.1l1-5.8L3.5 9.2l5.9-.9zM9.5 12.2l1.7 1.7 3.3-3.4',
  usuarios: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  configuracion: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4',
  auditoria: 'M9 12l2 2 4-4M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  notificaciones: 'M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0',
  alertas: 'M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
};
Object.assign(ICONOS, {
  buscar: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  noche: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z',
  ventas: ICONOS.hunting, reportes: ICONOS.servicio, servicio: ICONOS.tickets,
});
const icono = (n) => h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d: ICONOS[n] }));

const VERSION_CLIENTE = '2026.12.23.1'; // debe coincidir con src/version.js (hay una prueba que lo controla)
const PRONTO = {};

/* ---------- ingreso ---------- */
function logo(extra) {
  const img = h('img', { src: '/img/logo-blanco.png', alt: 'JustPrint' });
  const texto = h('span', null, 'Just', h('b', null, 'Print'));
  const caja = h('div', { class: `marca ${extra ?? ''}` }, texto);
  img.addEventListener('load', () => { vaciar(caja); caja.append(img); });
  return caja;
}

/** El logo de la app cambia con el estilo: oscuro en Claro, blanco en Noche. */
const logoTema = () => h('a', { class: 'marca', href: '#/inicio' }, h('img', { class: 'de-claro', src: '/img/logo-oscuro.png', alt: 'JustPrint' }), h('img', { class: 'de-noche', src: '/img/logo-blanco.png', alt: 'JustPrint' }));

function mostrarIngreso() {
  const error = h('div', { class: 'error oculto', role: 'alert' });
  const email = h('input', { id: 'email', type: 'email', autocomplete: 'username', required: true });
  const clave = h('input', { id: 'clave', type: 'password', autocomplete: 'current-password', required: true });
  const boton = h('button', { class: 'btn btn-principal', type: 'submit', style: 'width:100%' }, 'Ingresar');
  const form = h('form', {
    onsubmit: async (ev) => {
      ev.preventDefault();
      error.classList.add('oculto'); boton.disabled = true;
      try {
        await api('/api/auth/login', { metodo: 'POST', cuerpo: { email: email.value, password: clave.value } });
        estado.me = await api('/api/me');
        iniciar();
      } catch (e) {
        error.textContent = e.estado === 429 || e.datos?.error === 'cuenta_bloqueada'
          ? 'Demasiados intentos. Esperá unos minutos y probá de nuevo.' : 'Email o contraseña incorrectos.';
        error.classList.remove('oculto'); boton.disabled = false; clave.value = '';
      }
    },
  }, h('h2', null, 'Ingresá a tu cuenta'), error,
  h('div', { class: 'campo' }, h('label', { for: 'email' }, 'Email'), email),
  h('div', { class: 'campo' }, h('label', { for: 'clave' }, 'Contraseña'), clave), boton);
  vaciar(raiz).append(h('div', { class: 'ingreso' },
    h('div', { class: 'ingreso-marca' }, logo(),
      h('div', null, h('div', { class: 'lema', id: 'lema' }, 'En cada página, ', h('span', null, 'en cada proyecto')),
        h('p', null, 'Clientes, contratos, servicio técnico, facturación y cobranzas, con cada área viendo lo suyo.')),
      h('div', { class: 'apoyo', id: 'empresa' }, 'Europa Haus S.A.S.')),
    h('div', { class: 'ingreso-form' }, form)));
  email.focus();
  api('/api/publico').then((p) => { const l = document.getElementById('lema'); if (l && p.slogan) { vaciar(l); l.append(p.slogan); } const e = document.getElementById('empresa'); if (e && p.empresa) e.textContent = p.empresa; }).catch(() => {});
}

/* ---------- estructura ---------- */
let contenedor;
let menuActual = [];
const iniciales = (n) => String(n ?? '').split(/\s+/).filter((x) => /^\p{L}/u.test(x)).slice(0, 2).map((x) => x[0].toUpperCase()).join('');

/** Claro y Noche. Se recuerda en este navegador; tema.js lo aplica antes de pintar la próxima vez. */
function interruptorNoche() {
  const esNoche = () => document.documentElement.dataset.tema === 'noche';
  const boton = h('button', { type: 'button', class: 'noche', role: 'switch', 'aria-checked': String(esNoche()), onclick: () => {
    const pasar = !esNoche();
    transicion(() => { if (pasar) document.documentElement.dataset.tema = 'noche'; else delete document.documentElement.dataset.tema; boton.setAttribute('aria-checked', String(pasar)); }, 'tema');
    try { localStorage.setItem('jp_tema', pasar ? 'noche' : 'claro'); } catch { /* sin almacenamiento: dura hasta cerrar */ }
  } }, icono('noche'), h('span', null, 'Noche'), h('i', { 'aria-hidden': 'true' }));
  return boton;
}

/** Botón Crear: junta en un solo lugar todo lo que esa persona puede cargar. */
function botonCrear() {
  const opciones = crearDe(estado.me); if (!opciones.length) return null;
  const lista = h('div', { class: 'crear-lista oculto', id: 'crear-lista' }, opciones.map((o) => h('a', { href: `#/${o.ruta}` }, icono(o.icono), o.texto)));
  const boton = h('button', { type: 'button', class: 'btn btn-principal', 'aria-expanded': 'false', 'aria-controls': 'crear-lista' }, h('span', { 'aria-hidden': 'true' }, '+'), h('span', { class: 'crear-texto' }, 'Crear'));
  const caja = h('div', { class: 'crear' }, boton, lista);
  const mostrar = (si) => { lista.classList.toggle('oculto', !si); boton.setAttribute('aria-expanded', String(si)); if (si) lista.querySelector('a').focus(); };
  boton.addEventListener('click', () => mostrar(lista.classList.contains('oculto')));
  caja.addEventListener('click', (ev) => { if (ev.target.closest('a')) mostrar(false); });
  caja.addEventListener('focusout', (ev) => { if (ev.relatedTarget && !caja.contains(ev.relatedTarget)) mostrar(false); });
  caja.addEventListener('keydown', (ev) => {
    const items = [...lista.children]; const i = items.indexOf(document.activeElement);
    if (ev.key === 'Escape') { mostrar(false); boton.focus(); }
    else if (i >= 0 && ['ArrowDown', 'ArrowUp'].includes(ev.key)) { ev.preventDefault(); items[(i + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
  });
  estado.cerrarCrear = (ev) => { if (!caja.contains(ev.target)) mostrar(false); };
  return caja;
}
document.addEventListener('pointerdown', (ev) => estado.cerrarCrear?.(ev));

function armarEstructura() {
  const lateral = h('aside', { class: 'lateral', id: 'lateral' });
  const velo = h('div', { class: 'velo oculto' });
  const cerrarMenu = () => { lateral.classList.remove('abierto'); velo.classList.add('oculto'); };
  velo.addEventListener('click', cerrarMenu);
  lateral.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') cerrarMenu(); });
  menuActual = menuDe(estado.me);
  const menu = h('nav', { class: 'menu', 'aria-label': 'Principal' }, h('span', { class: 'menu-fondo', 'aria-hidden': 'true' }),
    menuActual.map((g) => h('a', { href: `#/${g.pantallas[0].ruta}`, 'data-grupo': g.clave, onclick: cerrarMenu }, icono(g.clave), g.texto)));
  const versionPie = h('span', { class: 'version' }, `Versión ${VERSION_CLIENTE}`);
  api('/api/salud').then((r) => { if (r.version && r.version !== VERSION_CLIENTE) { vaciar(versionPie).append(h('a', { href: '#', onclick: (ev) => { ev.preventDefault(); location.reload(); }, style: 'color:inherit;text-decoration:underline' }, `Hay una versión nueva (${r.version}): recargar`)); } else if (r.version) versionPie.textContent = `Versión ${r.version}`; }).catch(() => {});
  lateral.append(logoTema(), menu, h('div', { class: 'lateral-pie' }, interruptorNoche(),
    h('div', { class: 'persona' }, h('span', { class: 'avatar', 'aria-hidden': 'true' }, iniciales(estado.me.nombre)),
      h('div', null, h('b', null, estado.me.nombre), h('span', { class: 'apoyo' }, [...new Set(estado.me.areas.map((a) => a.area))].join(' · ') || estado.me.rol))),
    h('div', { class: 'pie-fila' }, versionPie, h('button', { type: 'button', class: 'salir', onclick: async () => { await api('/api/auth/logout', { metodo: 'POST' }).catch(() => {}); estado.me = null; mostrarIngreso(); } }, 'Salir'))));
  contenedor = h('main', { class: 'contenido', id: 'contenido', tabindex: '-1' });
  const barra = h('header', { class: 'barra' },
    h('button', { type: 'button', class: 'abrir-menu', 'aria-label': 'Abrir menú', onclick: () => { lateral.classList.add('abierto'); velo.classList.remove('oculto'); lateral.querySelector('a').focus(); } }, h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d: 'M4 7h16M4 12h16M4 17h16' }))),
    logoTema(),
    h('button', { type: 'button', class: 'abrir-buscador', 'aria-label': 'Buscar', onclick: () => buscador.abrir() }, icono('buscar'), h('span', null, 'Buscar cliente, serie, ticket…'), h('kbd', null, /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K')),
    h('span', { class: 'barra-fin' }, botonCrear(), h('a', { href: '#/notificaciones', class: 'campana', 'aria-label': 'Notificaciones' }, icono('notificaciones'), h('span', { class: 'insignia oculto' }))));
  vaciar(raiz).append(h('div', { class: 'estructura' }, lateral, h('div', { class: 'principal' }, barra, contenedor)), velo);
  actualizarInsignia(); clearInterval(estado.timerInsignia); estado.timerInsignia = setInterval(actualizarInsignia, 60000);
}

/** Marca la entrada del menú y desliza el fondo hasta ahí. */
function marcarMenu(grupo) {
  const fondo = document.querySelector('.menu-fondo'); if (!fondo) return;
  let activo = null;
  document.querySelectorAll('.menu a').forEach((a) => { const si = a.dataset.grupo === grupo; a.classList.toggle('activo', si); if (si) { a.setAttribute('aria-current', 'page'); activo = a; } else a.removeAttribute('aria-current'); });
  fondo.style.opacity = activo ? '1' : '0';
  if (activo) { fondo.style.height = `${activo.offsetHeight}px`; fondo.style.transform = `translateY(${activo.offsetTop}px)`; }
}

/** Pestañas con las pantallas de una misma entrada del menú. */
function pantallasDelGrupo(lugar, param) {
  const g = lugar && menuActual.find((x) => x.clave === lugar.grupo);
  if (!g || g.pantallas.length < 2 || esFicha(param)) return null;
  return h('nav', { class: 'secciones', 'aria-label': g.texto }, g.pantallas.map((p) => h('a', { href: `#/${p.ruta}`, 'aria-current': p.ruta === lugar.pantalla ? 'page' : null }, p.texto)));
}

/* ---------- transiciones ---------- */
const calma = window.matchMedia('(prefers-reduced-motion: reduce)');
/** Cambia la pantalla con un fundido. Si el navegador no lo soporta, o la persona pidió menos movimiento, cambia de una. */
function transicion(cambiar, tipo = 'pantalla') {
  if (!document.startViewTransition || calma.matches || document.hidden) { cambiar(); return; }
  document.documentElement.dataset.mueve = tipo;
  const v = document.startViewTransition(cambiar);
  v.ready.catch(() => {}); v.updateCallbackDone.catch(() => {});
  v.finished.catch(() => {}).then(() => { if (document.documentElement.dataset.mueve === tipo) delete document.documentElement.dataset.mueve; });
}
// Elemento compartido: el nombre de la fila que se toca viaja hasta el título de la ficha.
let origen = null;
document.addEventListener('click', (ev) => { origen = ev.target.closest?.('tr.fila')?.querySelector('.nombre-cliente') ?? null; }, true);

async function actualizarInsignia() {
  if (!estado.me) return;
  try { const { sin_leer: n } = await api('/api/notificaciones/contador'); document.querySelectorAll('.insignia').forEach((el) => { el.textContent = n > 99 ? '99+' : String(n); el.classList.toggle('oculto', !n); }); } catch { /* sin conexión: queda como estaba */ }
}

/* ---------- vistas ---------- */
const cargando = () => h('div', { class: 'vacio' }, 'Cargando…');
const falla = (msg = 'No se pudo cargar esta pantalla.') => h('div', { class: 'vacio' }, h('b', null, 'Algo salió mal'), msg);
const encabezado = (titulo, sub, acciones) => h('div', { class: 'encabezado' }, h('div', null, h('h1', null, titulo), sub && h('p', null, sub)), acciones);

const columna = crearColumnas({ h, vaciar });

function grafico(serieCompleta) {
  const movil = window.innerWidth < 600;
  const serie = movil ? serieCompleta.slice(-6) : serieCompleta;
  const W = movil ? 380 : 560; const H = movil ? 230 : 240; const m = { i: 44, d: 8, s: 10, b: 28 };
  const max = Math.max(1, ...serie.flatMap((s) => [s.facturado, s.cobrado, s.sin_comprobante]));
  const paso = (() => { const crudo = max / 4; const pot = 10 ** Math.floor(Math.log10(crudo)); return [1, 2, 2.5, 5, 10].map((f) => f * pot).find((v) => v >= crudo); })();
  const tope = paso * 4;
  const ancho = (W - m.i - m.d) / serie.length;
  const y = (v) => m.s + (H - m.s - m.b) * (1 - v / tope);
  const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Facturado y cobrado por mes' });
  for (let k = 0; k <= 4; k += 1) {
    const v = paso * k;
    svg.append(h('line', { x1: m.i, x2: W - m.d, y1: y(v), y2: y(v), stroke: 'var(--linea)', 'stroke-width': 1 }),
      h('text', { x: m.i - 8, y: y(v) + 4, 'text-anchor': 'end', 'font-size': movil ? 12 : 11, fill: 'var(--gris)' }, v >= 1000 ? `${v / 1000}k` : v));
  }
  serie.forEach((s, i) => {
    const x0 = m.i + i * ancho; const bw = Math.min(14, ancho / 3.2); const cx = x0 + ancho / 2;
    const barras = [[s.facturado, 'var(--serie-1)', 'Facturado'], [s.cobrado, 'var(--serie-2)', 'Cobrado']];
    if (s.sin_comprobante) barras.push([s.sin_comprobante, 'var(--serie-n)', 'Sin comprobante']);
    const total = barras.length * bw + (barras.length - 1) * 2;
    svg.append(columna({ zona: { x: x0, y: m.s, width: ancho, height: H - m.s - m.b }, orden: i, titulo: nombreMes(s.periodo), filas: barras.map(([v, color, nombre]) => [nombre, usd(v), color]),
      barras: barras.map(([v, color], j) => h('rect', { x: cx - total / 2 + j * (bw + 2), y: y(v), width: bw, height: Math.max(0, (H - m.s - m.b) * (v / tope)), rx: 3, fill: color })) }));
    svg.append(h('text', { x: cx, y: H - 9, 'text-anchor': 'middle', 'font-size': movil ? 13 : 11.5, fill: 'var(--gris)' }, mesCorto(s.periodo)));
  });
  return svg;
}


/* ---------- mi día (técnico) ---------- */
/** Google Maps con la ruta desde donde esté el técnico hasta la dirección (abre la app de mapas en el celular). */
const urlMapa = (...partes) => { const d = partes.filter(Boolean).join(', '); return d ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${d}, Argentina`)}` : null; };
const hora = (s) => (s ? new Date(`${String(s).replace(' ', 'T')}Z`).toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' }) : null);
function tarjetaVisita(t) {
  const mapa = urlMapa(t.domicilio, t.localidad);
  return h('div', { class: 'tarjeta visita' },
    h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px' }, t.visita_en && h('b', { class: 'hora' }, hora(t.visita_en)), h('span', { class: 'apoyo' }, t.numero),
      t.prioridad !== 'normal' && chip(t.prioridad, PRIORIDAD[t.prioridad]), chipSla(t.sla)),
    h('div', { class: 'nombre-cliente' }, t.cliente), h('div', { class: 'apoyo' }, [t.sede, t.equipo].filter(Boolean).join(' · ')),
    t.domicilio && h('div', null, h('a', { href: mapa, target: '_blank', rel: 'noopener' }, t.domicilio)),
    t.indicaciones && h('div', { class: 'apoyo' }, `Acceso: ${t.indicaciones}`),
    h('p', { style: 'margin:8px 0' }, t.asunto),
    h('div', { class: 'acciones' }, mapa && h('a', { class: 'btn', href: mapa, target: '_blank', rel: 'noopener' }, 'Cómo llegar'), h('a', { class: 'btn btn-principal', href: `#/tickets/${t.id}/cierre` }, 'Cerrar ticket'), h('a', { class: 'btn', href: `#/tickets/${t.id}` }, 'Ver detalle')));
}

async function vistaMiDia(destino) {
  const r = await api('/api/mi-dia');
  const nombre = estado.me.nombre.split(' ')[0];
  const dia = new Date(`${r.fecha}T12:00:00`).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
  const kpi = (rotulo, valor, clase) => h('div', { class: `tarjeta kpi ${clase ?? ''}` }, h('div', { class: 'rotulo' }, rotulo), h('div', { class: 'valor' }, String(valor)));
  const seccion = (titulo, lista, vacio) => (!lista.length && !vacio ? null : [h('h2', { style: 'margin:20px 0 8px' }, titulo), lista.length ? lista.map(tarjetaVisita) : vacio && h('div', { class: 'tarjeta vacio' }, vacio)]);
  agregar(destino, [encabezado(`Hola, ${nombre}`, dia),
    h('div', { class: 'rejilla kpis' }, kpi('Visitas de hoy', r.visitas_hoy.length), kpi('SLA vencido', r.vencidos, r.vencidos ? 'alerta' : ''), kpi('Cerrados hoy', r.cerrados_hoy)),
    seccion('Visitas de hoy', r.visitas_hoy, 'No tenés visitas agendadas para hoy.'),
    r.atrasadas.length ? seccion('Visitas atrasadas', r.atrasadas) : null,
    seccion('Pendientes sin fecha de visita', r.pendientes, r.visitas_hoy.length || r.atrasadas.length ? null : 'No tenés tickets pendientes. Buen trabajo.'),
    h('div', { style: 'margin-top:20px' }, bloqueSla(r.kpi, 'Tu SLA de resolución'))]);
}



/* ---------- notificaciones y alertas ---------- */
async function vistaNotificaciones(destino) {
  const r = await api('/api/notificaciones');
  const abrirItem = async (n) => { if (!n.leida) await api('/api/notificaciones/leer', { metodo: 'POST', cuerpo: { ids: [n.id] } }).catch(() => {}); actualizarInsignia(); if (n.destino) location.hash = n.destino; else navegar(); };
  agregar(destino, [encabezado('Notificaciones', r.sin_leer ? `${r.sin_leer} sin leer` : 'Estás al día', r.sin_leer > 0 && h('div', { class: 'acciones' }, h('button', { class: 'btn', type: 'button', onclick: async () => { await api('/api/notificaciones/leer', { metodo: 'POST', cuerpo: {} }); actualizarInsignia(); navegar(); } }, 'Marcar todas como leídas'))),
    r.items.length ? h('div', { class: 'tarjeta', style: 'padding:6px 8px' }, h('ul', { class: 'lista' }, r.items.map((n) => h('li', { class: 'fila', tabindex: '0', style: 'display:block;cursor:pointer', onclick: () => abrirItem(n), onkeydown: (ev) => { if (ev.key === 'Enter') abrirItem(n); } },
      h('div', { style: 'display:flex;justify-content:space-between;gap:8px' }, h('b', null, n.leida ? n.titulo : ['● ', n.titulo]), h('span', { class: 'apoyo' }, cuando(n.creada))), h('div', { class: 'apoyo' }, n.cuerpo))))) : h('div', { class: 'tarjeta vacio' }, h('b', null, 'No hay notificaciones'), 'Cuando pase algo que requiera tu atención, aparece acá.')]);
}

const RESPONSABLES = { sla_por_vencer: ['tecnico'], sla_vencido: ['tecnico'], factura_vencida: ['comercial'], contrato_por_vencer: ['comercial'] };
const ROTULO_CANAL = { sistema: 'En el sistema', mail: 'Por mail', whatsapp: 'Por WhatsApp' };
const ROTULO_RESP = { tecnico: 'El técnico asignado', comercial: 'El comercial responsable' };

function tarjetaRegla(r, datos) {
  const f = { activa: r.activa, umbral: r.umbral, canales: [...r.canales], roles: [...r.destinatarios.roles], responsables: [...r.destinatarios.responsables], usuarios: [...r.destinatarios.usuarios], frecuencia: r.frecuencia_horas, asunto: r.plantilla_asunto, cuerpo: r.plantilla_cuerpo };
  const msg = h('div', { class: 'oculto', role: 'status' });
  const caja = (rotulo, activo, alCambiar, off = false, nota = null) => { const i = h('input', { type: 'checkbox', checked: activo, disabled: off, style: 'width:auto;min-height:0', onchange: (ev) => alCambiar(ev.target.checked) }); return h('label', { style: 'display:inline-flex;gap:6px;align-items:center;margin-right:14px' + (off ? ';opacity:.55' : '') }, i, rotulo, nota && h('span', { class: 'apoyo' }, `(${nota})`)); };
  const alternar = (lista, v) => (on) => { const i = lista.indexOf(v); if (on && i < 0) lista.push(v); if (!on && i >= 0) lista.splice(i, 1); };
  const umbral = r.unidad ? h('input', { type: 'number', min: 0, value: f.umbral ?? '', style: 'max-width:110px', 'aria-label': 'Umbral', oninput: (ev) => { f.umbral = ev.target.value === '' ? null : Number(ev.target.value); } }) : null;
  const frec = h('input', { type: 'number', min: 1, value: f.frecuencia, style: 'max-width:110px', 'aria-label': 'Frecuencia', oninput: (ev) => { f.frecuencia = Number(ev.target.value); } });
  const asunto = h('input', { value: f.asunto, maxlength: 200, 'aria-label': 'Asunto', oninput: (ev) => { f.asunto = ev.target.value; } });
  const cuerpo = h('textarea', { rows: 3, maxlength: 2000, 'aria-label': 'Mensaje', oninput: (ev) => { f.cuerpo = ev.target.value; } }, f.cuerpo);
  const usuarios = h('select', { multiple: true, size: 4, 'aria-label': 'Personas', onchange: (ev) => { f.usuarios = [...ev.target.selectedOptions].map((o) => Number(o.value)); } }, datos.usuarios.map((u) => h('option', { value: u.id, selected: f.usuarios.includes(u.id) }, u.nombre)));
  const guardado = (ok) => { msg.className = ok ? 'ok-caja' : 'error'; msg.textContent = ok === true ? 'Guardado.' : ''; if (ok !== true) msg.classList.add('oculto'); };
  const restaurar = async (ev) => { if (!window.confirm('¿Volver esta alerta a los valores de fábrica?')) return; const d = r.de_fabrica; Object.assign(f, { umbral: d.umbral, canales: [...d.canales], roles: [...d.destinatarios.roles], responsables: [...d.destinatarios.responsables], usuarios: [...d.destinatarios.usuarios], frecuencia: d.frecuencia_horas, asunto: d.plantilla_asunto, cuerpo: d.plantilla_cuerpo }); await guardar(ev, true); navegar(); };
  const guardar = async (ev, silencioso = false) => {
    ev.target.disabled = true;
    try {
      await api(`/api/alertas/reglas/${r.clave}`, { metodo: 'PUT', cuerpo: { activa: f.activa, umbral: r.unidad ? f.umbral : null, canales: f.canales, destinatarios: { roles: f.roles, responsables: f.responsables, usuarios: f.usuarios }, frecuencia_horas: f.frecuencia, plantilla_asunto: f.asunto, plantilla_cuerpo: f.cuerpo } });
      if (!silencioso) guardado(true);
    } catch (e) { if (e.message === 'sesion') return; msg.className = 'error'; msg.textContent = e.datos?.error === 'variables_desconocidas' ? `El texto usa variables que no existen: ${e.datos.variables.map((v) => `{${v}}`).join(', ')}.` : e.datos?.error === 'falta_umbral' ? 'Falta el umbral.' : 'No se pudo guardar. Revisá los datos.'; }
    ev.target.disabled = false;
  };
  const sinConfig = (c) => (!datos.canales[c] && !f.canales.includes(c) ? 'sin configurar' : null);
  return h('div', { class: 'tarjeta', style: 'margin-bottom:16px' },
    h('div', { style: 'display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:flex-start' }, h('div', null, h('h2', { style: 'margin:0' }, r.nombre), h('div', { class: 'apoyo' }, r.descripcion)),
      caja('Activa', f.activa, (v) => { f.activa = v; })),
    h('div', { class: 'dos-col', style: 'margin:12px 0' }, r.unidad && h('div', { class: 'campo' }, h('label', null, `Avisar cuando… (${r.unidad})`), umbral), h('div', { class: 'campo' }, h('label', null, 'No repetir el mismo aviso antes de (horas)'), frec)),
    h('div', { class: 'campo' }, h('label', null, 'Cómo avisar'), h('div', null, ['sistema', 'mail', 'whatsapp'].map((c) => caja(ROTULO_CANAL[c], f.canales.includes(c), alternar(f.canales, c), !datos.canales[c] && !f.canales.includes(c), sinConfig(c))))),
    h('div', { class: 'campo' }, h('label', null, 'A quién avisar'), h('div', null, datos.roles.map((ro) => caja(ro.descripcion || ro.nombre, f.roles.includes(ro.nombre), alternar(f.roles, ro.nombre))),
      (RESPONSABLES[r.clave] ?? []).map((x) => caja(ROTULO_RESP[x], f.responsables.includes(x), alternar(f.responsables, x))))),
    h('details', null, h('summary', null, 'Además, a estas personas'), usuarios, h('div', { class: 'apoyo' }, 'Mantené Ctrl (o Cmd) para elegir varias.')),
    h('details', { style: 'margin-top:8px' }, h('summary', null, 'Texto del aviso'), h('div', { class: 'campo' }, h('label', null, 'Asunto'), asunto), h('div', { class: 'campo' }, h('label', null, 'Mensaje'), cuerpo),
      h('div', { class: 'apoyo' }, 'Se completa con los datos del momento. Variables: ', r.variables.map((v) => `{${v}}`).join(' · '))),
    h('div', { class: 'acciones', style: 'margin-top:12px;align-items:center' }, h('button', { class: 'btn btn-principal', type: 'button', onclick: (ev) => guardar(ev) }, 'Guardar'), h('button', { class: 'btn', type: 'button', onclick: restaurar }, 'Valores de fábrica'), msg));
}

async function vistaAlertas(destino) {
  const datos = await api('/api/alertas/reglas');
  const resultado = h('div', { class: 'oculto' });
  const probar = (canal) => async (ev) => { ev.target.disabled = true; resultado.className = 'tarjeta'; resultado.textContent = 'Enviando prueba…';
    try { await api('/api/alertas/prueba', { metodo: 'POST', cuerpo: { canal } }); resultado.textContent = `Listo: te mandamos una prueba por ${canal === 'mail' ? 'mail' : 'WhatsApp'}.`; }
    catch (e) { resultado.textContent = { canal_no_configurado: 'Ese canal todavía no está configurado en el servidor.', sin_email: 'Tu usuario no tiene email.', sin_telefono: 'Tu usuario no tiene teléfono cargado (se carga en Usuarios).', fallo_envio: `El proveedor rechazó el envío${e.datos?.detalle ? `: ${e.datos.detalle}` : ''}.` }[e.datos?.error] ?? 'No se pudo enviar la prueba.'; }
    ev.target.disabled = false; };
  const ejecutar = async (ev) => { ev.target.disabled = true; resultado.className = 'tarjeta'; resultado.textContent = 'Evaluando las reglas…';
    try { const r = await api('/api/alertas/ejecutar', { metodo: 'POST', cuerpo: {} }); actualizarInsignia(); cargarHist(); resultado.textContent = `Se generaron ${r.eventos} aviso${r.eventos === 1 ? '' : 's'} (sistema ${r.envios.sistema}, mail ${r.envios.mail}, WhatsApp ${r.envios.whatsapp})${r.errores ? ` · ${r.errores} envío${r.errores === 1 ? '' : 's'} con error` : ''}.`; } catch { resultado.textContent = 'No se pudo ejecutar.'; }
    ev.target.disabled = false; };
  const estadoCanal = (c, rotulo, ayuda) => h('div', { class: 'tarjeta' }, h('div', { style: 'display:flex;justify-content:space-between;gap:8px;align-items:center' }, h('b', null, rotulo), datos.canales[c] ? chip('Configurado', 'ok') : chip('Sin configurar', 'aviso')),
    datos.canales[c] ? h('div', { style: 'margin-top:8px' }, h('button', { class: 'btn', type: 'button', onclick: probar(c) }, 'Enviarme una prueba')) : h('p', { class: 'apoyo' }, ayuda));
  const hist = h('div');
  const cargarHist = async () => { const r = await api('/api/alertas/historial'); vaciar(hist).append(r.items.length ? h('table', { class: 'tarjetas' }, h('thead', null, h('tr', null, ['Cuándo', 'Aviso', 'Salió por'].map((t) => h('th', null, t)))),
    h('tbody', null, r.items.map((e) => h('tr', null, h('td', { 'data-rotulo': 'Cuándo' }, cuando(e.disparada_en)), h('td', { 'data-rotulo': 'Aviso' }, h('b', null, e.titulo), h('div', { class: 'apoyo' }, e.cuerpo)),
      h('td', { 'data-rotulo': 'Salió por' }, e.envios.map((x) => `${ROTULO_CANAL[x.canal]}: ${x.enviados}${x.fallidos ? ` (${x.fallidos} con error)` : ''}`).join(' · ')))))) : h('p', { class: 'apoyo' }, 'Todavía no se disparó ningún aviso.')); };
  agregar(destino, [encabezado('Alertas', 'Qué avisar, a quién y por dónde. Los textos se completan con los datos del momento.', h('div', { class: 'acciones' }, h('button', { class: 'btn', type: 'button', onclick: ejecutar }, 'Evaluar ahora'))),
    h('div', { class: 'rejilla dos-iguales' }, estadoCanal('mail', 'Mail', 'Faltan las variables SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS y MAIL_FROM en el servidor (los datos de la casilla que te da Hostinger).'),
      estadoCanal('whatsapp', 'WhatsApp', 'Hace falta una cuenta de WhatsApp Business (API de Meta): variables WHATSAPP_API_TOKEN y WHATSAPP_PHONE_ID, y cada persona con su teléfono cargado en Usuarios.')),
    resultado, h('div', { style: 'height:16px' }), datos.reglas.map((r) => tarjetaRegla(r, datos)),
    h('div', { class: 'tarjeta' }, h('h2', null, 'Últimos avisos'), hist)]);
  await cargarHist();
}

/* ---------- usuarios (alta y edición) ---------- */
const AREAS_SISTEMA = ['Dirección', 'Comercial', 'Atención', 'Técnica', 'Finanzas'];
const ROTULO_ALCANCE = { propio: 'Lo propio', equipo: 'Su equipo', todo: 'Todo' };
async function vistaUsuarios(destino) {
  const r = await api('/api/usuarios');
  agregar(destino, [encabezado('Usuarios', 'Quién accede al sistema y con qué rol', h('div', { class: 'acciones' }, h('a', { class: 'btn btn-principal', href: '#/usuarios/nuevo' }, '+ Nuevo usuario'))),
    h('div', { class: 'tarjeta', style: 'padding:6px 8px' }, h('table', { class: 'tarjetas' },
      h('thead', null, h('tr', null, ['Nombre', 'Email', 'Rol', 'Áreas', 'Estado'].map((t) => h('th', null, t)))),
      h('tbody', null, r.usuarios.map((u) => h('tr', filaClic(() => { location.hash = `#/usuarios/${u.id}`; }),
        h('td', { 'data-rotulo': 'Nombre' }, h('span', { class: 'nombre-cliente' }, u.nombre), u.telefono && h('div', { class: 'apoyo' }, u.telefono)), h('td', { 'data-rotulo': 'Email' }, u.email),
        h('td', { 'data-rotulo': 'Rol' }, chip(u.rol, 'info')),
        h('td', { 'data-rotulo': 'Áreas' }, (u.areas ?? []).map((a) => `${a.area}${a.funcion === 'lider' ? ' (líder)' : ''}`).join(', ') || '—'),
        h('td', { 'data-rotulo': 'Estado' }, u.activo ? chip('Activo', 'ok') : chip('Inactivo', 'mudo'))))))) ]);
}

async function vistaUsuario(destino, id) {
  const [{ usuarios }, { roles }] = await Promise.all([api('/api/usuarios'), api('/api/roles')]);
  const u = id === 'nuevo' ? null : usuarios.find((x) => x.id === Number(id));
  if (id !== 'nuevo' && !u) { destino.append(h('div', { class: 'tarjeta vacio' }, h('b', null, 'No encontramos ese usuario'), h('a', { href: '#/usuarios' }, 'Volver'))); return; }
  const nombre = h('input', { required: true, maxlength: 120, value: u?.nombre ?? '' }); const email = h('input', { type: 'email', required: true, maxlength: 160, value: u?.email ?? '', disabled: Boolean(u) });
  const tel = h('input', { maxlength: 30, placeholder: '+54 9 11 …', value: u?.telefono ?? '' }); const pass = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'Mínimo 10 caracteres' });
  const rol = h('select', { 'aria-label': 'Rol' }, roles.map((x) => h('option', { value: x.nombre, selected: x.nombre === u?.rol }, `${x.nombre} — ${x.descripcion ?? ''}`)));
  const activo = h('input', { type: 'checkbox', checked: u ? u.activo : true, style: 'width:auto;min-height:0' });
  const filas = AREAS_SISTEMA.map((a) => { const act = u?.areas.find((x) => x.area === a);
    const on = h('input', { type: 'checkbox', checked: Boolean(act), style: 'width:auto;min-height:0' });
    const fun = h('select', { 'aria-label': `Función en ${a}` }, ['miembro', 'lider'].map((v) => h('option', { value: v, selected: act?.funcion === v }, v === 'lider' ? 'Líder' : 'Miembro')));
    const alc = h('select', { 'aria-label': `Alcance en ${a}` }, ['propio', 'equipo', 'todo'].map((v) => h('option', { value: v, selected: act?.alcance === v }, ROTULO_ALCANCE[v])));
    return { a, on, fun, alc, el: h('div', { style: 'display:grid;grid-template-columns:auto 1fr 1fr 1fr;gap:8px;align-items:center;margin-bottom:6px' }, on, h('span', null, a), fun, alc) }; });
  const areas = () => filas.filter((f) => f.on.checked).map((f) => ({ area: f.a, funcion: f.fun.value, alcance: f.alc.value }));
  const ERR = { email_en_uso: 'Ese email ya está en uso.', contrasena_debil: 'La contraseña es débil: usá al menos 10 caracteres.', no_podes_desactivarte: 'No podés desactivarte a vos mismo.', rol_invalido: 'Rol inválido.' };
  Object.assign(ERRORES, ERR);
  const form = formularioEnLinea({ titulo: u ? 'Datos' : 'Nuevo usuario', campos: [campoF('Nombre', nombre, ''), campoF('Email', email, ''), campoF('Teléfono (para avisos por WhatsApp)', tel, ''), campoF('Rol (define qué puede hacer)', rol, ''),
    h('div', { class: 'campo' }, h('label', null, 'Áreas (definen qué datos ve)'), ...filas.map((f) => f.el)), u ? h('label', null, activo, ' Usuario activo') : campoF('Contraseña inicial', pass, '')], boton: u ? 'Guardar cambios' : 'Crear usuario',
    enviar: () => (u
      ? api(`/api/usuarios/${u.id}`, { metodo: 'PATCH', cuerpo: { nombre: nombre.value, telefono: tel.value.trim() || null, rol: rol.value, activo: activo.checked, areas: areas() } })
      : api('/api/usuarios', { metodo: 'POST', cuerpo: { nombre: nombre.value, email: email.value, ...(tel.value.trim() ? { telefono: tel.value.trim() } : {}), password: pass.value, rol: rol.value, areas: areas() } })),
    alExito: () => { location.hash = '#/usuarios'; } });
  const nueva = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'Nueva contraseña' }); const aviso = h('div', { class: 'oculto' });
  agregar(destino, [h('a', { href: '#/usuarios', class: 'apoyo' }, '← Usuarios'), encabezado(u ? u.nombre : 'Nuevo usuario', u?.email), form,
    u && h('div', { class: 'tarjeta', style: 'margin-top:16px' }, h('h2', null, 'Restablecer contraseña'), aviso, nueva, h('div', { class: 'acciones', style: 'margin-top:8px' }, h('button', { class: 'btn', type: 'button', onclick: async () => {
      try { await api(`/api/usuarios/${u.id}/password`, { metodo: 'POST', cuerpo: { password: nueva.value } }); aviso.className = 'ok-caja'; aviso.textContent = 'Contraseña cambiada. Se cerraron sus sesiones abiertas.'; nueva.value = ''; }
      catch (e) { aviso.className = 'error'; aviso.textContent = ERR[e.datos?.error] ?? 'No se pudo cambiar.'; } } }, 'Cambiar contraseña')))]);
}

/* ---------- tableros por área ---------- */
const kpiTarjeta = (rotulo, valor, nota, clase, href) => h(href ? 'a' : 'div', { class: `tarjeta kpi ${clase ?? ''}`, href, style: href ? 'text-decoration:none;color:inherit' : null }, h('div', { class: 'rotulo' }, rotulo), h('div', { class: 'valor' }, valor), nota && h('div', { class: 'nota' }, nota));
const listaTickets = (items, vacio) => (items.length ? h('ul', { class: 'lista' }, items.map((k) => h('li', null,
  h('div', null, h('a', { href: `#/tickets/${k.id}` }, h('b', null, `${k.numero} · ${k.cliente}`)), h('div', { class: 'apoyo' }, k.asunto, k.tecnico ? ` · ${k.tecnico}` : '')),
  h('span', null, k.prioridad !== 'normal' && chip(k.prioridad, PRIORIDAD[k.prioridad]), ' ', chipSla(k.sla))))) : h('div', { class: 'vacio' }, vacio));


async function vistaEquipoTecnico(destino) {
  const [t, sinAsignar, porVencer, mio] = await Promise.all([api('/api/tableros/servicio'), api('/api/tickets?asignado=sin&estado=activos&limite=6'), api('/api/tickets?vencidos=true&limite=6'), api('/api/mi-dia').catch(() => null)]);
  const lista = (r, vacio) => (r.items.length ? h('ul', { class: 'lista' }, r.items.map((k) => h('li', null, h('div', null, h('a', { href: `#/tickets/${k.id}` }, h('b', null, `${k.numero} · ${k.nombre_comercial || k.cliente}`)), h('div', { class: 'apoyo' }, k.asunto, k.tecnico ? ` · ${k.tecnico}` : '')),
    h('span', null, k.prioridad !== 'normal' && chip(k.prioridad, PRIORIDAD[k.prioridad]), ' ', chipSla(k.sla))))) : h('div', { class: 'vacio' }, vacio));
  agregar(destino, [encabezado(`Hola, ${estado.me.nombre.split(' ')[0]}`, 'Equipo técnico · horas hábiles', h('div', { class: 'acciones' }, mio && h('a', { class: 'btn', href: '#/mi-dia' }, `Mi día (${mio.visitas_hoy.length} visita${mio.visitas_hoy.length === 1 ? '' : 's'})`), h('a', { class: 'btn', href: '#/servicio' }, 'Tablero completo'))),
    h('div', { class: 'rejilla kpis' }, kpiTarjeta('Tickets abiertos', String(t.abiertos), t.antiguedad_media_horas != null ? `${t.antiguedad_media_horas} h de antigüedad media` : null, '', '#/tickets'), kpiTarjeta('Sin asignar', String(t.sin_asignar), null, t.sin_asignar ? 'alerta' : ''),
      kpiTarjeta('SLA vencido', String(t.vencidos), null, t.vencidos ? 'alerta' : ''), kpiTarjeta('Urgentes', String(t.por_prioridad.urgente ?? 0), `${t.por_prioridad.alta ?? 0} de prioridad alta`, (t.por_prioridad.urgente ?? 0) ? 'alerta' : '')),
    h('div', { class: 'tarjeta', style: 'padding:6px 8px;margin-bottom:16px' }, h('p', { class: 'etiqueta', style: 'padding:8px 8px 0' }, 'Cada técnico este mes'),
      h('table', { class: 'tarjetas' }, h('thead', null, h('tr', null, ['Técnico', 'Abiertos', 'Vencidos', 'Resueltos', 'Tiempo medio', '% en SLA'].map((x, k) => h('th', { class: k ? 'num' : '' }, x)))),
        h('tbody', null, t.tecnicos.map((x) => h('tr', null, h('td', { 'data-rotulo': 'Técnico' }, h('span', { class: 'nombre-cliente' }, x.nombre)), h('td', { class: 'num', 'data-rotulo': 'Abiertos' }, x.abiertos),
          h('td', { class: 'num', 'data-rotulo': 'Vencidos' }, x.vencidos ? chip(String(x.vencidos), 'malo') : '0'), h('td', { class: 'num', 'data-rotulo': 'Resueltos' }, x.resueltos_mes),
          h('td', { class: 'num', 'data-rotulo': 'Tiempo medio' }, x.horas_medias == null ? '—' : `${x.horas_medias} h`), h('td', { class: 'num', 'data-rotulo': '% en SLA' }, x.pct_sla == null ? '—' : `${x.pct_sla}%${x.muestra_chica ? ' *' : ''}`))))),
      h('p', { class: 'apoyo', style: 'padding:0 8px' }, '* menos de 5 tickets resueltos: dato poco representativo.')),
    h('div', { class: 'rejilla dos-iguales' }, h('div', { class: 'tarjeta' }, h('p', { class: 'etiqueta' }, 'Para asignar'), lista(sinAsignar, 'No hay tickets sin asignar.')),
      h('div', { class: 'tarjeta' }, h('p', { class: 'etiqueta' }, 'SLA vencido'), lista(porVencer, 'Ningún ticket vencido.'))),
    t.reincidencia.length > 0 && h('div', { class: 'tarjeta', style: 'margin-top:16px' }, h('p', { class: 'etiqueta' }, 'Equipos con fallas repetidas (30 días)'),
      h('ul', { class: 'lista' }, t.reincidencia.map((e) => h('li', null, h('a', { href: `#/equipos/${e.id}` }, h('b', null, `${e.modelo} · ${e.numero_serie}`)), chip(`${e.tickets} tickets`, 'aviso'))))),
    h('div', { style: 'margin-top:16px' }, bloqueSla(t.sla, 'SLA de resolución del equipo'))]);
}

async function vistaAtencion(destino) {
  const t = await api('/api/tableros/atencion');
  agregar(destino, [encabezado(`Hola, ${estado.me.nombre.split(' ')[0]}`, 'Atención al cliente · lo que hay que mover hoy',
    puede('tickets.crear') && h('div', { class: 'acciones' }, h('a', { class: 'btn btn-principal', href: '#/tickets/nuevo' }, '+ Nuevo ticket'))),
  h('div', { class: 'rejilla kpis' }, kpiTarjeta('Tickets abiertos', String(t.abiertos), `${t.nuevos_hoy} nuevos hoy`, '', '#/tickets'),
    kpiTarjeta('Sin asignar', String(t.sin_asignar_total), null, t.sin_asignar_total ? 'alerta' : ''), kpiTarjeta('SLA vencido', String(t.vencidos), null, t.vencidos ? 'alerta' : ''),
    kpiTarjeta('Esperando al cliente', String(t.esperando_cliente_total))),
  h('div', { class: 'rejilla dos-iguales' },
    h('div', { class: 'tarjeta' }, h('p', { class: 'etiqueta' }, 'Para asignar'), listaTickets(t.sin_asignar, 'No hay tickets sin asignar.')),
    h('div', { class: 'tarjeta' }, h('p', { class: 'etiqueta' }, 'Por vencer o vencidos'), listaTickets(t.por_vencer, 'Nada en riesgo de SLA.'))),
  h('div', { class: 'rejilla dos-iguales', style: 'margin-top:16px' },
    h('div', { class: 'tarjeta' }, h('p', { class: 'etiqueta' }, 'Esperando respuesta del cliente'), listaTickets(t.esperando_cliente, 'Ninguno por ahora.')),
    h('div', { class: 'tarjeta' }, h('p', { class: 'etiqueta' }, 'Insumos'),
      t.insumos.agotados || t.insumos.bajos ? h('div', null, t.insumos.agotados ? h('div', { class: 'alerta-item malo' }, `${t.insumos.agotados} sin stock`, h('a', { href: '#/insumos' }, 'Ver')) : null,
        t.insumos.bajos ? h('div', { class: 'alerta-item aviso' }, `${t.insumos.bajos} bajo el mínimo`, h('a', { href: '#/insumos' }, 'Ver')) : null) : h('div', { class: 'vacio' }, 'Stock en orden.'))),
  h('div', { style: 'margin-top:16px' }, bloqueSla(t.sla))]);
}

async function vistaComercial(destino) {
  const t = await api('/api/tableros/comercial');
  const hunting = await crm.resumenHunting();
  const esc = puede('cobranzas.escaladas') && !puede('cobranzas.gestionar') ? await api('/api/cobranzas/semaforo').catch(() => null) : null;
  const lista = (items, fila, vacio) => (items.length ? h('ul', { class: 'lista' }, items.map(fila)) : h('div', { class: 'vacio' }, vacio));
  const enlace = (c) => h('a', { href: `#/clientes/${c.cliente_id}` }, h('b', null, c.cliente));
  agregar(destino, [encabezado(`Hola, ${estado.me.nombre.split(' ')[0]}`, `Tu cartera · valores en USD netos, sin IVA`, puede('clientes.editar') && h('div', { class: 'acciones' }, h('a', { class: 'btn', href: '#/clientes' }, 'Ver clientes'))),
    esc && esc.items.length > 0 && h('a', { class: 'alerta-item aviso', href: '#/cobranzas' }, `Cobranzas te pasó ${esc.items.length} factura${esc.items.length === 1 ? '' : 's'} para que gestiones el cobro (${usd(esc.resumen.total_usd)})`, h('span', null, 'Ver')),
    h('div', { class: 'rejilla kpis' }, kpiTarjeta('Clientes en cartera', String(t.clientes.total), `${t.clientes.activo} activos · ${t.clientes.inactivo} inactivos`), kpiTarjeta('Abono mensual', usd(t.abono_mensual), `${t.contratos_vigentes} contratos vigentes`),
      kpiTarjeta('Por cobrar', usd(t.por_cobrar.usd), null, t.por_cobrar.usd > 0 ? 'alerta' : ''), t.sin_responsable != null ? kpiTarjeta('Sin responsable', String(t.sin_responsable), null, t.sin_responsable ? 'alerta' : '') : kpiTarjeta('Contratos por vencer', String(t.por_vencer.length))),
    h('div', { class: 'rejilla dos-iguales' },
      h('div', { class: 'tarjeta' }, h('p', { class: 'etiqueta' }, 'Contratos que vencen en 3 meses'), lista(t.por_vencer, (c) => h('li', null, h('div', null, enlace(c), h('div', { class: 'apoyo' }, c.contrato)), chip(`Vence ${fecha(c.vence)}`, c.vence < new Date().toISOString().slice(0, 10) ? 'malo' : 'aviso')), 'No hay vencimientos cerca.')),
      h('div', { class: 'tarjeta' }, h('p', { class: 'etiqueta' }, 'Clientes con deuda'), lista(t.por_cobrar.clientes, (c) => h('li', null, h('div', null, enlace(c), h('div', { class: 'apoyo' }, `${c.max_dias} día${c.max_dias === 1 ? '' : 's'} la más vieja`)), h('b', null, usd(c.usd))), 'Nadie debe nada.'))),
    h('div', { class: 'rejilla dos-iguales', style: 'margin-top:16px' },
      h('div', { class: 'tarjeta' }, h('p', { class: 'etiqueta' }, 'Con tickets abiertos (antes de llamar)'), lista(t.con_tickets, (c) => h('li', null, enlace(c), chip(`${c.tickets} ticket${c.tickets > 1 ? 's' : ''}`, 'aviso')), 'Ningún cliente tiene tickets abiertos.')),
      puede('leads.ver') ? hunting : h('div')),
    t.equipo && h('div', { class: 'tarjeta', style: 'margin-top:16px' }, h('p', { class: 'etiqueta' }, 'Equipo comercial'),
      h('table', null, h('thead', null, h('tr', null, h('th', null, 'Comercial'), h('th', { class: 'num' }, 'Clientes'), h('th', { class: 'num' }, 'Abono USD'))),
        h('tbody', null, t.equipo.map((e) => h('tr', null, h('td', null, e.nombre), h('td', { class: 'num' }, e.clientes), h('td', { class: 'num' }, usd(e.abono_usd)))))))]);
}

async function vistaFinanzas(destino) {
  const periodo = mesAnterior();
  const [liq, cob, borr] = await Promise.all([api(`/api/facturacion/liquidacion?periodo=${periodo}`), api('/api/cobranzas/semaforo'), api('/api/facturas?estado=borrador')]);
  const listos = liq.filas.filter((f) => f.estado === 'completo' && !f.factura_id); const incompletos = liq.filas.filter((f) => f.estado === 'incompleto' && !f.factura_id);
  const usdListos = listos.filter((f) => !f.interno).reduce((s, f) => s + (f.neto_usd || 0), 0);
  agregar(destino, [encabezado(`Hola, ${estado.me.nombre.split(' ')[0]}`, `Facturación y cobranzas · liquidación de ${nombreMes(periodo)} · USD netos`, h('div', { class: 'acciones' }, h('a', { class: 'btn btn-principal', href: '#/facturacion/liquidacion' }, 'Ir a liquidar'))),
    h('div', { class: 'rejilla kpis' }, kpiTarjeta('Listos para facturar', String(listos.length), usd(usdListos), '', '#/facturacion/liquidacion'), kpiTarjeta('Faltan lecturas', String(incompletos.length), null, incompletos.length ? 'alerta' : '', '#/facturacion/liquidacion'),
      kpiTarjeta('Borradores por emitir', String(borr.total), null, borr.total ? 'alerta' : '', '#/facturacion/facturas'), kpiTarjeta('Por cobrar', usd(cob.resumen.total_usd), `${cob.resumen.rojo.n} muy vencida${cob.resumen.rojo.n === 1 ? '' : 's'} · ${cob.resumen.amarillo.n} vencida${cob.resumen.amarillo.n === 1 ? '' : 's'}`, cob.resumen.rojo.n > 0 ? 'alerta' : '', '#/cobranzas')),
    h('div', { class: 'rejilla dos-iguales' },
      h('div', { class: 'tarjeta' }, h('p', { class: 'etiqueta' }, 'Falta cargar contadores'), incompletos.length ? h('ul', { class: 'lista' }, incompletos.map((f) => h('li', null, h('div', null, h('b', null, f.cliente), h('div', { class: 'apoyo' }, f.contrato)), chip('Sin lectura', 'aviso')))) : h('div', { class: 'vacio' }, 'Todos los contratos tienen lecturas.')),
      h('div', { class: 'tarjeta' }, h('p', { class: 'etiqueta' }, 'Para reclamar primero'), cob.items.filter((x) => x.color !== 'verde').length ? h('ul', { class: 'lista' }, cob.items.filter((x) => x.color !== 'verde').slice(0, 6).map((x) => h('li', null, h('div', null, h('b', null, x.cliente), h('div', { class: 'apoyo' }, `${nombreMes(x.periodo)} · venció hace ${x.dias_vencida} día${x.dias_vencida === 1 ? '' : 's'}`)), h('span', null, chip(x.color === 'rojo' ? 'Muy vencida' : 'Vencida', x.color), ' ', h('b', null, usd(x.saldo_usd)))))) : h('div', { class: 'vacio' }, 'Nada vencido. Todo dentro del plazo.')))]);
}

async function vistaInicio(destino) {
  if (!puede('tableros.direccion')) {
    const areas = estado.me.areas.map((a) => a.area);
    if (areas.includes('Atención') && puede('tickets.crear')) { await vistaAtencion(destino); return; }
    if (estado.me.areas.some((a) => a.area === 'Técnica' && a.funcion === 'lider') && puede('tableros.servicio')) { await vistaEquipoTecnico(destino); return; }
    if (areas.includes('Técnica') && puede('tickets.atender')) { await vistaMiDia(destino); return; }
    if (areas.includes('Comercial') && puede('crm.gestionar')) { await vistaComercial(destino); return; }
    if (puede('facturas.emitir')) { await vistaFinanzas(destino); return; }
    if (puede('tickets.atender')) { await vistaMiDia(destino); return; }
  }
  if (!puede('tableros.direccion')) {
    destino.append(encabezado(`Hola, ${estado.me.nombre.split(' ')[0]}`, 'Tu tablero por área llega en las próximas etapas.'),
      h('div', { class: 'tarjeta' }, h('h2', null, 'Mientras tanto'), h('p', null, 'Ya podés consultar los clientes que te corresponden desde el menú de la izquierda.'),
        puede('clientes.ver') && h('a', { class: 'btn btn-principal', href: '#/clientes' }, 'Ver clientes')));
    return;
  }
  let alcance = 'facturan';
  try { if (localStorage.getItem('jp_alcance') === 'todos') alcance = 'todos'; } catch { /* sin almacenamiento */ }
  const t = await api(`/api/tableros/direccion?alcance=${alcance}`);
  const selector = h('div', { class: 'seg', role: 'group', 'aria-label': 'Qué cuentas incluir', style: 'margin:0' },
    [['facturan', 'Solo las que se facturan'], ['todos', 'Todas las cuentas']].map(([k, tx]) => h('button', { type: 'button', class: 'pill', 'aria-pressed': String(alcance === k),
      onclick: () => { try { localStorage.setItem('jp_alcance', k); } catch { /* sin almacenamiento */ } navegar(); } }, tx)));
  const mes = [...t.serie].reverse().find((s) => s.facturado > 0) ?? t.serie.at(-1);
  const kpi = (rotulo, valor, nota, clase) => h('div', { class: `tarjeta kpi ${clase ?? ''}` }, h('div', { class: 'rotulo' }, rotulo), h('div', { class: 'valor' }, valor), h('div', { class: 'nota' }, nota));
  destino.append(
    encabezado('Dirección', `Foto completa del negocio · valores en USD netos, sin IVA${t.alcance === 'todos' ? ' · incluye cuentas sin comprobante' : ''}${t.cotizacion ? ` · dólar BNA ${t.cotizacion.valor.toLocaleString('es-AR', { minimumFractionDigits: 2 })} (${fecha(t.cotizacion.fecha)})` : ''}`, selector),
    h('div', { class: 'rejilla kpis' },
      kpi('Abono mensual vigente', usd(t.abono_mensual), t.abono_no_facturable ? `+ ${usd(t.abono_no_facturable)} de cuentas no facturables` : `${t.contratos_vigentes} contratos vigentes`),
      kpi(`Facturado en ${mesCorto(mes.periodo)}`, usd(mes.facturado), `Cobrado de eso: ${usd(mes.cobrado)}`),
      kpi('Por cobrar', usd(t.por_cobrar.usd), `${t.por_cobrar.facturas} factura${t.por_cobrar.facturas === 1 ? '' : 's'} emitida${t.por_cobrar.facturas === 1 ? '' : 's'}`, t.por_cobrar.usd > 0 ? 'alerta' : ''),
      kpi('Clientes activos', String(t.clientes.activo), `${t.equipos.instalado} equipos instalados`)),
    h('div', { class: 'rejilla dos-iguales' },
      h('div', { class: 'tarjeta grafico' }, h('p', { class: 'etiqueta' }, `Facturado y cobrado, últimos ${window.innerWidth < 600 ? 6 : 12} meses`), grafico(t.serie),
        h('div', { class: 'leyenda' }, h('span', null, h('i', { style: 'background:var(--serie-1)' }), 'Facturado'), h('span', null, h('i', { style: 'background:var(--serie-2)' }), 'Cobrado'),
          t.serie.some((s) => s.sin_comprobante) && h('span', null, h('i', { style: 'background:var(--serie-n)' }), 'Cuentas sin comprobante (aparte)'))),
      h('div', { class: 'tarjeta' }, h('p', { class: 'etiqueta' }, 'Para atender'),
        t.alertas.length ? t.alertas.map((a) => h('div', { class: `alerta-item ${a.nivel}` }, a.texto, h('a', { href: a.destino }, 'Ver')))
          : h('div', { class: 'vacio' }, h('b', null, 'Todo en orden'), 'No hay nada pendiente.'))),
    bloqueSla(t.sla),
    h('div', { class: 'rejilla dos-iguales', style: 'margin-top:16px' },
      h('div', { class: 'tarjeta' }, h('p', { class: 'etiqueta' }, 'Clientes con más ingresos · 12 meses (USD neto)'),
        t.top_clientes.length ? h('ul', { class: 'lista' }, t.top_clientes.map((c) => h('li', { style: 'display:block' },
          h('div', { style: 'display:flex;justify-content:space-between' }, h('a', { href: `#/clientes/${c.cliente_id}` }, c.cliente), h('b', null, usd(c.usd))),
          h('div', { class: 'barrita' }, h('span', { style: `width:${Math.round((c.usd / t.top_clientes[0].usd) * 100)}%` }))))) : h('div', { class: 'vacio' }, 'Todavía no hay facturación.')),
      h('div', { class: 'tarjeta' }, h('p', { class: 'etiqueta' }, `Tickets abiertos (${t.tickets.abiertos})`),
        t.tickets.lista.length ? h('ul', { class: 'lista' }, t.tickets.lista.map((k) => h('li', null,
          h('div', null, h('b', null, `${k.numero} · ${k.cliente}`), h('div', { class: 'apoyo' }, k.asunto)), chip(k.prioridad, k.prioridad === 'urgente' ? 'malo' : k.prioridad === 'alta' ? 'aviso' : 'mudo'))))
          : h('div', { class: 'vacio' }, h('b', null, 'Sin tickets abiertos'), `${t.tickets.cerrados_30_dias} cerrados en los últimos 30 días.`))));
}

async function vistaClientes(destino) {
  const f = recordar('clientes', { q: '', estado: 'activo', pagina: 1 });
  const cuerpo = h('div');
  const buscar = h('input', { type: 'search', value: f.q, placeholder: 'Buscar por nombre o CUIT', 'aria-label': 'Buscar cliente' });
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Estado del cliente', style: 'margin:0' });
  const pintarSeg = () => vaciar(seg).append(...[['activo', 'Activos'], ['inactivo', 'Inactivos'], ['', 'Todos']].map(([k, t]) => h('button', { type: 'button', class: 'pill', 'aria-pressed': String(f.estado === k), onclick: () => { f.estado = k; f.pagina = 1; pintarSeg(); cargar(); } }, t)));
  pintarSeg();
  let tiempo;
  buscar.addEventListener('input', () => { clearTimeout(tiempo); tiempo = setTimeout(() => { f.q = buscar.value; f.pagina = 1; cargar(); }, 250); });

  async function cargar() {
    vaciar(cuerpo).append(cargando());
    try {
      const p = new URLSearchParams({ pagina: f.pagina, limite: 25 });
      if (f.q) p.set('q', f.q); if (f.estado) p.set('estado', f.estado);
      const r = await api(`/api/clientes?${p}`);
      const conAbono = puede('importes.ver');
      vaciar(cuerpo);
      if (!r.clientes.length) { cuerpo.append(h('div', { class: 'tarjeta vacio' }, h('b', null, 'No hay clientes para mostrar'), 'Probá con otra búsqueda o cambiá el filtro.')); return; }
      cuerpo.append(h('div', { class: 'tarjeta', style: 'padding:6px 8px' }, h('table', { class: 'tarjetas' },
        h('thead', null, h('tr', null, h('th', null, 'Cliente'), h('th', null, 'Estado'), h('th', null, 'Responsable'), conAbono && h('th', { class: 'num' }, 'Abono mensual'))),
        h('tbody', null, r.clientes.map((c) => h('tr', { class: 'fila', tabindex: '0', onclick: () => { location.hash = `#/clientes/${c.id}`; }, onkeydown: (e) => { if (e.key === 'Enter') location.hash = `#/clientes/${c.id}`; } },
          h('td', { 'data-rotulo': 'Cliente' }, h('div', { class: 'nombre-cliente' }, c.nombre_comercial || c.razon_social), c.nombre_comercial && h('div', { class: 'apoyo' }, c.razon_social)),
          h('td', { 'data-rotulo': 'Estado' }, chipEstado(c.estado)),
          h('td', { 'data-rotulo': 'Responsable' }, c.responsable ?? chip('Sin asignar', 'aviso')),
          conAbono && h('td', { class: 'num', 'data-rotulo': 'Abono mensual' }, c.abono_mensual_usd ? usd(c.abono_mensual_usd) : '—',
            c.abono_no_facturable_usd > 0 && h('div', { class: 'apoyo' }, `${usd(c.abono_no_facturable_usd)} no facturable`))))))));
      const paginas = Math.max(1, Math.ceil(r.total / r.limite));
      if (paginas > 1) {
        cuerpo.append(h('div', { class: 'paginacion' }, h('span', { class: 'apoyo' }, `${r.total} clientes · página ${r.pagina} de ${paginas}`),
          h('div', { style: 'display:flex;gap:8px' },
            h('button', { class: 'btn', disabled: r.pagina <= 1, onclick: () => { f.pagina -= 1; cargar(); } }, 'Anterior'),
            h('button', { class: 'btn', disabled: r.pagina >= paginas, onclick: () => { f.pagina += 1; cargar(); } }, 'Siguiente'))));
      }
    } catch (e) { if (e.message !== 'sesion') vaciar(cuerpo).append(falla()); }
  }
  const cumples = h('div');
  destino.append(encabezado('Clientes', 'Las cuentas que podés ver según tu área y alcance', puede('clientes.editar') && h('div', { class: 'acciones' }, h('a', { class: 'btn btn-principal', href: '#/clientes/nuevo' }, '+ Nuevo cliente'))),
    cumples, h('div', { class: 'herramientas' }, buscar), seg, cuerpo);
  crm.tarjetaCumples(14).then((t) => { if (t) { t.style.marginBottom = '16px'; cumples.append(t); } });
  await cargar();
}

const MOTIVO = { alta: 'Alta', ajuste_ipc: 'Ajuste por IPC', renegociacion: 'Renegociación', sin_facturar: 'Sin facturar', otro: 'Otro' };
function tarjetaContrato(c) {
  const vigente = (x) => !x.vigente_hasta;
  return h('div', { class: 'tarjeta' },
    h('div', { style: 'display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:12px' },
      h('div', null, h('h2', { style: 'margin:0' }, c.nombre), h('div', { class: 'apoyo' }, `Desde ${fecha(c.fecha_inicio)} · ${c.duracion_meses ? `${c.duracion_meses} meses` : 'sin fin de vigencia'} · en ${c.moneda === 'ARS' ? 'pesos' : 'dólares'}`)),
      chip(c.estado === 'vigente' ? 'Vigente' : c.estado, c.estado === 'vigente' ? 'ok' : 'mudo')),
    cob.plazoContrato(c),
    c.moneda === 'ARS' && c.estado === 'vigente' && c.condiciones?.length && proximoAjuste(c),
    puede('contratos.editar') && puede('importes.ver') && c.moneda === 'ARS' && c.estado === 'vigente' && c.condiciones?.length && panelAjuste(c),
    c.condiciones ? c.condiciones.map((x) => h('div', { class: `linea ${vigente(x) ? 'vigente' : ''}` },
      h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center' },
        h('b', null, monto(x.monto_mensual, c.moneda), ' / mes'), x.motivo !== 'sin_facturar' && chip(MOTIVO[x.motivo] ?? x.motivo, 'info'),
        !x.facturable && chip('No facturable', 'aviso'), x.ajuste_pct != null && chip(`${Number(x.ajuste_pct)}%`, 'mudo')),
      h('div', { class: 'apoyo' }, `${fecha(x.vigente_desde)} → ${x.vigente_hasta ? fecha(x.vigente_hasta) : 'hoy'}`),
      h('div', { class: 'apoyo' }, `Franquicia ${x.franquicia_negro} negro / ${x.franquicia_color} color · excedente ${Number(x.excedente_negro)} / ${Number(x.excedente_color)} por página`),
      x.monto_usd_referencia != null && h('div', { class: 'apoyo' }, `Referencia: ${usd2(x.monto_usd_referencia)}`),
      x.notas && h('div', { class: 'apoyo' }, x.notas))) : h('p', { class: 'apoyo' }, 'Las condiciones económicas no están disponibles para tu rol.'));
}


/** Mes de servicio desde el que toca el próximo ajuste según el acuerdo del contrato (AAAA-MM), o null si no tiene acuerdo. */
function mesProximoAjuste(c) {
  if (!c.ajuste_ipc_meses) return null;
  const ult = (c.condiciones ?? []).filter((x) => x.motivo === 'ajuste_ipc').map((x) => String(x.vigente_desde).slice(0, 7)).sort().at(-1);
  const ref = [c.ajuste_ipc_base, ult].filter(Boolean).sort().at(-1); if (!ref) return null;
  const t = Number(ref.slice(0, 4)) * 12 + Number(ref.slice(5, 7)) - 1 + c.ajuste_ipc_meses;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
const CADA = { 1: 'mensual', 3: 'trimestral', 6: 'semestral', 12: 'anual' };
const textoCada = (n) => CADA[n] ?? `cada ${n} meses`;

/** Cuándo toca revisar el precio de un contrato en pesos. Es un aviso: el ajuste lo confirma una persona. */
function proximoAjuste(c) {
  const e = mesProximoAjuste(c);
  if (!e) return h('div', { style: 'margin-bottom:12px' }, 'Ajuste por IPC: ', h('b', null, 'sin acuerdo cargado'), h('div', { class: 'apoyo' }, 'Cargá cada cuántos meses se ajusta y desde cuándo en "Editar datos".'));
  const vencido = `${e}-01` <= new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  return h('div', { style: 'margin-bottom:12px' }, `Ajuste ${textoCada(c.ajuste_ipc_meses)}: próximo en el servicio de `, h('b', null, nombreMes(e)), ' ', vencido ? chip('Toca revisarlo', 'aviso') : null,
    h('div', { class: 'apoyo' }, 'Se calcula con el IPC de los meses anteriores. El sistema propone y vos confirmás.'));
}

const sumarMesP = (p, n) => { const t = Number(p.slice(0, 4)) * 12 + Number(p.slice(5, 7)) - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
const chipFuenteIpc = (x) => (x.revisado ? chip(x.fuente === 'indec' ? 'INDEC · revisado' : 'Cargado a mano', 'ok') : chip('INDEC · sin revisar', 'aviso'));

/** Propuesta de ajuste de un contrato: IPC de los meses que cuentan, acumulado compuesto, precios hoy/nuevo. `recargar` vuelve a calcular. */
function bloqueAjuste(r, moneda, recargar, alAplicar) {
  const m4 = (n) => (moneda === 'ARS' ? '$ ' : 'USD ') + Number(n).toLocaleString('es-AR', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  const titulo = h('p', null, 'Servicio de ', h('b', null, nombreMes(r.desde)), `, ajuste ${textoCada(r.cada)}. Cuenta el IPC de ${r.meses.map(nombreMes).join(', ')}.`);
  if (!r.ok) {
    const aviso = h('div', { class: 'error oculto', role: 'alert' });
    const traer = h('button', { class: 'btn btn-principal', type: 'button' }, 'Traer del INDEC');
    traer.addEventListener('click', async () => { traer.disabled = true; aviso.classList.add('oculto'); try { await api('/api/ipc/importar', { metodo: 'POST' }); recargar(); } catch { aviso.textContent = 'No se pudo consultar el INDEC. Probá de nuevo más tarde o cargalo a mano.'; aviso.classList.remove('oculto'); traer.disabled = false; } });
    const inputs = r.faltan.map((p) => [p, h('input', { type: 'number', step: '0.1', 'aria-label': `IPC ${p}`, placeholder: '% del mes' })]);
    return h('div', { class: 'tarjeta' }, titulo, h('p', null, 'Todavía no están publicados estos meses: ', h('b', null, r.faltan.map(nombreMes).join(', ')), '.'), aviso, h('div', { class: 'acciones' }, traer),
      h('details', { style: 'margin-top:12px' }, h('summary', null, 'Cargar a mano'), inputs.map(([p, i]) => h('div', { class: 'dos-col', style: 'margin:8px 0' }, h('span', null, nombreMes(p)), i)),
        h('button', { class: 'btn', type: 'button', onclick: async () => { if (inputs.some(([, i]) => i.value === '')) return; for (const [p, i] of inputs) await api(`/api/ipc/${p}`, { metodo: 'PUT', cuerpo: { variacion: Number(i.value) } }); recargar(); } }, 'Guardar y calcular')));
  }
  const fila = (t, a, b) => h('tr', null, h('td', null, t), h('td', { class: 'num' }, a), h('td', { class: 'num' }, b));
  const err = h('div', { class: 'error oculto', role: 'alert' });
  const ok = h('button', { class: 'btn btn-principal', type: 'button' }, 'Confirmar y aplicar');
  ok.addEventListener('click', async () => { ok.disabled = true; err.classList.add('oculto'); try { await api(`/api/contratos/${r.contrato_id}/ajuste`, { metodo: 'POST', cuerpo: { desde: r.desde } }); alAplicar(); } catch (e) { err.textContent = e.datos?.error === 'periodo_facturado' ? 'Ese mes ya tiene factura. Anulala o elegí un mes posterior.' : 'No se pudo aplicar el ajuste.'; err.classList.remove('oculto'); ok.disabled = false; } });
  return h('div', { class: 'tarjeta' }, titulo,
    h('ul', { class: 'lista' }, r.ipc.map((x) => h('li', null, h('span', null, nombreMes(x.periodo)), h('span', null, `${x.variacion}% `, chipFuenteIpc(x))))),
    h('p', null, h('b', null, `Acumulado compuesto ${r.pct}%`), `. Rige desde ${fecha(r.vigente_desde)}.`),
    h('table', null, h('thead', null, h('tr', null, h('th', null, ''), h('th', { class: 'num' }, 'Hoy'), h('th', { class: 'num' }, 'Nuevo'))),
      h('tbody', null, fila('Abono mensual', monto(r.actual.monto_mensual, moneda), monto(r.nuevo.monto_mensual, moneda)), fila('Página negro', m4(r.actual.excedente_negro), m4(r.nuevo.excedente_negro)), fila('Página color', m4(r.actual.excedente_color), m4(r.nuevo.excedente_color)))),
    h('p', { class: 'apoyo' }, 'La franquicia no cambia. Los precios anteriores se conservan. Al confirmar, esos meses de IPC quedan como revisados.'), err, h('div', { class: 'acciones' }, ok));
}

/** Ajuste por IPC dentro de la ficha del contrato. */
function panelAjuste(c) {
  const caja = h('div', { class: 'no-imprimir', style: 'margin-bottom:12px' });
  if (!c.ajuste_ipc_meses) return caja;
  const zona = h('div');
  const calcular = async () => {
    vaciar(zona).append(cargando());
    const r = await api(`/api/contratos/${c.id}/ajuste`).catch((e) => e);
    if (r instanceof Error) { vaciar(zona).append(h('div', { class: 'error' }, r.datos?.error === 'ya_ajustado' ? `Ya hay precios desde ${fecha(r.datos.desde)} o posterior.` : r.datos?.error === 'periodo_facturado' ? `Ya hay una factura de ${nombreMes(r.datos.periodo)} o posterior: ese ajuste no se puede aplicar hacia atrás.` : 'No se pudo calcular el ajuste.')); return; }
    vaciar(zona).append(bloqueAjuste(r, c.moneda, calcular, () => navegar()));
  };
  const abrir = h('button', { class: 'btn', type: 'button' }, 'Revisar ajuste por IPC');
  abrir.addEventListener('click', () => { abrir.remove(); caja.append(zona); calcular(); });
  caja.append(abrir);
  return caja;
}

const ESTADO_AJUSTE = { futuro: ['Todavía no toca', 'mudo'], faltan_ipc: ['Faltan índices', 'aviso'], revisar: ['Revisar índices', 'aviso'], listo: ['Listo para confirmar', 'ok'], ya_ajustado: ['Ya ajustado', 'mudo'], sin_condiciones: ['Sin precios', 'malo'], periodo_facturado: ['Mes ya facturado', 'malo'], sin_acuerdo: ['Sin acuerdo', 'mudo'] };

/** Pantalla central de ajustes: trae el IPC al abrirla y muestra qué contratos tocan. */
async function vistaAjustesIpc(destino) {
  const zona = h('div');
  const traer = h('button', { class: 'btn', type: 'button' }, 'Traer del INDEC');
  const nota = h('div', { class: 'apoyo', role: 'status' });
  const cargar = async () => {
    vaciar(zona).append(cargando());
    const d = await api('/api/ajustes-ipc');
    const orden = [...d.items].sort((a, b) => String(a.desde).localeCompare(String(b.desde)));
    vaciar(zona).append(
      h('h2', { style: 'margin:20px 0 8px' }, 'Contratos con ajuste'),
      ...(d.items.length ? orden.map((x) => {
        const [t, tono] = ESTADO_AJUSTE[x.estado] ?? [x.estado, 'mudo']; const cuerpo = h('div');
        const det = h('details', null, h('summary', null, h('b', null, x.cliente), ' ', h('span', { class: 'apoyo' }, `${x.contrato} · ${textoCada(x.cada)}${x.desde ? ` · servicio ${nombreMes(x.desde)}` : ''} `), chip(t, tono)), cuerpo);
        const recalcular = async () => { vaciar(cuerpo).append(cargando()); const r = await api(`/api/contratos/${x.contrato_id}/ajuste`).catch(() => null); vaciar(cuerpo).append(r ? bloqueAjuste(r, 'ARS', recalcular, cargar) : h('div', { class: 'error' }, 'No se pudo calcular.'), h('a', { href: `#/contratos/${x.contrato_id}` }, 'Ver contrato')); };
        det.addEventListener('toggle', () => { if (det.open && !cuerpo.childNodes.length) recalcular(); });
        if (['listo', 'revisar'].includes(x.estado)) det.open = true;
        return h('div', { class: 'tarjeta' }, det);
      }) : [h('div', { class: 'tarjeta vacio' }, h('b', null, 'Ningún contrato en pesos tiene acuerdo de ajuste'), h('div', { class: 'apoyo' }, 'Se carga en cada contrato, en "Editar datos": cada cuántos meses y desde qué mes.'))]),
      h('h2', { style: 'margin:20px 0 8px' }, 'Histórico de IPC (INDEC, nivel general)'),
      d.indices.length ? h('div', { class: 'tarjeta', style: 'padding:6px 8px' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Mes'), h('th', { class: 'num' }, 'Variación'), h('th', { class: 'num' }, 'Últimos 3 meses'), h('th', { class: 'num' }, 'Últimos 12 meses'), h('th', null, 'Estado'), puede('contratos.editar') && h('th', null, ''))),
        h('tbody', null, d.indices.map((i, k) => {
          const acum = (n) => (d.indices.length - k >= n && d.indices.slice(k, k + n).every((_, j) => j === 0 || d.indices[k + j].periodo === sumarMesP(d.indices[k + j - 1].periodo, -1)) ? `${(d.indices.slice(k, k + n).reduce((f, x) => f * (1 + x.variacion / 100), 1) * 100 - 100).toFixed(1)}%` : '—');
          const inp = h('input', { type: 'number', step: '0.1', value: i.variacion, 'aria-label': `IPC ${i.periodo}`, style: 'width:90px' });
          return h('tr', null, h('td', null, nombreMes(i.periodo)), h('td', { class: 'num' }, `${i.variacion}%`), h('td', { class: 'num' }, acum(3)), h('td', { class: 'num' }, acum(12)), h('td', null, chipFuenteIpc(i)),
            puede('contratos.editar') && h('td', null, i.revisado ? null : h('button', { class: 'btn', type: 'button', onclick: async () => { await api(`/api/ipc/${i.periodo}/revisar`, { metodo: 'POST' }); cargar(); } }, 'Marcar revisado'), ' ',
              h('details', { style: 'display:inline-block' }, h('summary', null, 'Corregir'), inp, h('button', { class: 'btn', type: 'button', onclick: async () => { await api(`/api/ipc/${i.periodo}`, { metodo: 'PUT', cuerpo: { variacion: Number(inp.value) } }); cargar(); } }, 'Guardar'))));
        })))) : h('div', { class: 'tarjeta vacio' }, 'Todavía no hay índices cargados. Tocá "Traer del INDEC".'));
  };
  const importar = async (silencioso) => {
    traer.disabled = true; nota.textContent = 'Consultando al INDEC…';
    try { const r = await api('/api/ipc/importar', { metodo: 'POST' }); nota.textContent = r.agregados || r.actualizados ? `Se trajeron ${r.agregados} índice${r.agregados === 1 ? '' : 's'} nuevo${r.agregados === 1 ? '' : 's'}${r.actualizados ? ` y se actualizaron ${r.actualizados}` : ''}. Último publicado: ${r.ultimo ? nombreMes(r.ultimo) : '—'}.` : `Ya estás al día. Último publicado: ${r.ultimo ? nombreMes(r.ultimo) : '—'}.`; }
    catch { nota.textContent = silencioso ? 'No se pudo consultar al INDEC ahora. Se muestran los índices guardados.' : 'No se pudo consultar al INDEC. Probá de nuevo más tarde o corregí los índices a mano.'; }
    traer.disabled = false; await cargar();
  };
  traer.addEventListener('click', () => importar(false));
  agregar(destino, [encabezado('Ajustes por IPC', 'El sistema trae el IPC del INDEC y propone el ajuste de cada contrato. Vos revisás y confirmás.', h('div', { class: 'acciones' }, puede('contratos.editar') && traer)), nota, zona]);
  if (puede('contratos.editar')) await importar(true); else await cargar();
}

async function vistaCliente(destino, id, inicial) {
  const d = await api(`/api/clientes/${id}`).catch((e) => { if (e.estado === 404) return null; throw e; });
  if (!d) { destino.append(h('div', { class: 'tarjeta vacio' }, h('b', null, 'No encontramos ese cliente'), h('a', { href: '#/clientes' }, 'Volver a clientes'))); return; }
  const c = d.cliente;
  const panel = h('div');
  const pestanas = [['resumen', 'Resumen']];
  if (puede('importes.ver')) pestanas.push(['negocio', 'Negocio']);
  if (puede('costos.ver')) pestanas.push(['costos', 'Costos']);
  if (d.contactos) pestanas.push(['contactos', `Contactos (${d.contactos.length})`]);
  pestanas.push(['sedes', `Locales (${d.sedes.length})`]);
  if (puede('equipos.ver')) pestanas.push(['equipos', 'Equipos']);
  if (d.contratos) pestanas.push(['contratos', `Contratos (${d.contratos.length})`]);
  if (d.contratos) pestanas.push(['documentos', 'Documentos']);
  if (puede('portal.gestionar')) pestanas.push(['portal', 'Portal']);
  if (puede('crm.gestionar')) pestanas.push(['seguimiento', 'Seguimiento']);
  if (puede('cartera.asignar') || puede('crm.gestionar')) pestanas.push(['cartera', 'Cartera']);
  const barra = h('div', { class: 'pestanas', role: 'tablist' });

  const fila = (k, v) => h('div', null, h('dt', null, k), h('dd', null, v ?? '—'));
  let panelHueco = h('div');
  const vistas = {
    resumen: () => h('div', null, panelHueco,
      h('div', { class: 'tarjeta' }, h('h2', null, 'Datos'), h('dl', { class: 'datos', style: 'margin:0' },
        fila('Razón social', c.razon_social), fila('Nombre comercial', c.nombre_comercial), fila('CUIT', c.cuit), fila('Estado', chipEstado(c.estado)),
        fila('Responsable', d.responsable ? d.responsable.nombre : chip('Sin asignar', 'aviso')), fila('Alta', fecha(c.fecha_alta)), fila('Rubro', [c.rubro_nombre, c.subrubro_nombre].filter(Boolean).join(' › ') || null), fila('Origen', c.origen),
        fila('Condición IVA', c.condicion_iva ? { responsable_inscripto: 'Responsable inscripto', monotributo: 'Monotributo', exento: 'Exento', consumidor_final: 'Consumidor final' }[c.condicion_iva] : null), fila('Tamaño', [c.tamano, c.cantidad_empleados ? `${c.cantidad_empleados} empleados` : null].filter(Boolean).join(' · ') || null),
        fila('Teléfono', c.telefono), fila('Mail', c.email_general), fila('Sitio web', c.sitio_web), fila('Domicilio fiscal', [c.domicilio_fiscal, c.localidad_fiscal, c.provincia].filter(Boolean).join(', ') || null),
        c.estado === 'inactivo' && fila('Baja', [c.fecha_baja ? fecha(c.fecha_baja) : null, c.motivo_baja].filter(Boolean).join(' · ') || null))),
      c.notas && h('div', { class: 'tarjeta' }, h('h2', null, 'Notas'), h('p', { style: 'white-space:pre-line;margin:0' }, c.notas))),
    contactos: () => crm.pestanaContactos(d, () => navegar()),
    sedes: () => crm.pestanaSedes(d, () => navegar()),
    portal: () => portalAdm.panel(id),
    seguimiento: () => h('div', { class: 'tarjeta' }, cargando()),
    negocio: () => cargando(),
    equipos: () => cargando(),
    costos: () => cargando(),
    documentos: () => h('div', null, docs.panel({ clienteId: id }), puede('insumos.ver') && rem.panelCliente(id)),
    contratos: () => h('div', null, puede('contratos.editar') && h('div', { class: 'acciones', style: 'margin-bottom:12px' }, h('a', { class: 'btn btn-principal', href: `#/contratos/nuevo/${d.cliente.id}` }, '+ Nuevo contrato')),
      d.contratos.length ? d.contratos.map((c) => h('div', null, tarjetaContrato(c), h('a', { class: 'apoyo', href: `#/contratos/${c.id}` }, 'Ver ficha del contrato'))) : h('div', { class: 'tarjeta vacio' }, h('b', null, 'Sin contratos'), 'Este cliente todavía no tiene contratos.')),
    cartera: () => h('div', { class: 'tarjeta' }, cargando()),
  };
  async function mostrar(clave) {
    [...barra.children].forEach((b) => b.classList.toggle('activa', b.dataset.clave === clave));
    if (clave === 'resumen') panelHueco = h('div');
    vaciar(panel).append(vistas[clave]());
    if (clave === 'resumen') pcl.panel(id).then((n) => panelHueco.replaceWith(n));
    if (clave === 'negocio') await cob.negocioCliente(panel, id);
    if (clave === 'costos') vaciar(panel).append(await cst.pestanaCostos(id));
    if (clave === 'equipos') vaciar(panel).append(await eqn.pestanaEquipos(id));
    if (clave === 'seguimiento') vaciar(panel).append(await crm.pestanaSeguimiento(d));
    if (clave === 'cartera') {
      const [r, eq] = await Promise.all([api(`/api/cartera/${id}/historial`).catch(() => null), puede('cartera.asignar') ? api('/api/equipo-comercial').catch(() => ({ items: [] })) : { items: [] }]);
      const actual = r?.historial?.find((x) => !x.hasta);
      const asignar = puede('cartera.asignar') && (() => {
        const sel = h('select', { id: 'cart-resp', 'aria-label': 'Responsable' }, h('option', { value: '' }, 'Elegí una persona'), ...eq.items.filter((u) => u.id !== actual?.usuario_id).map((u) => h('option', { value: u.id }, u.nombre)));
        const motivo = h('input', { id: 'cart-mot', type: 'text', maxlength: '255', placeholder: 'Opcional', 'aria-label': 'Motivo' });
        const msg = h('div', { class: 'error oculto', role: 'alert' }); const ok = h('button', { class: 'btn btn-principal', type: 'button' }, actual ? 'Reasignar' : 'Asignar');
        ok.addEventListener('click', async () => {
          msg.classList.add('oculto'); if (!sel.value) { msg.textContent = 'Elegí a quién asignar la cuenta.'; msg.classList.remove('oculto'); return; }
          ok.disabled = true;
          try { await api('/api/cartera/asignar', { metodo: 'POST', cuerpo: { cliente_id: Number(id), usuario_id: Number(sel.value), motivo: motivo.value.trim() || undefined } }); toast('Responsable actualizado'); navegar(); }
          catch (e) { if (e.message === 'sesion') return; msg.textContent = { destino_invalido: 'Esa persona no puede tener cuentas a cargo.', sin_permiso: 'No podés asignar a esa persona.', ya_asignada: 'Esa persona ya es la responsable.' }[e.datos?.error] ?? 'No se pudo asignar.'; msg.classList.remove('oculto'); ok.disabled = false; }
        });
        return h('div', { class: 'tarjeta' }, h('h2', null, actual ? 'Cambiar responsable' : 'Asignar responsable'),
          h('p', { class: 'apoyo' }, actual ? `Hoy la lleva ${actual.usuario}. El cambio queda en el historial.` : 'Esta cuenta no tiene responsable. Elegí quién la lleva.'),
          eq.items.length ? h('div', { class: 'dos-col' }, h('div', { class: 'campo' }, h('label', { for: 'cart-resp' }, 'Responsable'), sel), h('div', { class: 'campo' }, h('label', { for: 'cart-mot' }, 'Motivo'), motivo)) : h('p', { class: 'apoyo' }, 'Todavía no hay personas del área Comercial cargadas. Creá el usuario en Usuarios y asignale el área Comercial.'),
          msg, eq.items.length ? h('div', { class: 'acciones' }, ok) : null);
      })();
      vaciar(panel).append(...(asignar ? [asignar] : []), h('div', { class: 'tarjeta' }, h('h2', null, 'Historial de responsables'),
        r?.historial?.length ? r.historial.map((x) => h('div', { class: `linea ${x.hasta ? '' : 'vigente'}` }, h('b', null, x.usuario),
          h('div', { class: 'apoyo' }, `${fecha(x.desde)} → ${x.hasta ? fecha(x.hasta) : 'hoy'}`), x.motivo && h('div', { class: 'apoyo' }, x.motivo)))
          : h('p', { class: 'apoyo' }, 'Esta cuenta todavía no tuvo responsable asignado.')));
    }
  }
  pestanas.forEach(([clave, texto]) => barra.append(h('button', { type: 'button', role: 'tab', 'data-clave': clave, onclick: () => { history.replaceState(null, '', `#/clientes/${id}${clave === 'resumen' ? '' : `/${clave}`}`); return mostrar(clave); } }, texto))); // la pestaña queda en la dirección: volver o guardar no la pierde
  destino.append(h('a', { href: '#/clientes', class: 'apoyo' }, '← Clientes'),
    encabezado(c.nombre_comercial || c.razon_social, c.nombre_comercial && c.nombre_comercial !== c.razon_social ? c.razon_social : null, h('div', { style: 'display:flex;gap:12px;align-items:center;flex-wrap:wrap' }, chipEstado(c.estado),
      pcl.botonExcel(id), puede('clientes.editar') && h('button', { class: 'btn', type: 'button', onclick: () => cajonLateral('Editar datos del cliente', (x) => { const caja = h('div', null, cargando()); crm.formCliente(d, x, () => navegar()).then((f) => vaciar(caja).append(f)); return caja; }) }, 'Editar datos'))), barra, panel);
  await mostrar(pestanas.some(([k]) => k === inicial) ? inicial : 'resumen');
}


async function vistaAuditoria(destino) {
  const r = await api('/api/auditoria');
  destino.append(encabezado('Auditoría', 'Quién cambió qué y cuándo'),
    h('div', { class: 'tarjeta', style: 'padding:6px 8px' }, h('table', { class: 'tarjetas' },
      h('thead', null, h('tr', null, ['Cuándo', 'Quién', 'Acción', 'Dónde'].map((t) => h('th', null, t)))),
      h('tbody', null, r.eventos.map((e) => h('tr', null, h('td', { 'data-rotulo': 'Cuándo' }, String(e.created_at ?? '').slice(0, 16)),
        h('td', { 'data-rotulo': 'Quién' }, e.usuario ?? '—'), h('td', { 'data-rotulo': 'Acción' }, chip(e.accion, e.accion === 'login_fallido' ? 'aviso' : 'mudo')),
        h('td', { 'data-rotulo': 'Dónde' }, `${e.tabla ?? ''} ${e.registro_id ?? ''}`)))))));
}

function vistaPronto(destino, ruta) {
  const [titulo, desc] = PRONTO[ruta];
  destino.append(encabezado(titulo), h('div', { class: 'tarjeta vacio' }, h('b', null, 'Este módulo llega en una próxima etapa'), desc));
}

/* ---------- servicio: SLA, tickets, cierre del técnico ---------- */
const num1 = (n) => (n == null ? '—' : Number(n).toLocaleString('es-AR', { maximumFractionDigits: 1 }));
const horas = (n) => (n == null ? '—' : `${num1(n)} h`);
const ESTADO_TICKET = {
  abierto: ['Abierto', 'info'], asignado: ['Asignado', 'info'], en_curso: ['En curso', 'ok'], esperando_cliente: ['Esperando al cliente', 'aviso'],
  resuelto: ['Resuelto · falta conformidad', 'aviso'], cerrado: ['Cerrado', 'mudo'],
};
const PRIORIDAD = { urgente: 'malo', alta: 'aviso', normal: 'mudo', baja: 'mudo' };
const chipTicket = (e) => chip(...(ESTADO_TICKET[e] ?? [e, 'mudo']));
const cuando = (s) => { if (!s) return '—'; const d = new Date(`${String(s).replace(' ', 'T')}Z`); return d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };
function chipSla(sla) {
  if (!sla) return null;
  if (sla.vencido) return chip(`Vencido hace ${num1(Math.abs(sla.restantes))} h`, 'malo');
  return chip(`Quedan ${num1(sla.restantes)} h`, sla.restantes <= 4 ? 'aviso' : 'ok');
}

/** Variación contra un período de comparación: la flecha dice si subió o bajó, el color si es bueno o malo. */
function variacion(cmp, unidad) {
  if (!cmp) return h('span', { class: 'apoyo' }, 'sin datos');
  if (cmp.delta === 0) return h('span', { class: 'apoyo' }, 'igual');
  const texto = `${cmp.delta < 0 ? '▼' : '▲'} ${num1(Math.abs(cmp.delta))}${unidad}`;
  return h('span', { class: `var ${cmp.mejora ? 'mejor' : 'peor'}` }, texto, h('i', null, cmp.mejora ? ' mejor' : ' peor'));
}

function bloqueSla(k, titulo = 'SLA de resolución') {
  const a = k.actual; const sin = !a.n;
  const metrica = (rotulo, valor, campo, unidad) => h('div', { class: 'metrica' },
    h('div', { class: 'rotulo' }, rotulo), h('div', { class: 'valor' }, valor),
    h('div', { class: 'compara' }, h('span', null, 'vs mes anterior ', sin ? '—' : variacion(k.vs_anterior[campo], unidad), h('span', { class: 'apoyo' }, ` (${campo === 'pct_sla' ? (k.anterior.pct_sla ?? '—') + '%' : horas(k.anterior[campo])})`))),
    h('div', { class: 'compara' }, h('span', null, 'vs histórico ', sin ? '—' : variacion(k.vs_historico[campo], unidad), h('span', { class: 'apoyo' }, ` (${campo === 'pct_sla' ? (k.historico.pct_sla ?? '—') + '%' : horas(k.historico[campo])})`))));
  return h('div', { class: 'tarjeta' },
    h('p', { class: 'etiqueta' }, `${titulo} · ${a.n} ticket${a.n === 1 ? '' : 's'} resuelto${a.n === 1 ? '' : 's'} este mes`),
    sin ? h('p', { class: 'apoyo' }, 'Todavía no hay tickets resueltos este mes para comparar.') : h('div', { class: 'metricas' },
      metrica('Tiempo medio de resolución', horas(a.horas_medias), 'horas_medias', ' h'),
      metrica('Dentro del SLA', a.pct_sla == null ? '—' : `${a.pct_sla}%`, 'pct_sla', ' pts'),
      metrica('Primera respuesta', horas(a.primera_respuesta_horas), 'primera_respuesta_horas', ' h')),
    h('p', { class: 'apoyo', style: 'margin:12px 0 0' }, `Horas hábiles (sin fines de semana ni feriados, desde que se abre hasta que se resuelve). Histórico: ${k.historico.n} tickets anteriores al mes en curso; mes anterior: ${k.anterior.n}.`,
      (a.muestra_chica || k.anterior.muestra_chica) && !sin ? ' Con pocos tickets los promedios se mueven mucho: tomalos como referencia.' : ''));
}

async function vistaTickets(destino) {
  const f = recordar('tickets', { vista: puede('tickets.atender') && !puede('tickets.asignar') ? 'mios' : 'activos', q: '', pagina: 1 });
  const cuerpo = h('div');
  const vistas = [['activos', 'Activos'], ['mios', 'Míos'], ['sin', 'Sin asignar'], ['vencidos', 'Vencidos'], ['cerrados', 'Resueltos y cerrados']];
  const barra = h('div', { class: 'pestanas', role: 'tablist' });
  const buscar = h('input', { type: 'search', value: f.q, placeholder: 'Buscar por número, asunto o cliente', 'aria-label': 'Buscar ticket' });
  let tiempo;
  buscar.addEventListener('input', () => { clearTimeout(tiempo); tiempo = setTimeout(() => { f.q = buscar.value; f.pagina = 1; cargar(); }, 250); });
  vistas.forEach(([c, t]) => barra.append(h('button', { type: 'button', 'data-clave': c, onclick: () => { f.vista = c; f.pagina = 1; cargar(); } }, t)));

  async function cargar() {
    [...barra.children].forEach((b) => b.classList.toggle('activa', b.dataset.clave === f.vista));
    vaciar(cuerpo).append(cargando());
    try {
      const p = new URLSearchParams({ pagina: f.pagina, limite: 25 });
      if (f.q) p.set('q', f.q);
      if (f.vista === 'activos') p.set('estado', 'activos');
      if (f.vista === 'mios') { p.set('estado', 'activos'); p.set('asignado', 'yo'); }
      if (f.vista === 'sin') { p.set('estado', 'activos'); p.set('asignado', 'sin'); }
      if (f.vista === 'vencidos') p.set('vencidos', 'true');
      if (f.vista === 'cerrados') p.set('estado', 'terminados');
      const r = await api(`/api/tickets?${p}`);
      const { items } = r;
      vaciar(cuerpo);
      if (!items.length) { cuerpo.append(h('div', { class: 'tarjeta vacio' }, h('b', null, 'No hay tickets en esta vista'), 'Cuando haya, van a aparecer acá.')); return; }
      cuerpo.append(h('div', { class: 'tarjeta', style: 'padding:6px 8px' }, h('table', { class: 'tarjetas' },
        h('thead', null, h('tr', null, ['Ticket', 'Cliente', 'Estado', 'Técnico', 'SLA'].map((t) => h('th', null, t)))),
        h('tbody', null, items.map((t) => h('tr', { class: 'fila', tabindex: '0', onclick: () => { location.hash = `#/tickets/${t.id}`; }, onkeydown: (e) => { if (e.key === 'Enter') location.hash = `#/tickets/${t.id}`; } },
          h('td', { 'data-rotulo': 'Ticket' }, h('div', { class: 'nombre-cliente' }, `${t.numero} `, t.prioridad !== 'normal' && chip(t.prioridad, PRIORIDAD[t.prioridad])), h('div', { class: 'apoyo' }, t.asunto)),
          h('td', { 'data-rotulo': 'Cliente' }, t.nombre_comercial || t.cliente),
          h('td', { 'data-rotulo': 'Estado' }, chipTicket(t.estado)),
          h('td', { 'data-rotulo': 'Técnico' }, t.tecnico ?? chip('Sin asignar', 'aviso'), t.visita_en && h('div', { class: 'apoyo' }, `Visita ${cuando(t.visita_en)}`)),
          h('td', { 'data-rotulo': 'SLA' }, chipSla(t.sla) ?? (t.sla_cumplido == null ? '—' : t.sla_cumplido ? chip('Cumplido', 'ok') : chip('Fuera de SLA', 'malo')))))))));
      const paginas = Math.max(1, Math.ceil(r.total / 25));
      if (paginas > 1) cuerpo.append(h('div', { class: 'paginacion' }, h('span', { class: 'apoyo' }, `${r.total} tickets · página ${r.pagina} de ${paginas}`),
        h('div', { style: 'display:flex;gap:8px' }, h('button', { class: 'btn', disabled: r.pagina <= 1, onclick: () => { f.pagina -= 1; cargar(); } }, 'Anterior'),
          h('button', { class: 'btn', disabled: r.pagina >= paginas, onclick: () => { f.pagina += 1; cargar(); } }, 'Siguiente'))));
    } catch (e) { if (e.message !== 'sesion') vaciar(cuerpo).append(falla()); }
  }
  destino.append(encabezado('Tickets', 'Pedidos de servicio técnico, con el SLA corriendo',
    puede('tickets.crear') && h('a', { class: 'btn btn-principal', href: '#/tickets/nuevo' }, '+ Nuevo ticket')), barra, h('div', { class: 'herramientas' }, buscar), cuerpo);
  await cargar();
}

async function vistaNuevoTicket(destino) {
  const clientes = (await api('/api/clientes?limite=100')).clientes;
  const tecnicos = puede('tickets.asignar') ? await api('/api/tickets-ayuda/tecnicos') : [];
  const campo = (rotulo, el, id) => h('div', { class: 'campo' }, h('label', { for: id }, rotulo), el);
  const cliente = h('select', { id: 'cli', required: true }, h('option', { value: '' }, 'Elegí un cliente…'), clientes.map((c) => h('option', { value: c.id }, c.nombre_comercial || c.razon_social)));
  const sede = h('select', { id: 'sede' }); const equipo = h('select', { id: 'eq' }, h('option', { value: '' }, 'Sin equipo específico'));
  const asunto = h('input', { id: 'as', required: true, maxlength: 200, placeholder: 'Ej.: Atasco de papel en bandeja 2' });
  const desc = h('textarea', { id: 'de', rows: 4, maxlength: 4000 });
  const opciones = (vals, def) => vals.map(([v, t]) => h('option', { value: v, selected: v === def }, t));
  const tipo = h('select', { id: 'ti' }, opciones([['soporte', 'Soporte técnico'], ['insumos', 'Pedido de insumos'], ['instalacion', 'Instalación'], ['retiro', 'Retiro'], ['otro', 'Otro']], 'soporte'));
  const prio = h('select', { id: 'pr' }, opciones([['baja', 'Baja'], ['normal', 'Normal'], ['alta', 'Alta'], ['urgente', 'Urgente']], 'normal'));
  const origen = h('select', { id: 'or' }, opciones([['telefono', 'Teléfono'], ['whatsapp', 'WhatsApp'], ['mail', 'Mail'], ['portal', 'Portal'], ['qr', 'QR del equipo'], ['interno', 'Interno']], 'telefono'));
  const tec = h('select', { id: 'te' }, h('option', { value: '' }, 'Asignar después'), tecnicos.map((t) => h('option', { value: t.id }, t.nombre)));
  const error = h('div', { class: 'error oculto', role: 'alert' });
  const boton = h('button', { class: 'btn btn-principal', type: 'submit' }, 'Crear ticket');
  cliente.addEventListener('change', async () => {
    vaciar(sede); vaciar(equipo).append(h('option', { value: '' }, 'Sin equipo específico'));
    if (!cliente.value) return;
    const a = await api(`/api/tickets-ayuda/cliente/${cliente.value}`);
    a.sedes.forEach((s) => sede.append(h('option', { value: s.id, selected: s.es_principal }, `${s.nombre} · SLA ${s.zona === 'caba' ? '24' : '48'} h`)));
    a.equipos.forEach((e) => equipo.append(h('option', { value: e.id }, `${e.marca} ${e.modelo} · ${e.numero_serie}`)));
  });
  const form = h('form', { class: 'tarjeta formulario', onsubmit: async (ev) => {
    ev.preventDefault(); error.classList.add('oculto'); boton.disabled = true;
    const cuerpo = { cliente_id: Number(cliente.value), asunto: asunto.value, tipo: tipo.value, prioridad: prio.value, origen: origen.value };
    if (sede.value) cuerpo.sede_id = Number(sede.value); if (equipo.value) cuerpo.equipo_id = Number(equipo.value);
    if (desc.value.trim()) cuerpo.descripcion = desc.value; if (tec.value) cuerpo.asignado_a = Number(tec.value);
    try { const r = await api('/api/tickets', { metodo: 'POST', cuerpo }); location.hash = `#/tickets/${r.id}`; } catch (e) {
      if (e.message === 'sesion') return;
      const MSG = { equipo_invalido: 'Ese equipo no está instalado en este cliente.', sede_invalida: 'Esa sede no es de este cliente.', tecnico_invalido: 'Ese técnico no está disponible.', sin_permiso: 'No tenés permiso para asignar tickets.', no_encontrado: 'No encontramos ese cliente.' };
      error.textContent = MSG[e.datos?.error] ?? (e.estado === undefined ? 'No pudimos conectar con el servidor. Esperá un momento y probá de nuevo; todavía no se creó ningún ticket.'
        : e.estado >= 500 ? `El servidor no pudo guardar el ticket (error ${e.estado}). Esperá un momento y probá de nuevo; si sigue, avisanos.` : 'No se pudo crear el ticket. Revisá los datos.');
      error.classList.remove('oculto'); boton.disabled = false;
    }
  } }, error, campo('Cliente', cliente, 'cli'), h('div', { class: 'dos-col' }, campo('Sede', sede, 'sede'), campo('Equipo', equipo, 'eq')),
  campo('Asunto', asunto, 'as'), campo('Detalle', desc, 'de'),
  h('div', { class: 'dos-col' }, campo('Tipo', tipo, 'ti'), campo('Prioridad', prio, 'pr')),
  h('div', { class: 'dos-col' }, campo('Cómo llegó', origen, 'or'), tecnicos.length ? campo('Asignar a', tec, 'te') : null), boton);
  destino.append(h('a', { href: '#/tickets', class: 'apoyo' }, '← Tickets'), encabezado('Nuevo ticket', 'El SLA se calcula solo según la zona de la sede.'), form);
}

async function vistaTicket(destino, id) {
  const t = await api(`/api/tickets/${id}`).catch((e) => { if (e.estado === 404) return null; throw e; });
  if (!t) { destino.append(h('div', { class: 'tarjeta vacio' }, h('b', null, 'No encontramos ese ticket'), h('a', { href: '#/tickets' }, 'Volver a tickets'))); return; }
  const abierto = ['abierto', 'asignado', 'en_curso', 'esperando_cliente'].includes(t.estado);
  const recargar = () => navegar();
  const accion = async (ruta, cuerpo) => { try { await api(`/api/tickets/${id}/${ruta}`, { metodo: 'POST', cuerpo }); recargar(); } catch (e) { if (e.message !== 'sesion') contenedor.prepend(h('div', { class: 'error', role: 'alert' }, 'No se pudo completar la acción.')); } };
  const botones = [];
  const mapaSede = t.sede?.domicilio ? urlMapa(t.sede.domicilio, t.sede.localidad) : null;
  if (mapaSede && abierto) botones.push(h('a', { class: 'btn', href: mapaSede, target: '_blank', rel: 'noopener' }, 'Cómo llegar'));
  if (t.puede_atender && abierto) {
    if (t.estado === 'asignado') botones.push(h('button', { class: 'btn', onclick: () => accion('estado', { estado: 'en_curso' }) }, 'Empezar a atender'));
    if (t.estado === 'en_curso') botones.push(h('button', { class: 'btn', onclick: () => accion('estado', { estado: 'esperando_cliente' }) }, 'Esperando al cliente'));
    if (t.estado === 'esperando_cliente') botones.push(h('button', { class: 'btn', onclick: () => accion('estado', { estado: 'en_curso' }) }, 'Retomar'));
    if (t.asignado_a) botones.push(h('a', { class: 'btn btn-principal', href: `#/tickets/${id}/cierre` }, 'Cerrar ticket'));
  }
  if (t.puede_atender && t.estado === 'resuelto') botones.push(h('button', { class: 'btn', onclick: () => accion('estado', { estado: 'en_curso' }) }, 'Reabrir'));

  let asignar = null;
  if (puede('tickets.asignar') && abierto) {
    const tecnicos = await api('/api/tickets-ayuda/tecnicos');
    const sel = h('select', { 'aria-label': 'Técnico' }, tecnicos.map((x) => h('option', { value: x.id, selected: x.id === t.asignado_a }, x.nombre)));
    const visita = h('input', { type: 'datetime-local', 'aria-label': 'Fecha de visita' });
    asignar = h('div', { class: 'tarjeta' }, h('h2', null, t.asignado_a ? 'Reasignar' : 'Asignar técnico'),
      h('div', { class: 'herramientas', style: 'margin:0' }, sel, visita,
        h('button', { class: 'btn btn-principal', onclick: () => accion('asignar', { tecnico_id: Number(sel.value), ...(visita.value ? { visita_en: new Date(visita.value).toISOString() } : {}) }) }, 'Guardar')));
  }
  const comentario = h('textarea', { rows: 2, maxlength: 2000, placeholder: 'Agregar una nota o novedad…', 'aria-label': 'Comentario' });
  const TXT = { creado: 'Ticket creado', asignado: 'Asignado', primera_respuesta: 'Primera respuesta', estado: 'Cambio de estado', comentario: 'Nota' };
  const linea = (e) => h('div', { class: 'linea' }, h('b', null, e.tipo === 'estado' ? `${ESTADO_TICKET[e.estado_nuevo]?.[0] ?? e.estado_nuevo}` : TXT[e.tipo]),
    h('div', { class: 'apoyo' }, `${cuando(e.created_at)}${e.usuario ? ` · ${e.usuario}` : ''}`), e.comentario && h('div', { style: 'white-space:pre-line' }, e.comentario));

  destino.append(h('a', { href: '#/tickets', class: 'apoyo' }, '← Tickets'),
    encabezado(`${t.numero} · ${t.asunto}`, t.cliente.nombre_comercial || t.cliente.razon_social, h('div', { class: 'acciones' }, ...botones)),
    h('div', { class: 'rejilla dos-iguales' },
      h('div', null,
        h('div', { class: 'tarjeta' }, h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px' }, chipTicket(t.estado), t.prioridad !== 'normal' && chip(t.prioridad, PRIORIDAD[t.prioridad]), chipSla(t.sla)),
          t.descripcion && h('p', { style: 'white-space:pre-line;margin-top:0' }, t.descripcion),
          h('dl', { class: 'datos', style: 'margin:0' },
            ...[['Técnico', t.tecnico?.nombre ?? chip('Sin asignar', 'aviso')], ['Visita', t.visita_en ? cuando(t.visita_en) : '—'], ['Sede', t.sede ? h('span', null, `${t.sede.nombre}${t.sede.domicilio ? ` · ${t.sede.domicilio}` : ''}`) : '—'], ...(t.sede?.indicaciones ? [['Cómo se entra', t.sede.indicaciones]] : []),
              ['Equipo', t.equipo ? `${t.equipo.marca} ${t.equipo.modelo} · ${t.equipo.numero_serie}` : '—'], ['Abierto', cuando(t.abierto_en)], ['Vence', t.sla_medible ? cuando(t.vence_sla) : 'Sin SLA (migrado)']]
              .map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v))))),
        t.partes.length > 0 && h('div', { class: 'tarjeta' }, h('h2', null, 'Trabajo realizado'), t.partes.map((p) => h('div', null,
          h('p', { style: 'margin:0 0 4px;white-space:pre-line' }, p.trabajo_realizado), h('div', { class: 'apoyo' }, `${p.tecnico} · ${cuando(p.fin)}`),
          (p.contador_negro != null) && h('div', { class: 'apoyo' }, `Contadores: ${p.contador_negro} negro${p.contador_color ? ` / ${p.contador_color} color` : ''}`),
          p.repuestos.length > 0 && h('div', { class: 'apoyo' }, `Insumos usados: ${p.repuestos.reduce((s, r) => s + r.cantidad, 0)}`))),
          t.remitos.map((r) => h('div', { style: 'margin-top:10px' }, h('a', { href: `#/conformidades/${r.id}` }, chip(`Conformidad ${r.numero}`, 'info')), ' ', r.conformidad ? chip(`Conforme: ${r.conformidad.firmante_nombre}`, 'ok') : chip('Sin conformidad', 'aviso'), r.puntaje ? h('span', { class: 'estrellas-fijas', style: 'font-size:16px;margin-left:8px', 'aria-label': `${r.puntaje} de 5 estrellas` }, '★'.repeat(r.puntaje) + '☆'.repeat(5 - r.puntaje)) : null))),
        asignar),
      h('div', { class: 'tarjeta' }, h('h2', null, 'Historial'), t.eventos.map(linea),
        h('div', { style: 'margin-top:12px' }, comentario, h('div', { style: 'margin-top:8px' },
          h('button', { class: 'btn', onclick: () => { if (comentario.value.trim()) accion('comentarios', { comentario: comentario.value }); } }, 'Agregar nota'))))));
}

/** Cierre pensado para el celular: lo mínimo para cerrar en un minuto, parado frente a la impresora. */
async function vistaCierre(destino, id) {
  const t = await api(`/api/tickets/${id}`).catch((e) => { if (e.estado === 404) return null; throw e; });
  if (!t || !t.puede_atender) { destino.append(h('div', { class: 'tarjeta vacio' }, h('b', null, 'No podés cerrar este ticket'), h('a', { href: '#/tickets' }, 'Volver'))); return; }
  const insumos = puede('insumos.ver') ? await api('/api/tickets-ayuda/insumos') : [];
  const trabajo = h('textarea', { id: 'tr', rows: 4, maxlength: 4000, required: true, placeholder: 'Qué hiciste' });
  const RAPIDOS = ['Limpieza general', 'Cambio de tóner', 'Cambio de unidad de imagen', 'Se destrabó el papel', 'Reinstalación de driver', 'Revisión de red'];
  const chips = h('div', { class: 'rapidos' }, RAPIDOS.map((r) => h('button', { type: 'button', class: 'rapido', onclick: () => { trabajo.value = trabajo.value ? `${trabajo.value}. ${r}` : r; } }, r)));
  const color = t.equipo?.tipo === 'color';
  const cNegro = h('input', { id: 'cn', type: 'number', min: 0, inputmode: 'numeric', placeholder: 'Contador negro' });
  const cColor = h('input', { id: 'cc', type: 'number', min: 0, inputmode: 'numeric', placeholder: 'Contador color' });
  const repuestos = []; const listaRep = h('div');
  const selIns = h('select', { 'aria-label': 'Insumo' }, h('option', { value: '' }, 'Agregar un insumo…'), insumos.map((i) => h('option', { value: i.id, disabled: i.stock <= 0 }, `${i.descripcion} (stock ${i.stock})`)));
  const pintarRep = () => { vaciar(listaRep).append(...repuestos.map((r, k) => h('div', { class: 'item-rep' }, h('span', null, `${r.cant} × ${r.nombre}`), h('button', { type: 'button', class: 'rapido', onclick: () => { repuestos.splice(k, 1); pintarRep(); } }, 'Quitar')))); };
  selIns.addEventListener('change', () => { if (!selIns.value) return; const i = insumos.find((x) => x.id === Number(selIns.value)); const ya = repuestos.find((r) => r.id === i.id); if (ya) ya.cant += 1; else repuestos.push({ id: i.id, nombre: i.descripcion, cant: 1 }); selIns.value = ''; pintarRep(); });

  const quien = h('input', { id: 'qn', maxlength: 120, placeholder: 'Nombre de quien da la conformidad', autocomplete: 'off' }); const cargo = h('input', { id: 'qc', maxlength: 80, placeholder: 'Cargo (opcional)', autocomplete: 'off' });
  const dniQ = h('input', { maxlength: 20, inputmode: 'numeric', placeholder: 'DNI (opcional)', autocomplete: 'off' });
  const mailQ = h('input', { type: 'email', maxlength: 160, placeholder: 'Mail (opcional)', autocomplete: 'off' });
  const pad = rem.lienzoFirma();
  const error = h('div', { class: 'error oculto', role: 'alert' });
  const boton = h('button', { class: 'btn btn-principal grande', type: 'submit' }, 'Cerrar ticket y generar conformidad');
  const MENSAJES = { contador_menor_al_anterior: 'El contador es menor al de la última lectura. Revisalo.', equipo_monocromo: 'Este equipo es monocromo: no lleva contador de color.', sin_stock: 'No hay stock suficiente de uno de los insumos.', firma_invalida: 'La firma no es válida. Volvé a firmar.', contador_color_requerido: 'Este equipo es color: cargá también el contador de color.', contador_negro_requerido: 'Cargá el contador negro.' };

  const form = h('form', { class: 'formulario', onsubmit: async (ev) => {
    ev.preventDefault(); error.classList.add('oculto'); boton.disabled = true;
    const cuerpo = { trabajo_realizado: trabajo.value, repuestos: repuestos.map((r) => ({ insumo_id: r.id, cantidad: r.cant })) };
    if (cNegro.value !== '') cuerpo.contador_negro = Number(cNegro.value); if (color && cColor.value !== '') cuerpo.contador_color = Number(cColor.value);
    if (quien.value.trim()) cuerpo.conformidad = { nombre: quien.value.trim(), ...(cargo.value.trim() ? { cargo: cargo.value.trim() } : {}), ...(dniQ.value.trim() ? { dni: dniQ.value.trim() } : {}), ...(mailQ.value.trim() ? { email: mailQ.value.trim() } : {}), ...(pad.hay() ? { firma: pad.png() } : {}) };
    try {
      const r = await api(`/api/tickets/${id}/cierre`, { metodo: 'POST', cuerpo });
      const remito = await api(`/api/remitos/${r.remito_id}`).catch(() => null);
      vaciar(contenedor).append(h('div', { class: 'tarjeta listo' }, h('div', { class: 'tilde' }, h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d: 'M5 12.5l4.5 4.5L19 7.5' }))),
        h('h2', null, r.estado === 'cerrado' ? 'Ticket cerrado' : 'Ticket resuelto'), h('p', null, 'Conformidad de servicio generada.'),
        r.estado === 'resuelto' && h('p', { class: 'apoyo' }, 'Quedó pendiente la conformidad del cliente: podés tomarla ahora o dejarla para después.'),
        r.sla_cumplido != null && h('p', null, chip(r.sla_cumplido ? 'Dentro del SLA' : 'Fuera de SLA', r.sla_cumplido ? 'ok' : 'malo'), ` ${num1(r.horas_resolucion)} h hábiles`),
        h('div', { class: 'acciones', style: 'justify-content:center' }, r.estado === 'resuelto' && h('a', { class: 'btn btn-principal', href: `#/conformidades/${r.remito_id}/firmar` }, 'Tomar conformidad'), h('a', { class: 'btn', href: `/api/remitos/${r.remito_id}/pdf?descargar=1` }, 'Descargar conformidad'),
          h('a', { class: 'btn', href: `#/conformidades/${r.remito_id}` }, 'Ver conformidad'), h('a', { class: r.estado === 'resuelto' ? 'btn' : 'btn btn-principal', href: '#/tickets' }, 'Volver a mis tickets'))),
      remito && h('div', { class: 'tarjeta' }, h('h2', null, 'Enviar la conformidad al cliente'), rem.panelEnvio(remito, null, { compacto: true })));
    } catch (e) {
      if (e.message === 'sesion') return; error.textContent = MENSAJES[e.datos?.error] ?? 'No se pudo cerrar el ticket. Revisá los datos.';
      error.classList.remove('oculto'); boton.disabled = false; error.scrollIntoView({ block: 'center' });
    }
  } }, error,
  h('div', { class: 'tarjeta' }, h('h2', null, 'Trabajo realizado'), chips, trabajo),
  t.equipo && h('div', { class: 'tarjeta' }, h('h2', null, `Contadores · ${t.equipo.marca} ${t.equipo.modelo}`), h('div', { class: 'dos-col' }, cNegro, color ? cColor : null),
    h('p', { class: 'apoyo', style: 'margin:8px 0 0' }, color ? 'Equipo color: se toman los dos contadores.' : 'Equipo monocromo: solo contador negro.')),
  insumos.length > 0 && h('div', { class: 'tarjeta' }, h('h2', null, 'Insumos usados'), selIns, listaRep),
  h('div', { class: 'tarjeta' }, h('h2', null, 'Conformidad del cliente'), h('p', { class: 'apoyo', style: 'margin-top:0' }, 'El cliente da su conformidad al servicio realizado. Si no puede firmar ahora, dejalo vacío: el ticket queda resuelto, a la espera de la conformidad.'),
    h('div', { class: 'dos-col' }, quien, cargo), h('div', { class: 'dos-col', style: 'margin-top:10px' }, dniQ, mailQ), h('p', { class: 'apoyo', style: 'margin:6px 0 10px' }, 'Con el mail le mandamos la conformidad y puede calificar la atención.'), pad.el,
    h('div', { style: 'display:flex;justify-content:space-between;gap:12px;align-items:center' }, h('span', { class: 'apoyo' }, 'Firmá con el dedo dentro del recuadro'), h('button', { type: 'button', class: 'rapido', onclick: () => pad.limpiar() }, 'Borrar firma'))),
  boton);
  destino.append(h('a', { href: `#/tickets/${id}`, class: 'apoyo' }, `← ${t.numero}`), encabezado(`Cerrar ${t.numero}`, `${t.cliente.nombre_comercial || t.cliente.razon_social} · ${t.asunto}`), form);
}

const ASPECTOS_ENC = { puntualidad: 'Puntualidad', trato: 'Trato', resolucion: 'Que quedó resuelto', claridad: 'Claridad en las explicaciones', orden: 'Orden y limpieza' };
const TIPO_SERV = { soporte: 'Soporte técnico', instalacion: 'Instalación', retiro: 'Retiro de equipo', insumos: 'Insumos', otro: 'Servicio' };
/** Conformidades de servicio y cómo las calificó el cliente: el control de calidad de la atención. */
async function vistaConformidades(destino) {
  const desdeIni = new Date(Date.now() - 90 * 864e5 - 3 * 36e5).toISOString().slice(0, 10);
  const desde = h('input', { type: 'date', value: desdeIni, 'aria-label': 'Desde' }); const hasta = h('input', { type: 'date', 'aria-label': 'Hasta' });
  const cuerpo = h('div'); let ver = 'todas';
  const estrellas = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
  const kpi = (rotulo, valor, nota, clase) => h('div', { class: `tarjeta kpi ${clase ?? ''}` }, h('div', { class: 'rotulo' }, rotulo), h('div', { class: 'valor' }, valor), h('div', { class: 'nota' }, nota));
  const propio = !puede('tickets.asignar');
  async function pintar() {
    vaciar(cuerpo).append(cargando());
    const q = new URLSearchParams(); if (desde.value) q.set('desde', desde.value); if (hasta.value) q.set('hasta', hasta.value);
    const d = await api(`/api/encuestas?${q}`);
    if (!d.conformidades.length) { vaciar(cuerpo).append(h('div', { class: 'tarjeta vacio' }, h('b', null, 'Todavía no hay conformidades en este período'), 'Aparecen cuando un técnico cierra un ticket con la firma del cliente.')); return; }
    const max = Math.max(...d.distribucion.map((x) => x.cantidad), 1);
    const filtradas = d.conformidades.filter((x) => ver === 'todas' || (ver === 'con' ? x.puntaje != null : x.puntaje == null));
    const pills = h('div', { class: 'seg', role: 'group', 'aria-label': 'Filtro' }, [['todas', 'Todas'], ['con', 'Con opinión'], ['sin', 'Sin opinión']].map(([k, t]) => h('button', { type: 'button', class: 'pill', 'aria-pressed': String(ver === k), onclick: () => { ver = k; pintar().catch(() => {}); } }, t)));
    vaciar(cuerpo).append(...[
      h('div', { class: 'rejilla kpis' },
        kpi('Calificación media', d.cantidad ? `${String(d.promedio).replace('.', ',')} ★` : '—', d.cantidad ? `${d.cantidad} ${d.cantidad === 1 ? 'opinión' : 'opiniones'}` : 'Todavía sin opiniones'),
        kpi('Clientes satisfechos', d.satisfechos == null ? '—' : `${d.satisfechos}%`, 'Dieron 4 o 5 estrellas'),
        kpi('Participación', d.tasa_respuesta == null ? '—' : `${d.tasa_respuesta}%`, `${d.cantidad} de ${d.conformidades_firmadas} conformidades`),
        kpi('Para revisar', String(d.para_revisar.length), '1 o 2 estrellas', d.para_revisar.length ? 'alerta' : '')),
      d.cantidad > 0 && h('div', { class: 'rejilla dos-iguales' },
        h('div', { class: 'tarjeta' }, h('h2', null, 'Cómo se reparten'), d.distribucion.map((x) => h('div', { class: 'barra-dist' }, h('span', null, `${x.puntaje} ★`), h('div', { class: 'pista' }, h('i', { style: `width:${(x.cantidad / max) * 100}%` })), h('span', { class: 'num' }, String(x.cantidad))))),
        h('div', { class: 'tarjeta' }, h('h2', null, 'Qué destacan y qué piden mejorar'), h('p', { class: 'apoyo', style: 'margin:0 0 6px' }, 'Destacan: 4 y 5 estrellas. A mejorar: 1 a 3.'), h('table', null, h('thead', null, h('tr', null, h('th', null, 'Aspecto'), h('th', { class: 'num' }, 'Destacan'), h('th', { class: 'num' }, 'A mejorar'))),
          h('tbody', null, d.aspectos.map((a) => h('tr', null, h('td', null, a.texto), h('td', { class: 'num' }, String(a.destacados)), h('td', { class: 'num' }, a.a_mejorar ? chip(String(a.a_mejorar), 'aviso') : '0'))))))),
      !propio && d.cantidad > 0 && h('div', { class: 'tarjeta', style: 'padding:6px 8px;margin-top:16px' }, h('p', { class: 'etiqueta', style: 'padding:14px 14px 0' }, 'Ranking de atención'), h('table', { class: 'tarjetas' },
        h('thead', null, h('tr', null, ['Técnico', 'Calificación', 'Opiniones', '1-2 estrellas'].map((t) => h('th', { class: t === 'Técnico' ? '' : 'num' }, t)))),
        h('tbody', null, d.ranking.map((t, i) => h('tr', null, h('td', { 'data-rotulo': 'Técnico' }, h('span', { class: 'nombre-cliente' }, `${i + 1}. ${t.nombre}`)),
          h('td', { class: 'num', 'data-rotulo': 'Calificación' }, `${String(t.promedio).replace('.', ',')} ★`, t.cantidad < 5 && h('span', { class: 'apoyo' }, ' · pocas')), h('td', { class: 'num', 'data-rotulo': 'Opiniones' }, String(t.cantidad)),
          h('td', { class: 'num', 'data-rotulo': '1-2 estrellas' }, t.bajas ? chip(String(t.bajas), 'malo') : '0')))))),
      h('div', { class: 'tarjeta', style: 'padding:6px 8px;margin-top:16px' }, h('div', { style: 'display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap;padding:14px 14px 4px' }, h('p', { class: 'etiqueta', style: 'margin:0' }, 'Conformidades de servicio'), pills),
        filtradas.length ? h('ul', { class: 'lista' }, filtradas.map((x) => h('li', { class: 'fila', tabindex: '0', style: 'cursor:pointer', onclick: () => { location.hash = `#/conformidades/${x.remito_id}`; }, onkeydown: (ev) => { if (ev.key === 'Enter') location.hash = `#/conformidades/${x.remito_id}`; } },
          h('div', { style: 'min-width:0;flex:1' },
            h('div', { style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap' }, h('b', null, x.cliente), chip(TIPO_SERV[x.tipo_ticket] ?? 'Servicio', 'mudo'), x.puntaje != null && x.puntaje <= 2 && chip('Revisar', 'malo')),
            h('div', { class: 'apoyo' }, [x.numero, x.asunto, x.tecnico, x.firmante && `Firmó ${x.firmante}`].filter(Boolean).join(' · ')),
            x.aspectos.length > 0 && h('div', { class: 'apoyo' }, x.aspectos.map((a) => ASPECTOS_ENC[a] ?? a).join(' · ')),
            x.comentario && h('p', { style: 'margin:4px 0 0' }, `“${x.comentario}”`)),
          h('div', { style: 'text-align:right' }, x.puntaje != null ? h('span', { class: 'estrellas-fijas', style: 'font-size:18px', 'aria-label': `${x.puntaje} de 5 estrellas` }, estrellas(x.puntaje)) : h('span', { class: 'apoyo' }, 'Sin calificar'), h('div', { class: 'apoyo' }, fecha(x.fecha)))))) : h('p', { class: 'apoyo', style: 'padding:6px 14px 14px;margin:0' }, 'No hay conformidades con ese filtro.'))].filter(Boolean));
  }
  destino.append(encabezado('Conformidades', propio ? 'Cómo calificaron los clientes tus servicios' : 'Cómo califican los clientes la atención de cada servicio'), h('div', { class: 'filtros-cobro' }, h('label', { class: 'apoyo' }, 'Desde ', desde), h('label', { class: 'apoyo' }, 'Hasta ', hasta), h('button', { class: 'btn', type: 'button', onclick: () => pintar().catch(() => {}) }, 'Aplicar')), cuerpo);
  await pintar();
}

async function vistaServicio(destino) {
  const s = await api('/api/tableros/servicio');
  const kpi = (rotulo, valor, nota, clase) => h('div', { class: `tarjeta kpi ${clase ?? ''}` }, h('div', { class: 'rotulo' }, rotulo), h('div', { class: 'valor' }, valor), h('div', { class: 'nota' }, nota));
  const propio = s.tecnicos.length === 1 && !puede('tickets.asignar');
  destino.append(encabezado('Servicio', propio ? 'Tus números del mes, en horas hábiles' : 'SLA, carga del equipo y reincidencias · horas hábiles'),
    h('div', { class: 'rejilla kpis' },
      kpi('Tickets abiertos', String(s.abiertos), `${s.por_prioridad.urgente} urgentes · ${s.por_prioridad.alta} altas`),
      kpi('Vencidos', String(s.vencidos), s.vencidos ? 'Pasaron su SLA sin resolverse' : 'Ninguno fuera de plazo', s.vencidos ? 'alerta' : ''),
      kpi('Sin asignar', s.sin_asignar == null ? '—' : String(s.sin_asignar), 'Esperan técnico', s.sin_asignar ? 'alerta' : ''),
      kpi('Antigüedad media', horas(s.antiguedad_media_horas), 'De lo que sigue abierto')),
    bloqueSla(s.sla, propio ? 'Tu SLA' : 'SLA del equipo'),
    !propio && h('div', { class: 'tarjeta', style: 'padding:6px 8px;margin-top:16px' }, h('p', { class: 'etiqueta', style: 'padding:14px 14px 0' }, 'Por técnico · mes en curso'), h('table', { class: 'tarjetas' },
      h('thead', null, h('tr', null, ['Técnico', 'Abiertos', 'Vencidos', 'Resueltos', 'Tiempo medio', 'Dentro del SLA'].map((t) => h('th', { class: t === 'Técnico' ? '' : 'num' }, t)))),
      h('tbody', null, s.tecnicos.map((t) => h('tr', null, h('td', { 'data-rotulo': 'Técnico' }, h('span', { class: 'nombre-cliente' }, t.nombre)),
        h('td', { class: 'num', 'data-rotulo': 'Abiertos' }, t.abiertos), h('td', { class: 'num', 'data-rotulo': 'Vencidos' }, t.vencidos ? chip(String(t.vencidos), 'malo') : '0'),
        h('td', { class: 'num', 'data-rotulo': 'Resueltos' }, t.resueltos_mes), h('td', { class: 'num', 'data-rotulo': 'Tiempo medio' }, horas(t.horas_medias)),
        h('td', { class: 'num', 'data-rotulo': 'Dentro del SLA' }, t.pct_sla == null ? '—' : `${t.pct_sla}%`, t.muestra_chica && t.resueltos_mes > 0 && h('span', { class: 'apoyo' }, ' · pocos')))))),
      ),
    h('div', { class: 'tarjeta', style: 'margin-top:16px' }, h('p', { class: 'etiqueta' }, 'Equipos con 2 o más tickets en 30 días'),
      s.reincidencia.length ? h('ul', { class: 'lista' }, s.reincidencia.map((r) => h('li', null, h('div', null, h('b', null, r.modelo), h('div', { class: 'apoyo' }, r.numero_serie)), chip(`${r.tickets} tickets`, 'aviso'))))
        : h('div', { class: 'vacio' }, 'Ningún equipo reincidente.')));
}

/* ---------- equipos, insumos, remitos ---------- */
const ESTADO_EQUIPO = { instalado: ['Instalado', 'ok'], deposito: ['En depósito', 'info'], reparacion: ['En taller', 'aviso'], baja: ['De baja', 'mudo'] };
const chipEquipo = (e) => chip(...(ESTADO_EQUIPO[e] ?? [e, 'mudo']));
const ERRORES = {
  contador_menor_al_anterior: 'El contador es menor al de la última lectura.', contador_color_requerido: 'Es un equipo color: cargá también el contador de color.',
  equipo_monocromo: 'Es un equipo monocromo: no lleva contador de color.', contador_negro_requerido: 'Cargá el contador negro.', ya_instalado: 'El equipo ya está instalado.',
  sin_stock: 'No hay stock suficiente.', stock_negativo: 'El stock no puede quedar negativo.', serie_repetida: 'Ya existe un equipo con ese número de serie.', codigo_repetido: 'Ya existe un insumo con ese código.',
  sin_items: 'Agregá al menos un insumo.', equipo_de_baja: 'El equipo está de baja.', retirar_primero: 'Primero hay que retirarlo del cliente.', no_esta_instalado: 'El equipo no está instalado.',
};
const msgError = (e) => ERRORES[e.datos?.error] ?? 'No se pudo guardar. Revisá los datos.';
const campoF = (rotulo, el, id) => h('div', { class: 'campo' }, h('label', { for: id }, rotulo), el);
const numIn = (id, ph) => h('input', { id, type: 'number', min: 0, inputmode: 'numeric', placeholder: ph });

/** Formulario simple en tarjeta, con error visible y botón que se bloquea mientras guarda. */
function formularioEnLinea({ titulo, campos, boton, enviar, alExito }) {
  const error = h('div', { class: 'error oculto', role: 'alert' }); const b = h('button', { class: 'btn btn-principal', type: 'submit' }, boton);
  return h('form', { class: 'tarjeta formulario', onsubmit: async (ev) => {
    ev.preventDefault(); error.classList.add('oculto'); b.disabled = true;
    try { const r = await enviar(); alExito(r); } catch (e) { if (e.message === 'sesion') return; error.textContent = msgError(e); error.classList.remove('oculto'); b.disabled = false; }
  } }, h('h2', null, titulo), error, ...campos, b);
}

async function escanear() {
  const video = h('video', { autoplay: true, playsinline: true, muted: true, class: 'camara' });
  const codigo = h('input', { placeholder: 'o escribí el número de serie', 'aria-label': 'Código del equipo' });
  const aviso = h('p', { class: 'apoyo' });
  let flujo; let activo = true;
  const detener = () => { activo = false; flujo?.getTracks().forEach((t) => t.stop()); };
  const ir = async (valor) => {
    const limpio = String(valor).trim(); let cod = limpio;
    try { const texto = new URL(limpio).searchParams.get('text'); const serie = texto?.match(/N° de Serie:\s*(\S+)/); if (serie) cod = serie[1]; } catch { /* no es una URL: se busca como código */ }
    try { const r = await api(`/api/equipos/qr/${encodeURIComponent(cod)}`); detener(); location.hash = `#/equipos/${r.id}`; } catch (e) { if (e.message !== 'sesion') aviso.textContent = 'No encontramos un equipo con ese código.'; }
  };
  const caja = h('div', { class: 'tarjeta' }, h('h2', null, 'Escanear QR del equipo'), video, aviso,
    h('form', { onsubmit: (ev) => { ev.preventDefault(); ir(codigo.value); }, style: 'display:flex;gap:8px;margin-top:8px' }, codigo, h('button', { class: 'btn btn-principal', type: 'submit' }, 'Buscar')));
  if ('BarcodeDetector' in window && navigator.mediaDevices?.getUserMedia) {
    try {
      flujo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); video.srcObject = flujo;
      const det = new BarcodeDetector({ formats: ['qr_code'] });
      (async function ciclo() { while (activo) { try { const r = await det.detect(video); if (r[0]) { ir(r[0].rawValue); return; } } catch { /* sigue */ } await new Promise((ok) => setTimeout(ok, 350)); } }());
    } catch { video.classList.add('oculto'); aviso.textContent = 'No se pudo abrir la cámara. Escribí el código o escaneá con la cámara del celular.'; }
  } else { video.classList.add('oculto'); aviso.textContent = 'Este navegador no escanea desde acá: usá la cámara del celular sobre el QR, o escribí el número de serie.'; }
  window.addEventListener('hashchange', detener, { once: true });
  return caja;
}

/** Etiqueta autoadhesiva 90 × 58 mm: logo, serie, modelo y QR que abre WhatsApp de soporte con el serie ya cargado. */
function etiquetaSoporte(e) {
  return h('div', { class: 'label' }, h('div', { class: 'label-header' }, h('img', { src: '/img/logo-blanco.png', alt: 'JustPrint' })),
    h('div', { class: 'label-body' }, h('div', { class: 'label-info' }, h('p', { class: 'label-cta' }, 'Soporte técnico e insumos', h('br'), 'escaneá el código'),
      h('div', null, h('p', { class: 'label-serie-cap' }, 'N° de Serie'), h('p', { class: 'label-serie-val' }, e.numero_serie), h('p', { class: 'label-modelo' }, `${e.marca} ${e.modelo}`)),
      h('p', { class: 'label-footer-text' }, 'justprint.com.ar')),
    h('div', { class: 'label-qr' }, h('img', { src: `/api/equipos/${e.id}/qr.svg`, alt: `QR ${e.numero_serie}` }))));
}
function imprimirEtiquetas() {
  // Se arma una zona aparte con copias de las etiquetas: al imprimir solo sale eso, una por hoja de 90 × 58 mm.
  const zona = h('div', { id: 'zonaEtiquetas' }); document.querySelectorAll('.etiqueta-qr .label').forEach((l) => zona.append(l.cloneNode(true)));
  document.body.append(zona); document.body.classList.add('imprimiendo-etiqueta');
  const hoja = h('style', { id: 'paginaEtiquetas' }, '@media print { @page { size: 90mm 58mm; margin: 0; } }'); document.head.append(hoja);
  const fin = () => { document.body.classList.remove('imprimiendo-etiqueta'); hoja.remove(); zona.remove(); window.removeEventListener('afterprint', fin); };
  window.addEventListener('afterprint', fin); window.print();
}

async function vistaEtiquetas(destino, ids) {
  const equipos = await Promise.all(ids.split(',').map((i) => api(`/api/equipos/${Number(i)}`).catch(() => null)));
  const ok = equipos.filter(Boolean);
  destino.append(h('a', { href: '#/equipos', class: 'apoyo' }, '← Equipos'), encabezado(`Etiquetas (${ok.length})`, 'Una por hoja autoadhesiva de 90 × 58 mm.', h('button', { class: 'btn btn-principal', type: 'button', onclick: imprimirEtiquetas }, 'Imprimir etiquetas')),
    h('div', { class: 'etiqueta-qr hoja-etiquetas' }, ok.map((e) => etiquetaSoporte(e))));
}

async function vistaEquipos(destino, clienteId = null) {
  const f = recordar(`equipos-${clienteId ?? ''}`, { q: '', estado: '', pagina: 1, vista: 'contrato' }); const cuerpo = h('div'); const resumen = h('div', { class: 'rejilla kpis' });
  const elegidos = new Set(); const botonEtiquetas = h('button', { class: 'btn', type: 'button', disabled: true, onclick: () => { location.hash = `#/equipos/etiquetas/${[...elegidos].join(',')}`; } }, 'Etiquetas');
  const actualizarEtiquetas = () => { botonEtiquetas.disabled = elegidos.size === 0; botonEtiquetas.textContent = elegidos.size ? `Etiquetas (${elegidos.size})` : 'Etiquetas'; };
  const buscar = h('input', { type: 'search', value: f.q, placeholder: 'Buscar por serie, modelo o cliente', 'aria-label': 'Buscar equipo' });
  const filtro = h('select', { 'aria-label': 'Estado' }, h('option', { value: '' }, 'Todos los estados'), ...Object.entries(ESTADO_EQUIPO).map(([v, [t]]) => h('option', { value: v, selected: v === f.estado }, t)));
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Cómo ver los equipos', style: 'margin:0 0 16px' });
  const pintarSeg = () => vaciar(seg).append(...[['contrato', 'Por contrato'], ['lista', 'Lista']].map(([k, t]) => h('button', { type: 'button', class: 'pill', 'aria-pressed': String(f.vista === k), onclick: () => { f.vista = k; f.pagina = 1; pintarSeg(); cargar(); } }, t)));
  pintarSeg();
  let tiempo;
  buscar.addEventListener('input', () => { clearTimeout(tiempo); tiempo = setTimeout(() => { f.q = buscar.value; f.pagina = 1; cargar(); }, 250); });
  filtro.addEventListener('change', () => { f.estado = filtro.value; f.pagina = 1; cargar(); });
  const casilla = (e) => h('td', { class: 'casilla', onclick: (ev) => ev.stopPropagation() }, h('input', { type: 'checkbox', checked: elegidos.has(e.id), 'aria-label': `Elegir ${e.numero_serie}`, onchange: (ev) => { if (ev.target.checked) elegidos.add(e.id); else elegidos.delete(e.id); actualizarEtiquetas(); } }));
  const lectura = (e) => (e.ultima_lectura ? `${e.ultima_lectura.contador_negro} negro${e.tipo === 'color' ? ` / ${e.ultima_lectura.contador_color} color` : ''}` : '—');
  const abrir = (e) => ({ class: 'fila', tabindex: '0', onclick: () => { location.hash = `#/equipos/${e.id}`; }, onkeydown: (ev) => { if (ev.key === 'Enter') location.hash = `#/equipos/${e.id}`; } });
  const dir = (e) => [e.domicilio, e.localidad].filter(Boolean).join(', ');
  async function cargar() {
    vaciar(cuerpo).append(cargando());
    try {
      const p = new URLSearchParams({ pagina: f.pagina, limite: f.vista === 'contrato' ? 200 : 25 }); if (f.q) p.set('q', f.q); if (f.estado) p.set('estado', f.estado); if (clienteId) p.set('cliente', clienteId);
      const r = await api(`/api/equipos?${p}`);
      vaciar(resumen).append(...['instalado', 'deposito', 'reparacion', 'baja'].map((k) => h('div', { class: 'tarjeta kpi' }, h('div', { class: 'rotulo' }, ESTADO_EQUIPO[k][0]), h('div', { class: 'valor' }, String(r.por_estado[k] ?? 0)))));
      vaciar(cuerpo);
      if (!r.items.length) { cuerpo.append(h('div', { class: 'tarjeta vacio' }, h('b', null, 'No hay equipos para mostrar'), 'Probá con otra búsqueda.')); return; }
      if (f.vista === 'contrato') {
        // Cliente › contrato › equipos con el domicilio donde está cada uno. Los que no están instalados quedan aparte.
        const grupos = new Map();
        for (const e of r.items) { const k = e.contrato_id ?? `sin-${e.estado}`; if (!grupos.has(k)) grupos.set(k, { contrato: e.contrato, cliente: e.cliente_id ? (e.nombre_comercial || e.razon_social) : null, cliente_id: e.cliente_id, contrato_id: e.contrato_id, estado: e.estado, items: [] }); grupos.get(k).items.push(e); }
        for (const g of grupos.values()) {
          cuerpo.append(h('div', { class: 'tarjeta', style: 'padding:14px 8px 6px' },
            h('div', { style: 'display:flex;justify-content:space-between;gap:12px;align-items:baseline;flex-wrap:wrap;padding:0 12px 8px' },
              h('div', null, g.contrato_id ? [h('a', { href: `#/clientes/${g.cliente_id}` }, h('b', null, g.cliente)), ' · ', h('a', { href: `#/contratos/${g.contrato_id}` }, g.contrato)] : h('b', null, ESTADO_EQUIPO[g.estado]?.[0] ?? 'Sin contrato')),
              chip(`${g.items.length} equipo${g.items.length === 1 ? '' : 's'}`, 'mudo')),
            h('table', { class: 'tarjetas' }, h('tbody', null, g.items.map((e) => h('tr', abrir(e), casilla(e),
              h('td', { 'data-rotulo': 'Equipo' }, h('div', { class: 'nombre-cliente' }, `${e.marca} ${e.modelo}`), h('div', { class: 'apoyo' }, `${e.numero_serie} · ${e.tipo}`)),
              h('td', { 'data-rotulo': 'Estado' }, chipEquipo(e.estado)),
              h('td', { 'data-rotulo': 'Dónde está' }, e.sede ?? e.ubicacion ?? '—', dir(e) && h('div', { class: 'apoyo' }, dir(e))),
              h('td', { 'data-rotulo': 'Última lectura' }, lectura(e), e.ultima_lectura && h('div', { class: 'apoyo' }, fecha(e.ultima_lectura.fecha))))))))); 
        }
        if (r.total > r.items.length) cuerpo.append(h('p', { class: 'apoyo' }, `Se muestran ${r.items.length} de ${r.total}. Usá la búsqueda para acotar.`));
        return;
      }
      cuerpo.append(h('div', { class: 'tarjeta', style: 'padding:6px 8px' }, h('table', { class: 'tarjetas' },
        h('thead', null, h('tr', null, h('th', null, ''), ['Equipo', 'Estado', 'Dónde está', 'Última lectura'].map((t) => h('th', null, t)))),
        h('tbody', null, r.items.map((e) => h('tr', abrir(e), casilla(e),
          h('td', { 'data-rotulo': 'Equipo' }, h('div', { class: 'nombre-cliente' }, `${e.marca} ${e.modelo}`), h('div', { class: 'apoyo' }, `${e.numero_serie} · ${e.tipo}`)),
          h('td', { 'data-rotulo': 'Estado' }, chipEquipo(e.estado)),
          h('td', { 'data-rotulo': 'Dónde está' }, e.cliente_id ? (e.nombre_comercial || e.razon_social) : (e.ubicacion ?? '—'), e.contrato && h('div', { class: 'apoyo' }, e.contrato), e.sede && h('div', { class: 'apoyo' }, [e.sede, dir(e)].filter(Boolean).join(' · '))),
          h('td', { 'data-rotulo': 'Última lectura' }, lectura(e), e.ultima_lectura && h('div', { class: 'apoyo' }, fecha(e.ultima_lectura.fecha)))))))));
      const paginas = Math.max(1, Math.ceil(r.total / 25));
      if (paginas > 1) cuerpo.append(h('div', { class: 'paginacion' }, h('span', { class: 'apoyo' }, `${r.total} equipos · página ${r.pagina} de ${paginas}`),
        h('div', { style: 'display:flex;gap:8px' }, h('button', { class: 'btn', disabled: r.pagina <= 1, onclick: () => { f.pagina -= 1; cargar(); } }, 'Anterior'), h('button', { class: 'btn', disabled: r.pagina >= paginas, onclick: () => { f.pagina += 1; cargar(); } }, 'Siguiente'))));
    } catch (e) { if (e.message !== 'sesion') vaciar(cuerpo).append(falla()); }
  }
  destino.append(...(clienteId ? [h('a', { href: `#/clientes/${clienteId}`, class: 'apoyo' }, '← Volver al cliente')] : []), encabezado('Equipos', clienteId ? 'Los equipos de este cliente, por contrato' : 'Por contrato, con la dirección de cada equipo', h('div', { class: 'acciones' },
    botonEtiquetas, h('a', { class: 'btn', href: '#/equipos/escanear' }, 'Escanear QR'), puede('equipos.editar') && h('a', { class: 'btn btn-principal', href: '#/equipos/nuevo' }, '+ Nuevo equipo'))),
  resumen, h('div', { class: 'herramientas' }, buscar, filtro), seg, cuerpo);
  await cargar();
}

async function vistaNuevoEquipo(destino) {
  const modelos = await api('/api/modelos');
  const modelo = h('select', { id: 'mo', required: true }, h('option', { value: '' }, 'Elegí un modelo…'), modelos.map((m) => h('option', { value: m.id }, `${m.marca} ${m.modelo} · ${m.tipo}`)));
  const serie = h('input', { id: 'se', required: true, maxlength: 80, placeholder: 'Número de serie' });
  const mMarca = h('input', { id: 'ma', placeholder: 'Marca' }); const mModelo = h('input', { id: 'mm', placeholder: 'Modelo' });
  const mTipo = h('select', { id: 'mt' }, h('option', { value: 'monocromo' }, 'Monocromo'), h('option', { value: 'color' }, 'Color'));
  const nuevoModelo = h('details', { class: 'tarjeta' }, h('summary', null, 'El modelo no está en la lista'), h('div', { class: 'dos-col', style: 'margin-top:12px' }, mMarca, mModelo), mTipo,
    h('button', { type: 'button', class: 'btn', style: 'margin-top:12px', onclick: async () => {
      try { const r = await api('/api/modelos', { metodo: 'POST', cuerpo: { marca: mMarca.value, modelo: mModelo.value, tipo: mTipo.value } }); modelo.append(h('option', { value: r.id, selected: true }, `${mMarca.value} ${mModelo.value} · ${mTipo.value}`)); modelo.value = String(r.id); nuevoModelo.open = false; } catch (e) { if (e.message !== 'sesion') nuevoModelo.append(h('div', { class: 'error' }, 'No se pudo crear el modelo (¿ya existe?).')); }
    } }, 'Crear modelo'));
  destino.append(h('a', { href: '#/equipos', class: 'apoyo' }, '← Equipos'), encabezado('Nuevo equipo', 'Entra al depósito con su código QR.'),
    formularioEnLinea({ titulo: 'Datos del equipo', campos: [campoF('Modelo', modelo, 'mo'), campoF('Número de serie', serie, 'se')], boton: 'Crear equipo',
      enviar: () => api('/api/equipos', { metodo: 'POST', cuerpo: { modelo_id: Number(modelo.value), numero_serie: serie.value } }), alExito: (r) => { location.hash = `#/equipos/${r.id}`; } }), nuevoModelo);
}

/** Corrige la fecha o el período con que quedó cargada una lectura (p. ej. una importada con la fecha del día de la importación). */
function corregirLectura(l, color, alGuardar) {
  const ERR = { contador_menor_al_anterior: (d) => `Con esa fecha la lectura quedaría después de otra más alta (${d.anterior.negro}${color ? ` / ${d.anterior.color}` : ''} del ${fecha(d.anterior.fecha)}). Revisá la fecha.`,
    contador_mayor_al_siguiente: (d) => `Con esa fecha la lectura quedaría antes de otra más baja (${d.siguiente.negro}${color ? ` / ${d.siguiente.color}` : ''} del ${fecha(d.siguiente.fecha)}). Revisá la fecha.`,
    periodo_ocupado: (d) => `Ya hay otra lectura para ${d.periodo}.`, fecha_futura: () => 'La fecha no puede ser futura.', periodo_posterior_a_la_fecha: () => 'El período no puede ser posterior a la fecha de la lectura.' };
  cajonLateral('Corregir fecha de la lectura', (cerrar) => {
    const f = h('input', { id: 'cl-f', type: 'date', value: String(l.fecha).slice(0, 10), max: new Date().toISOString().slice(0, 10) });
    const p = h('input', { id: 'cl-p', type: 'month', value: l.periodo ?? '' });
    const e = h('div', { class: 'error oculto', role: 'alert' });
    const ok = h('button', { class: 'btn btn-principal', type: 'button' }, 'Guardar corrección');
    ok.addEventListener('click', async () => {
      e.classList.add('oculto'); ok.disabled = true;
      try { await api(`/api/lecturas/${l.id}`, { metodo: 'PATCH', cuerpo: { fecha: f.value, periodo: p.value || null } }); toast('Lectura corregida'); cerrar(); alGuardar(); }
      catch (x) { if (x.message === 'sesion') return; e.textContent = ERR[x.datos?.error]?.(x.datos) ?? 'No se pudo guardar.'; e.classList.remove('oculto'); ok.disabled = false; }
    });
    return h('div', null, h('p', { class: 'apoyo' }, `Lectura ${l.contador_negro}${color ? ` / ${l.contador_color}` : ''} cargada el ${fecha(l.fecha)}.`),
      h('div', { class: 'campo' }, h('label', { for: 'cl-f' }, 'Fecha en que se tomó'), f),
      h('div', { class: 'campo' }, h('label', { for: 'cl-p' }, 'Período al que pertenece'), p, h('div', { class: 'apoyo' }, 'Dejalo vacío si es el mes de la fecha. Completalo si la toma de un mes se hizo después (ej. la de septiembre, hecha a fin de octubre).')),
      e, h('div', { class: 'acciones' }, ok));
  });
}

async function vistaEquipo(destino, id) {
  const e = await api(`/api/equipos/${id}`).catch((x) => { if (x.estado === 404) return null; throw x; });
  if (!e) { destino.append(h('div', { class: 'tarjeta vacio' }, h('b', null, 'No encontramos ese equipo'), h('a', { href: '#/equipos' }, 'Volver a equipos'))); return; }
  const color = e.tipo === 'color'; const recargar = () => navegar();
  const costoHueco = h('div');
  const dato = (k, v) => h('div', null, h('dt', null, k), h('dd', null, v ?? '—'));
  const ult = e.lecturas[0];
  const lectura = puede('equipos.editar') || puede('tickets.atender') ? (() => { const n = numIn('ln', 'Contador negro'); const c = color ? numIn('lc', 'Contador color') : null;
    return formularioEnLinea({ titulo: 'Registrar lectura de contadores', campos: [h('div', { class: 'dos-col' }, n, c)], boton: 'Guardar lectura',
      enviar: () => api(`/api/equipos/${id}/lecturas`, { metodo: 'POST', cuerpo: { contador_negro: Number(n.value), ...(c && c.value !== '' ? { contador_color: Number(c.value) } : {}) } }), alExito: recargar }); })() : null;

  let mover = null; let reemplazo = null;
  if (e.puede_editar && e.estado !== 'baja') {
    if (e.estado === 'instalado') {
      const n = numIn('rn', 'Contador negro'); const c = color ? numIn('rc', 'Contador color') : null;
      const dest = h('select', { 'aria-label': 'Destino' }, h('option', { value: 'deposito' }, 'Al depósito'), h('option', { value: 'reparacion' }, 'Al taller'));
      mover = formularioEnLinea({ titulo: 'Retirar del cliente', campos: [dest, h('div', { class: 'dos-col' }, n, c)], boton: 'Retirar equipo',
        enviar: () => api(`/api/equipos/${id}/mover`, { metodo: 'POST', cuerpo: { accion: 'retirar', destino: dest.value, contador_negro: Number(n.value), ...(c && c.value !== '' ? { contador_color: Number(c.value) } : {}) } }), alExito: recargar });
      const libres = await api('/api/equipos?estado=deposito&limite=200').then((r) => r.items).catch(() => []);
      if (libres.length && puede('costos.ver')) {
        const nuevoSel = h('select', { required: true, 'aria-label': 'Equipo de reemplazo' }, h('option', { value: '' }, 'Elegí un equipo del depósito…'), libres.map((x) => h('option', { value: x.id }, `${x.marca} ${x.modelo} · ${x.numero_serie}`)));
        const motivo = h('select', { 'aria-label': 'Motivo' }, h('option', { value: 'perdida' }, 'Sin arreglo: se da de baja'), h('option', { value: 'garantia' }, 'En garantía: vuelve al taller'));
        const rn = numIn('xn', 'Contador que sale'); const rc = color ? numIn('xc', 'Color que sale') : null; const nn = numIn('yn', 'Contador del nuevo'); const nc = color ? numIn('yc', 'Color del nuevo') : null;
        reemplazo = formularioEnLinea({ titulo: 'Reemplazar por falla', campos: [h('p', { class: 'apoyo' }, 'El contrato no cambia y el cliente no absorbe la falla: sigue con su cuota de equipo y la diferencia la carga la flota.'), nuevoSel, motivo, h('div', { class: 'dos-col' }, rn, rc), h('div', { class: 'dos-col' }, nn, nc)], boton: 'Reemplazar equipo',
          enviar: () => api(`/api/equipos/${id}/reemplazar`, { metodo: 'POST', cuerpo: { nuevo_equipo_id: Number(nuevoSel.value), motivo: motivo.value, contador_negro: Number(rn.value), ...(rc && rc.value !== '' ? { contador_color: Number(rc.value) } : {}), nuevo_contador_negro: Number(nn.value), ...(nc && nc.value !== '' ? { nuevo_contador_color: Number(nc.value) } : {}) } }), alExito: recargar });
      }
    } else {
      const contratos = await api('/api/equipos-ayuda/contratos');
      const sel = h('select', { required: true, 'aria-label': 'Contrato' }, h('option', { value: '' }, 'Elegí el cliente y contrato…'), contratos.map((c) => h('option', { value: c.id }, `${c.nombre_comercial || c.razon_social} · ${c.nombre}`)));
      const sede = h('select', { 'aria-label': 'Sede' }); const n = numIn('in', 'Contador negro inicial'); const c = color ? numIn('ic', 'Contador color inicial') : null;
      sel.addEventListener('change', () => { vaciar(sede); (contratos.find((x) => x.id === Number(sel.value))?.sedes ?? []).forEach((s) => sede.append(h('option', { value: s.id }, s.nombre))); });
      mover = formularioEnLinea({ titulo: 'Instalar en un cliente', campos: [sel, sede, h('div', { class: 'dos-col' }, n, c)], boton: 'Instalar equipo',
        enviar: () => api(`/api/equipos/${id}/mover`, { metodo: 'POST', cuerpo: { accion: 'instalar', contrato_id: Number(sel.value), ...(sede.value ? { sede_id: Number(sede.value) } : {}), contador_negro: Number(n.value), ...(c && c.value !== '' ? { contador_color: Number(c.value) } : {}) } }), alExito: recargar });
    }
  }
  destino.append(h('a', { href: '#/equipos', class: 'apoyo' }, '← Equipos'), encabezado(`${e.marca} ${e.modelo}`, `Serie ${e.numero_serie}`, chipEquipo(e.estado)),
    h('div', { class: 'rejilla dos-iguales' }, h('div', null,
      h('div', { class: 'tarjeta' }, h('dl', { class: 'datos', style: 'margin:0' }, dato('Tipo', color ? 'Color (cuenta negro y color)' : 'Monocromo'),
        dato('Cliente', e.cliente_id ? h('a', { href: `#/clientes/${e.cliente_id}` }, e.nombre_comercial || e.razon_social) : (e.ubicacion ?? '—')), dato('Sede', e.sede), dato('Contrato', e.contrato),
        dato('Última lectura', ult ? `${ult.contador_negro}${color ? ` / ${ult.contador_color}` : ''} · ${fecha(ult.fecha)}` : '—'),
        dato('Páginas entre las dos últimas', e.periodo ? `${e.periodo.negro}${color ? ` negro / ${e.periodo.color} color` : ''}` : '—'))),
      lectura, mover, reemplazo,
      h('div', { class: 'tarjeta' }, h('h2', null, 'Lecturas de contadores'), e.lecturas.length ? h('table', null, h('tbody', null, e.lecturas.map((l) => h('tr', null, h('td', null, fecha(l.fecha)), h('td', { class: 'num' }, `${l.contador_negro}${color ? ` / ${l.contador_color}` : ''}`), h('td', { class: 'apoyo' }, `${l.origen}${l.usuario ? ` · ${l.usuario}` : ''} · período ${l.periodo ?? String(l.fecha).slice(0, 7)}`), puede('contadores.cargar') && h('td', null, h('button', { class: 'btn-texto', type: 'button', onclick: () => corregirLectura(l, color, recargar) }, 'Corregir fecha')))))) : h('p', { class: 'apoyo' }, 'Todavía no hay lecturas.')),
      h('div', { class: 'tarjeta' }, h('h2', null, 'Tickets'), e.tickets.length ? h('ul', { class: 'lista' }, e.tickets.map((t) => h('li', null, h('a', { href: `#/tickets/${t.id}` }, `${t.numero} · ${t.asunto}`), chipTicket(t.estado)))) : h('p', { class: 'apoyo' }, 'Sin tickets.'))),
    h('div', null,
      costoHueco,
      h('div', { class: 'tarjeta etiqueta-qr' }, h('h2', null, 'Etiqueta para el equipo'), etiquetaSoporte(e), h('div', { class: 'apoyo', style: 'margin-top:8px' }, 'Autoadhesiva de 90 × 58 mm. El cliente la escanea y le llega a WhatsApp de soporte con el serie ya cargado.'),
        h('button', { class: 'btn', type: 'button', style: 'margin-top:10px', onclick: () => imprimirEtiquetas() }, 'Imprimir etiqueta')),
      h('div', { class: 'tarjeta' }, h('h2', null, 'Dónde estuvo'), e.asignaciones.length ? e.asignaciones.map((a) => h('div', { class: `linea ${a.hasta ? '' : 'vigente'}` }, h('b', null, a.nombre_comercial || a.razon_social),
        h('div', { class: 'apoyo' }, `${fecha(a.desde)} → ${a.hasta ? fecha(a.hasta) : 'hoy'}${a.sede ? ` · ${a.sede}` : ''}`), h('div', { class: 'apoyo' }, `Contador inicial ${a.contador_inicial_negro}${a.contador_final_negro != null ? ` · final ${a.contador_final_negro}` : ''}`)))
        : h('p', { class: 'apoyo' }, 'Nunca estuvo instalado.'), e.movimientos.map((m) => h('div', { class: 'apoyo' }, `${fecha(m.fecha)} · ${m.motivo ?? 'Movimiento'}${m.usuario ? ` (${m.usuario})` : ''}`))))));
  eqn.tarjetaCosto(id).then((t) => { if (t) costoHueco.replaceWith(t); }).catch(() => {}); // el hueco ya está en pantalla
}

async function vistaInsumos(destino) {
  const r = await api('/api/insumos'); const edita = puede('insumos.mover');
  const buscar = h('input', { type: 'search', placeholder: 'Buscar por nombre, código o modelo…', 'aria-label': 'Buscar insumo', autocomplete: 'off' });
  const buscador = h('div', { class: 'tarjeta herramientas', style: 'display:flex;gap:12px;align-items:center;flex-wrap:wrap' }, buscar); const cuenta = h('span', { class: 'apoyo', role: 'status' }); buscador.append(cuenta); const zona = h('div'); const NIVEL = { sin_stock: ['Sin stock', 'malo'], bajo: ['Bajo el mínimo', 'aviso'], ok: ['Normal', 'ok'] };
  destino.append(encabezado('Insumos', 'Stock según los movimientos registrados', edita && h('div', { class: 'acciones' }, h('a', { class: 'btn', href: '#/insumos/nuevo' }, '+ Nuevo insumo'), puede('remitos.crear') && h('a', { class: 'btn btn-principal', href: '#/remitos/nuevo' }, 'Nueva entrega (remito)'))),
    h('div', { class: 'rejilla kpis' }, h('div', { class: 'tarjeta kpi' }, h('div', { class: 'rotulo' }, 'Insumos'), h('div', { class: 'valor' }, String(r.items.length))),
      h('div', { class: `tarjeta kpi ${r.sin_stock ? 'alerta' : ''}` }, h('div', { class: 'rotulo' }, 'Sin stock'), h('div', { class: 'valor' }, String(r.sin_stock))),
      h('div', { class: `tarjeta kpi ${r.bajo_minimo ? 'alerta' : ''}` }, h('div', { class: 'rotulo' }, 'Bajo el mínimo'), h('div', { class: 'valor' }, String(r.bajo_minimo)))),
    buscador, zona);
  const sinTildes = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const claves = r.items.map((i) => ({ i, texto: sinTildes([i.descripcion, i.codigo, i.tipo, ...(i.modelos_compatibles ?? [])].join(' ')) }));
  const pintar = () => {
    const palabras = sinTildes(buscar.value).split(/\s+/).filter(Boolean);
    const lista = claves.filter((c) => palabras.every((w) => c.texto.includes(w))).map((c) => c.i);
    cuenta.textContent = palabras.length ? `${lista.length} de ${r.items.length} insumos` : '';
    vaciar(zona).append(
lista.length ? h('div', { class: 'tarjeta', style: 'padding:6px 8px' }, h('table', { class: 'tarjetas' }, h('thead', null, h('tr', null, ['Insumo', 'Stock', 'Mínimo', 'Nivel'].map((t, k) => h('th', { class: k && k < 3 ? 'num' : '' }, t)))),
      h('tbody', null, lista.map((i) => h('tr', { class: 'fila', tabindex: '0', onclick: () => { location.hash = `#/insumos/${i.id}`; }, onkeydown: (ev) => { if (ev.key === 'Enter') location.hash = `#/insumos/${i.id}`; } },
        h('td', { 'data-rotulo': 'Insumo' }, h('div', { class: 'nombre-cliente' }, i.descripcion), h('div', { class: 'apoyo' }, i.codigo)), h('td', { class: 'num', 'data-rotulo': 'Stock' }, i.stock), h('td', { class: 'num', 'data-rotulo': 'Mínimo' }, i.stock_minimo), h('td', { 'data-rotulo': 'Nivel' }, chip(...NIVEL[i.nivel]))))))) : palabras.length ? h('div', { class: 'tarjeta vacio' }, h('b', null, 'No encontramos insumos con esa búsqueda'), 'Probá con otra palabra o con el código.') : h('div', { class: 'tarjeta vacio' }, h('b', null, 'Todavía no hay insumos'), 'Cargá el primero para empezar a llevar stock.'));
  };
  buscar.addEventListener('input', pintar);
  buscar.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { buscar.value = ''; pintar(); } });
  pintar();
}

async function vistaInsumo(destino, id) {
  const i = await api(`/api/insumos/${id}`).catch((x) => { if (x.estado === 404) return null; throw x; });
  if (!i) { destino.append(h('div', { class: 'tarjeta vacio' }, h('b', null, 'No encontramos ese insumo'), h('a', { href: '#/insumos' }, 'Volver'))); return; }
  const tipo = h('select', { 'aria-label': 'Tipo' }, h('option', { value: 'entrada' }, 'Entrada (compra o devolución)'), h('option', { value: 'ajuste' }, 'Ajuste de inventario (+/−)'));
  const cant = h('input', { type: 'number', step: 1, required: true, placeholder: 'Cantidad', 'aria-label': 'Cantidad' }); const motivo = h('input', { required: true, maxlength: 255, placeholder: 'Motivo', 'aria-label': 'Motivo' });
  const MOV = { entrada: 'Entrada', salida: 'Salida', ajuste: 'Ajuste' };
  const costoIn = h('input', { type: 'number', min: 0, step: '0.01', inputmode: 'decimal', value: i.costo_referencia ?? '', placeholder: 'Sin cargar' }); const monedaIn = h('select', null, ['USD', 'ARS'].map((m) => h('option', { value: m, selected: (i.moneda ?? 'USD') === m }, m === 'USD' ? 'Dólares (USD)' : 'Pesos (ARS)')));
  destino.append(h('a', { href: '#/insumos', class: 'apoyo' }, '← Insumos'), encabezado(i.descripcion, i.codigo, chip(`Stock ${i.stock}`, i.stock <= 0 ? 'malo' : i.stock < i.stock_minimo ? 'aviso' : 'ok')),
    puede('insumos.mover') && formularioEnLinea({ titulo: 'Registrar movimiento', campos: [tipo, h('div', { class: 'dos-col' }, cant, motivo)], boton: 'Guardar',
      enviar: () => api(`/api/insumos/${id}/movimientos`, { metodo: 'POST', cuerpo: { tipo: tipo.value, cantidad: Number(cant.value), motivo: motivo.value } }), alExito: () => navegar() }),
    puede('costos.cargar') && formularioEnLinea({ titulo: 'Costo de referencia', campos: [h('p', { class: 'apoyo', style: 'margin:0' }, 'Cada vez que sale este insumo en un remito para un cliente, su costo se suma al negocio de ese cliente.'),
      h('div', { class: 'dos-col' }, campoF('Costo por unidad', costoIn, ''), campoF('Moneda', monedaIn, ''))], boton: 'Guardar costo',
      enviar: () => api(`/api/insumos/${id}/costo`, { metodo: 'PATCH', cuerpo: { costo_referencia: costoIn.value === '' ? null : Number(costoIn.value), moneda: monedaIn.value } }), alExito: () => { toast('Costo guardado'); navegar(); } }),
    !puede('costos.cargar') && puede('costos.ver') && i.costo_referencia != null && h('p', { class: 'apoyo' }, `Costo de referencia: ${i.moneda === 'ARS' ? '$' : 'USD'} ${Number(i.costo_referencia).toLocaleString('es-AR')}`),
    h('div', { class: 'tarjeta', style: 'margin-top:16px' }, h('h2', null, 'Movimientos'), i.movimientos.length ? h('table', null, h('tbody', null, i.movimientos.map((m) => h('tr', null, h('td', null, cuando(m.fecha)), h('td', null, MOV[m.tipo]),
      h('td', { class: 'num' }, `${m.tipo === 'salida' ? '−' : m.cantidad > 0 ? '+' : ''}${m.cantidad}`), h('td', { class: 'apoyo' }, [m.motivo, m.remito && `remito ${m.remito}`, m.usuario].filter(Boolean).join(' · ')))))) : h('p', { class: 'apoyo' }, 'Sin movimientos.')));
}

async function vistaNuevoInsumo(destino) {
  const cod = h('input', { required: true, maxlength: 60, placeholder: 'Código' }); const des = h('input', { required: true, maxlength: 200, placeholder: 'Descripción' }); const min = numIn('mi', 'Stock mínimo');
  destino.append(h('a', { href: '#/insumos', class: 'apoyo' }, '← Insumos'), encabezado('Nuevo insumo'),
    formularioEnLinea({ titulo: 'Datos', campos: [campoF('Código', cod, ''), campoF('Descripción', des, ''), campoF('Stock mínimo (avisa cuando baja de acá)', min, 'mi')], boton: 'Crear insumo',
      enviar: () => api('/api/insumos', { metodo: 'POST', cuerpo: { codigo: cod.value, descripcion: des.value, stock_minimo: Number(min.value || 0) } }), alExito: (r) => { location.hash = `#/insumos/${r.id}`; } }));
}

/* ---------- facturación y cobranzas ---------- */
Object.assign(ERRORES, {
  sin_cotizacion: 'Todavía no hay cotización del dólar cargada.', no_es_borrador: 'La factura ya no es un borrador.', tiene_cobros: 'Tiene cobros aplicados: no se puede anular.',
  factura_no_cobrable: 'Esa factura no admite cobros.', moneda_distinta: 'El cobro tiene que ser en la misma moneda de la factura.', supera_saldo: 'El importe supera el saldo de la factura.',
  fecha_futura: 'La fecha no puede ser futura.', no_se_puede_anular: 'Esa factura no se puede anular.', aplicado_supera_cobro: 'Lo aplicado supera el importe del cobro.',
  contrato_invalido: 'El contrato no es de ese cliente.', factura_invalida: 'La factura no corresponde a ese cliente.', sin_items: 'Agregá al menos un renglón.',
});
const ESTADO_FACTURA = { borrador: ['Borrador', 'info'], emitida: ['Emitida', 'aviso'], cobrada_parcial: ['Cobro parcial', 'aviso'], cobrada: ['Cobrada', 'ok'], anulada: ['Anulada', 'mudo'] };
const chipFactura = (f) => h('span', null, chip(...(ESTADO_FACTURA[f.estado] ?? [f.estado, 'mudo'])), f.clase === 'interno' && [' ', chip('Sin comprobante', 'mudo')]);
const CHIP_ENVIO = { pendiente: ['Sin enviar al cliente', 'aviso'], enviado: ['Enviada al cliente', 'ok'], manual: ['Enviada a mano', 'ok'] };
const chipEnvio = (envio) => (envio ? chip(...CHIP_ENVIO[envio]) : null);
const hoyAR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const mesActual = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 7);
const mesAnterior = () => { const [a, m] = mesActual().split('-').map(Number); return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`; };
const nombreMes = (p) => `${mesCorto(p)} ${p.slice(0, 4)}`;
const verFactura = (id) => { location.hash = `#/facturacion/factura/${id}`; };
const filaClic = (fn) => ({ class: 'fila', tabindex: '0', onclick: fn, onkeydown: (ev) => { if (ev.key === 'Enter') fn(); } });

function pestanasFact(activa) {
  const t = [['liquidacion', 'Liquidación del mes', puede('facturas.emitir')], ['facturas', 'Facturas', true]].filter((x) => x[2]);
  return h('div', { class: 'pestanas no-imprimir' }, t.map(([k, txt]) => h('button', { type: 'button', class: k === activa ? 'activa' : '', onclick: () => { location.hash = `#/facturacion/${k}`; } }, txt)));
}

async function vistaFacturacion(destino, tab) {
  if (tab === 'cobranzas') { location.replace('#/cobranzas'); return; }
  const tabs = ['liquidacion', 'facturas'];
  if (!tabs.includes(tab) || (tab === 'liquidacion' && !puede('facturas.emitir'))) tab = puede('facturas.emitir') ? 'liquidacion' : 'facturas';
  destino.append(encabezado('Facturación', 'Todo en USD neto de IVA; el IVA se suma al facturar.',
    puede('facturas.emitir') && h('div', { class: 'acciones' }, h('a', { class: 'btn', href: '#/facturacion/nueva' }, '+ Venta directa'))), pestanasFact(tab));
  const avisoIpc = h('div'); destino.append(avisoIpc);
  api('/api/ajustes-ipc').then((d) => {
    const n = d.items.filter((x) => x.aviso).length; if (!n) return;
    avisoIpc.append(h('div', { class: 'alerta-item aviso', style: 'margin-bottom:16px' }, h('b', null, `${n} contrato${n === 1 ? '' : 's'} para ajustar por IPC. `), 'Antes de facturar, fijate si cambian los precios del mes. ', h('a', { href: '#/ajustes-ipc' }, 'Ver ajustes')));
  }).catch(() => {});
  const cuerpo = h('div'); destino.append(cuerpo);
  if (tab === 'liquidacion') await tabLiquidacion(cuerpo); else await tabFacturas(cuerpo);
}

async function tabLiquidacion(dest) {
  const per = h('input', { type: 'month', value: mesAnterior(), 'aria-label': 'Período' });
  const sinC = h('input', { type: 'checkbox', id: 'sinc', style: 'width:auto;min-height:0' });
  const zona = h('div'); const mensaje = h('div');
  const cargar = async () => {
    vaciar(zona).append(cargando());
    const r = await api(`/api/facturacion/liquidacion?periodo=${per.value}&sin_contadores=${sinC.checked}`).catch(() => null);
    if (!r) { vaciar(zona).append(falla()); return; }
    const sel = new Set(r.filas.filter((f) => f.estado === 'completo' && !f.factura_id).map((f) => f.contrato_id));
    const boton = h('button', { class: 'btn btn-principal', type: 'button' });
    const rotulo = () => { boton.textContent = `Generar borradores (${sel.size})`; boton.disabled = !sel.size; };
    boton.addEventListener('click', async () => {
      boton.disabled = true;
      try {
        const g = await api('/api/facturacion/generar', { metodo: 'POST', cuerpo: { periodo: per.value, contrato_ids: [...sel], sin_contadores: sinC.checked } });
        vaciar(mensaje).append(h('div', { class: 'tarjeta ok-caja' }, `Se crearon ${g.creadas.length} borradores. `, h('a', { href: '#/facturacion/facturas' }, 'Verlos en Facturas'), g.saltadas.length ? ` · ${g.saltadas.length} quedaron afuera.` : ''));
        await cargar();
      } catch (e) { if (e.message !== 'sesion') { vaciar(mensaje).append(h('div', { class: 'error' }, msgError(e))); boton.disabled = false; } }
    });
    rotulo();
    const totalUsd = r.filas.filter((f) => !f.interno).reduce((s, f) => s + (f.neto_usd || 0), 0);
    const ESTADOS = (f) => f.factura_id ? chip(f.factura_estado === 'borrador' ? 'Borrador creado' : 'Ya facturado', 'ok') : f.solo_abono ? chip('Solo abono', 'aviso') : f.estado === 'completo' ? chip('Listo', 'ok') : f.estado === 'incompleto' ? chip('Faltan lecturas', 'aviso') : chip('Sin condiciones', 'malo');
    vaciar(zona).append(
      h('div', { class: 'rejilla kpis' }, h('div', { class: 'tarjeta kpi' }, h('div', { class: 'rotulo' }, 'Contratos del período'), h('div', { class: 'valor' }, String(r.filas.length))),
        h('div', { class: 'tarjeta kpi' }, h('div', { class: 'rotulo' }, 'A facturar (USD neto)'), h('div', { class: 'valor' }, usd(totalUsd))),
        h('div', { class: 'tarjeta kpi' }, h('div', { class: 'rotulo' }, 'Cotización BNA'), h('div', { class: 'valor' }, r.cotizacion ? `$ ${Number(r.cotizacion.valor).toLocaleString('es-AR')}` : '—'))),
      r.filas.length ? h('div', { class: 'tarjeta', style: 'padding:6px 8px;margin-top:16px' }, h('table', { class: 'tarjetas' },
        h('thead', null, h('tr', null, h('th', null, ''), ['Cliente / contrato', 'Consumo N / C', 'Excedente N / C', 'Neto', 'Estado'].map((t, k) => h('th', { class: k > 0 && k < 4 ? 'num' : '' }, t)))),
        h('tbody', null, r.filas.map((f) => {
          const ok = f.estado === 'completo' && !f.factura_id;
          const caja = h('input', { type: 'checkbox', disabled: !ok, checked: ok && sel.has(f.contrato_id), 'aria-label': 'Incluir', onchange: (ev) => { if (ev.target.checked) sel.add(f.contrato_id); else sel.delete(f.contrato_id); rotulo(); } });
          return h('tr', null, h('td', null, caja),
            h('td', { 'data-rotulo': 'Cliente' }, h('div', { class: 'nombre-cliente' }, f.cliente), h('div', { class: 'apoyo' }, `${f.contrato}${f.factor < 1 ? ` · prorrateo ${Math.round(f.factor * 100)}%` : ''}${f.interno ? ' · sin comprobante' : ''}`)),
            h('td', { class: 'num', 'data-rotulo': 'Consumo' }, f.estado === 'sin_condiciones' ? '—' : `${f.consumo_negro} / ${f.consumo_color}`),
            h('td', { class: 'num', 'data-rotulo': 'Excedente' }, f.estado === 'sin_condiciones' ? '—' : `${f.excedente_negro} / ${f.excedente_color}`),
            h('td', { class: 'num', 'data-rotulo': 'Neto' }, f.estado === 'sin_condiciones' ? '—' : monto(f.neto, f.moneda)),
            h('td', { 'data-rotulo': 'Estado' }, ESTADOS(f),
              f.estado !== 'sin_condiciones' && !f.factura_id && h('div', { class: 'apoyo' }, f.contadores.total ? `Contadores ${f.contadores.cargados} de ${f.contadores.total}` : 'Sin equipos instalados'),
              (f.estado === 'incompleto' || f.solo_abono) && h('div', { class: 'apoyo' }, `Faltan: ${f.faltan.map((x) => x.serie ?? x).join(', ')} · `, h('a', { href: `#/contadores/${per.value}/${f.cliente_id}` }, 'Cargar contadores')),
              f.solo_abono && h('div', { class: 'apoyo' }, 'Se factura solo el abono: el consumo de este mes se sumará a la próxima lectura.')));
        })))) : h('div', { class: 'tarjeta vacio', style: 'margin-top:16px' }, h('b', null, 'No hay contratos para liquidar en ese período')),
      h('div', { class: 'acciones', style: 'margin-top:16px' }, boton));
  };
  dest.append(h('div', { class: 'tarjeta herramientas', style: 'display:flex;gap:16px;flex-wrap:wrap;align-items:center' }, h('label', null, 'Período ', per), h('label', null, sinC, ' Permitir facturar los que no tienen contadores (solo abono)'),
    h('button', { class: 'btn', type: 'button', onclick: cargar }, 'Calcular')), mensaje, zona);
  per.addEventListener('change', cargar); sinC.addEventListener('change', cargar);
  await cargar();
}

async function tabFacturas(dest) {
  const est = h('select', { 'aria-label': 'Estado' }, [['', 'Todas'], ['borrador', 'Borradores'], ['por_cobrar', 'Por cobrar'], ['cobrada', 'Cobradas'], ['anulada', 'Anuladas']].map(([v, t]) => h('option', { value: v }, t)));
  const envf = h('select', { 'aria-label': 'Envío al cliente' }, [['', 'Envío: todas'], ['pendiente', 'Sin enviar al cliente']].map(([v, t]) => h('option', { value: v }, t)));
  const per = h('input', { type: 'month', 'aria-label': 'Período' }); const q = h('input', { type: 'search', placeholder: 'Cliente o número', 'aria-label': 'Buscar' });
  const zona = h('div'); let pagina = 1;
  const cargar = async () => {
    vaciar(zona).append(cargando());
    const p = new URLSearchParams({ pagina }); if (est.value) p.set('estado', est.value); if (envf.value) p.set('envio', envf.value); if (per.value) p.set('periodo', per.value); if (q.value.trim()) p.set('q', q.value.trim());
    const r = await api(`/api/facturas?${p}`).catch(() => null);
    if (!r) { vaciar(zona).append(falla()); return; }
    const paginas = Math.max(1, Math.ceil(r.total / 25));
    agregar(vaciar(zona), [r.items.length ? h('div', { class: 'tarjeta', style: 'padding:6px 8px' }, h('table', { class: 'tarjetas' },
      h('thead', null, h('tr', null, ['Cliente', 'Período', 'Comprobante', 'Total', 'Saldo', 'Estado'].map((t, k) => h('th', { class: k === 3 || k === 4 ? 'num' : '' }, t)))),
      h('tbody', null, r.items.map((f) => h('tr', filaClic(() => verFactura(f.id)),
        h('td', { 'data-rotulo': 'Cliente' }, h('div', { class: 'nombre-cliente' }, f.cliente)), h('td', { 'data-rotulo': 'Período' }, nombreMes(f.periodo)),
        h('td', { 'data-rotulo': 'Comprobante' }, f.numero ?? (f.estado === 'borrador' ? '—' : 's/n'), f.tiene_comprobante && [' ', chip('PDF', 'info')], f.fecha_emision && h('div', { class: 'apoyo' }, fecha(f.fecha_emision))),
        h('td', { class: 'num', 'data-rotulo': 'Total' }, monto(f.total, f.moneda)), h('td', { class: 'num', 'data-rotulo': 'Saldo' }, f.estado === 'borrador' || f.estado === 'anulada' ? '—' : monto(f.saldo, f.moneda)),
        h('td', { 'data-rotulo': 'Estado' }, chipFactura(f), f.envio && h('div', { style: 'margin-top:4px' }, chipEnvio(f.envio)))))))) : h('div', { class: 'tarjeta vacio' }, h('b', null, 'No hay facturas con esos filtros')),
    paginas > 1 && h('div', { class: 'acciones', style: 'margin-top:12px;align-items:center' }, h('button', { class: 'btn', type: 'button', disabled: pagina <= 1, onclick: () => { pagina -= 1; cargar(); } }, '← Anterior'),
      h('span', { class: 'apoyo' }, ` Página ${pagina} de ${paginas} `), h('button', { class: 'btn', type: 'button', disabled: pagina >= paginas, onclick: () => { pagina += 1; cargar(); } }, 'Siguiente →'))]);
  };
  const nuevoFiltro = () => { pagina = 1; cargar(); };
  [est, envf, per].forEach((el) => el.addEventListener('change', nuevoFiltro)); q.addEventListener('input', () => { clearTimeout(q._t); q._t = setTimeout(nuevoFiltro, 300); });
  dest.append(h('div', { class: 'tarjeta herramientas', style: 'display:flex;gap:12px;flex-wrap:wrap;align-items:center' }, est, envf, per, q), zona);
  await cargar();
}

async function vistaFactura(destino, id) {
  const f = await api(`/api/facturas/${id}`).catch((x) => { if (x.estado === 404) return null; throw x; });
  if (!f) { destino.append(h('div', { class: 'tarjeta vacio' }, h('b', null, 'No encontramos esa factura'), h('a', { href: '#/facturacion/facturas' }, 'Volver'))); return; }
  const edita = puede('facturas.emitir'); const borrador = f.estado === 'borrador'; const porCobrar = f.estado === 'emitida' || f.estado === 'cobrada_parcial';
  const cli = f.cliente.nombre_comercial || f.cliente.razon_social; const recargar = () => navegar();
  const titulo = f.numero ? `Factura ${f.numero}` : borrador ? 'Borrador de factura' : f.clase === 'interno' ? 'Cuenta sin comprobante' : 'Factura';
  const delItem = (it) => h('button', { type: 'button', class: 'rapido', 'aria-label': 'Quitar renglón', onclick: async () => { await api(`/api/facturas/${f.id}/items/${it.id}`, { metodo: 'DELETE' }); recargar(); } }, '✕');
  destino.append(h('a', { href: '#/facturacion/facturas', class: 'apoyo no-imprimir' }, '← Facturas'), encabezado(titulo, `${cli} · ${nombreMes(f.periodo)}${f.contrato ? ` · ${f.contrato}` : ''}`, chipFactura(f)),
    h('div', { class: 'tarjeta' }, h('dl', { class: 'datos' },
      h('div', null, h('dt', null, 'Cliente'), h('dd', null, `${cli}${f.cliente.cuit ? ` · ${f.cliente.cuit}` : ''}`)),
      h('div', null, h('dt', null, 'Emisor'), h('dd', null, f.entidad ? `${f.entidad.razon_social} · ${f.entidad.cuit}` : 'Sin comprobante', edita && !borrador && f.estado !== 'anulada' && (() => {
        const sel = h('select', { 'aria-label': 'Emisor' }, h('option', { value: '' }, f.entidad ? 'Cambiar emisor…' : 'Asignar emisor…'));
        api('/api/entidades-facturantes').then((x) => x.items.forEach((e) => sel.append(h('option', { value: e.id }, e.razon_social))));
        sel.onchange = async () => { if (!sel.value) return; try { await api(`/api/facturas/${f.id}/emisor`, { metodo: 'PATCH', cuerpo: { entidad_facturante_id: Number(sel.value) } }); recargar(); } catch { sel.value = ''; } };
        return h('div', { class: 'no-imprimir' }, sel);
      })())),
      h('div', null, h('dt', null, 'Emisión'), h('dd', null, f.fecha_emision ? `${fecha(f.fecha_emision)}${f.fecha_emision_estimada ? ' (estimada)' : ''}` : '—')),
      f.vencimiento && h('div', null, h('dt', null, 'Vencimiento'), h('dd', null, fecha(f.vencimiento))),
      f.tipo_cambio && h('div', null, h('dt', null, 'Cotización BNA usada'), h('dd', null, `$ ${f.tipo_cambio.toLocaleString('es-AR')}`))),
    h('table', { style: 'margin-top:16px' }, h('thead', null, h('tr', null, h('th', null, 'Concepto'), h('th', { class: 'num' }, 'Cant.'), h('th', { class: 'num' }, 'Precio'), h('th', { class: 'num' }, 'Subtotal'), borrador && edita && h('th', null, ''))),
      h('tbody', null, f.items.map((i) => h('tr', null, h('td', null, i.descripcion, i.bonificacion ? [' ', chip('Bonificación', 'info')] : null), h('td', { class: 'num' }, i.cantidad.toLocaleString('es-AR')), h('td', { class: 'num' }, monto(i.precio_unitario, f.moneda)), h('td', { class: 'num' }, monto(i.subtotal, f.moneda)), borrador && edita && h('td', null, delItem(i)))))),
    h('div', { style: 'text-align:right;margin-top:12px' }, h('div', null, `Neto ${monto(f.neto, f.moneda)}`), f.iva > 0 && h('div', null, `IVA 21% ${monto(f.iva, f.moneda)}`), h('div', null, h('b', null, `Total ${monto(f.total, f.moneda)}`)),
      f.neto_usd != null && f.moneda === 'ARS' && h('div', { class: 'apoyo' }, `Equivale a ${usd2(f.neto_usd)} neto`),
      !borrador && f.estado !== 'anulada' && h('div', { class: 'apoyo' }, `Cobrado ${monto(f.cobrado, f.moneda)} · Saldo ${monto(f.saldo, f.moneda)}`))));

  if (borrador && edita) {
    const tipo = h('select', { 'aria-label': 'Tipo' }, ['servicio', 'insumo', 'equipo', 'abono', 'excedente', 'otro'].map((t) => h('option', { value: t }, t[0].toUpperCase() + t.slice(1))), h('option', { value: 'bonificacion' }, 'Bonificación / descuento'));
    const des = h('input', { required: true, maxlength: 200, placeholder: 'Concepto', 'aria-label': 'Concepto' }); const cant = h('input', { type: 'number', step: 'any', min: 0, value: 1, 'aria-label': 'Cantidad' }); const pre = h('input', { type: 'number', step: 'any', min: 0, required: true, placeholder: 'Precio unitario', 'aria-label': 'Precio' });
    const fe = h('input', { type: 'date', value: new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), 'aria-label': 'Fecha de emisión' }); const nu = h('input', { maxlength: 20, placeholder: 'N° de comprobante (opcional)', 'aria-label': 'Número' }); const ve = h('input', { type: 'date', 'aria-label': 'Vencimiento' });
    destino.append(formularioEnLinea({ titulo: 'Agregar renglón', campos: [h('div', { class: 'dos-col' }, tipo, des), h('div', { class: 'dos-col' }, cant, pre)], boton: 'Agregar',
      enviar: () => api(`/api/facturas/${f.id}/items`, { metodo: 'POST', cuerpo: { tipo: tipo.value === 'bonificacion' ? 'otro' : tipo.value, ...(tipo.value === 'bonificacion' ? { bonificacion: true } : {}), descripcion: des.value, cantidad: Number(cant.value), precio_unitario: Number(pre.value) } }), alExito: recargar }),
    h('div', { style: 'height:16px' }),
    formularioEnLinea({ titulo: f.clase === 'interno' || !f.entidad_facturante_id ? 'Confirmar' : 'Emitir', campos: [h('div', { class: 'dos-col' }, campoF('Fecha de emisión', fe, ''), campoF('Vencimiento (opcional)', ve, '')), nu], boton: 'Emitir',
      enviar: () => api(`/api/facturas/${f.id}/emitir`, { metodo: 'POST', cuerpo: { fecha_emision: fe.value, ...(nu.value.trim() ? { numero: nu.value.trim() } : {}), ...(ve.value ? { vencimiento: ve.value } : {}) } }), alExito: recargar }),
    h('div', { class: 'acciones', style: 'margin-top:12px' }, h('button', { class: 'btn', type: 'button', onclick: async () => { if (!window.confirm('¿Eliminar este borrador?')) return; await api(`/api/facturas/${f.id}`, { metodo: 'DELETE' }); location.hash = '#/facturacion/facturas'; } }, 'Eliminar borrador')));
  }

  if (f.cobros.length) destino.append(h('div', { class: 'tarjeta', style: 'margin-top:16px' }, h('h2', null, 'Cobros'), h('table', null, h('tbody', null, f.cobros.map((c) => h('tr', null, h('td', null, fecha(c.fecha_cobro)), h('td', null, c.medio), h('td', { class: 'apoyo' }, c.referencia ?? ''), h('td', { class: 'num' }, monto(c.importe, f.moneda))))))));

  if (porCobrar && puede('cobros.registrar')) {
    const fe = h('input', { type: 'date', value: new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), 'aria-label': 'Fecha' }); const imp = h('input', { type: 'number', step: '0.01', min: 0, value: f.saldo, required: true, 'aria-label': 'Importe' });
    const medio = h('select', { 'aria-label': 'Medio' }, ['transferencia', 'efectivo', 'cheque', 'mercadopago', 'otro'].map((m) => h('option', { value: m }, m))); const ref = h('input', { maxlength: 120, placeholder: 'Referencia (opcional)', 'aria-label': 'Referencia' });
    destino.append(h('div', { style: 'height:16px' }), formularioEnLinea({ titulo: 'Registrar cobro', campos: [h('div', { class: 'dos-col' }, campoF('Fecha', fe, ''), campoF(`Importe (${f.moneda})`, imp, '')), h('div', { class: 'dos-col' }, medio, ref)], boton: 'Registrar cobro',
      enviar: () => api('/api/cobros', { metodo: 'POST', cuerpo: { cliente_id: f.cliente_id, fecha_cobro: fe.value, medio: medio.value, importe: Number(imp.value), moneda: f.moneda, ...(ref.value.trim() ? { referencia: ref.value.trim() } : {}), aplicaciones: [{ factura_id: f.id, importe: Number(imp.value) }] } }), alExito: recargar }));
  }
  if (porCobrar && edita && !f.cobros.length) {
    const mot = h('input', { required: true, minlength: 3, maxlength: 255, placeholder: 'Motivo de la anulación', 'aria-label': 'Motivo' });
    destino.append(h('div', { style: 'height:16px' }), formularioEnLinea({ titulo: 'Anular', campos: [mot], boton: 'Anular factura', enviar: () => api(`/api/facturas/${f.id}/anular`, { metodo: 'POST', cuerpo: { motivo: mot.value } }), alExito: recargar }));
  }

  if (f.envio.aplica) {
    const e = f.envio; const MANUAL = (quitar) => cajonLateral('Registrar envío manual', (cerrar) => {
      const fe = h('input', { type: 'date', id: 'env-fecha', value: hoyAR(), max: hoyAR(), required: true }); const nota = h('input', { id: 'env-nota', maxlength: 200, placeholder: 'Ej.: por WhatsApp a Marcela' });
      return formularioEnLinea({ titulo: 'Envío a mano', campos: [campoF('Fecha en que se envió', fe, 'env-fecha'), campoF('Nota (opcional)', nota, 'env-nota')], boton: 'Registrar envío',
        enviar: () => api(`/api/facturas/${f.id}/envio-manual`, { metodo: 'POST', cuerpo: { fecha: fe.value, ...(nota.value.trim() ? { nota: nota.value.trim() } : {}) } }), alExito: () => { cerrar(); toast('Envío registrado'); recargar(); } });
    });
    const texto = e.estado === 'enviado' ? `Se le envió por mail el ${fecha(e.el)}${e.destinatarios.length ? ` a ${e.destinatarios.join(', ')}` : ''}.`
      : e.estado === 'manual' ? `Se le envió a mano el ${fecha(e.el)}${e.nota ? ` (${e.nota})` : ''}${e.por ? ` · lo asentó ${e.por}` : ''}.` : 'Todavía no se le envió esta factura al cliente.';
    destino.append(h('div', { class: 'tarjeta no-imprimir', style: 'margin-top:16px' }, h('h2', null, 'Envío al cliente'),
      h('div', { style: 'display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap' }, h('div', null, chipEnvio(e.estado), h('p', { class: 'apoyo', style: 'margin-top:8px' }, texto)),
        edita && h('div', { class: 'acciones' },
          e.estado === 'pendiente' && h('button', { class: 'btn', type: 'button', onclick: () => MANUAL() }, 'Registrar envío manual'),
          e.estado === 'manual' && h('button', { class: 'btn', type: 'button', onclick: async () => { if (!window.confirm('¿Quitar el registro de envío manual?')) return; await api(`/api/facturas/${f.id}/envio-manual`, { metodo: 'DELETE' }); toast('Registro quitado'); recargar(); } }, 'Quitar registro')))));
  }

  if (f.estado !== 'anulada' && (f.comprobante || edita)) {
    const archivo = h('input', { type: 'file', accept: 'application/pdf,.pdf', 'aria-label': 'Archivo PDF del comprobante' }); const err = h('div', { class: 'error oculto', role: 'alert' });
    const MSG = { no_es_pdf: 'El archivo no es un PDF.', archivo_muy_grande: 'El PDF pesa más de 10 MB.', archivo_invalido: 'No se pudo leer el archivo.', factura_anulada: 'La factura está anulada.' };
    const subir = h('button', { class: 'btn btn-principal', type: 'button' }, f.comprobante ? 'Reemplazar PDF' : 'Subir PDF');
    const avisarChk = h('input', { type: 'checkbox', id: 'avisar-cli', checked: !f.comprobante && f.destinatarios_aviso.length > 0, disabled: !f.destinatarios_aviso.length, style: 'width:auto;min-height:0' });
    const anexoChk = h('input', { type: 'checkbox', id: 'anexo-cli', checked: Boolean(f.contrato), disabled: !f.contrato, style: 'width:auto;min-height:0' });
    const ESTADOS_AVISO = { enviado: 'Enviado', error: 'No salió', sin_destinatarios: 'Sin destinatarios', sin_mail: 'Mail sin configurar' };
    const vista = h('button', { class: 'btn', type: 'button', onclick: async () => {
      const v = await api(`/api/facturas/${f.id}/aviso`);
      cajonLateral('Vista previa del mail', () => h('div', null,
        h('dl', { class: 'datos' }, h('div', null, h('dt', null, 'Para'), h('dd', null, v.para.length ? v.para.join(', ') : 'Nadie: el cliente no tiene un contacto con rol Facturación y mail')),
          h('div', null, h('dt', null, 'Asunto'), h('dd', null, v.asunto)), h('div', null, h('dt', null, 'Adjuntos'), h('dd', null, v.adjunto ? [v.adjunto, anexoChk.checked && v.anexo ? v.anexo : null].filter(Boolean).join(' · ') : 'Todavía no subiste el PDF'))),
        h('iframe', { title: 'Vista previa del mail', sandbox: '', srcdoc: `<body style="margin:16px;background:#fff">${v.html}</body>`, style: 'width:100%;height:520px;border:1px solid #ddd;border-radius:8px;background:#fff;margin-top:12px' }),
        !v.mail_configurado && h('p', { class: 'apoyo' }, 'Ojo: el envío de mails todavía no está configurado en el servidor.'),
        v.adjunto && v.mail_configurado && (() => {
          const mail = h('input', { type: 'email', placeholder: 'tu@mail.com', 'aria-label': 'Mail para la prueba', maxlength: 160, style: 'flex:1;min-width:200px' });
          const msg = h('div', { class: 'apoyo', role: 'status' }); const b = h('button', { class: 'btn btn-principal', type: 'button' }, 'Enviarme una prueba');
          b.addEventListener('click', async () => {
            if (!mail.value.trim()) { msg.textContent = 'Escribí el mail donde querés recibirla.'; return; }
            b.disabled = true; msg.textContent = 'Enviando…';
            try { await api(`/api/facturas/${f.id}/aviso/prueba`, { metodo: 'POST', cuerpo: { email: mail.value.trim(), anexo: anexoChk.checked } }); msg.textContent = `Listo: te la mandamos a ${mail.value.trim()} con "[PRUEBA]" en el asunto. Al cliente no le llegó nada.`; }
            catch (x) { msg.textContent = x.datos?.detalle ? `No se pudo enviar (${x.datos.detalle}). Revisá las variables SMTP de la casilla.` : 'No se pudo enviar. Revisá el mail y las variables SMTP de la casilla.'; }
            b.disabled = false;
          });
          return h('div', { style: 'margin-top:16px' }, h('b', null, 'Probalo con tu mail'), h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:8px' }, mail, b), msg);
        })()));
    } }, 'Ver vista previa del mail');
    const reenviar = h('button', { class: 'btn', type: 'button', onclick: async () => {
      if (!window.confirm(`¿Mandar la factura a ${f.destinatarios_aviso.join(', ')}?`)) return;
      try { const r = await api(`/api/facturas/${f.id}/avisar`, { metodo: 'POST', cuerpo: { anexo: anexoChk.checked } }); toast(r.estado === 'enviado' ? 'Aviso enviado' : `Aviso: ${ESTADOS_AVISO[r.estado]}`); recargar(); } catch (x) { toast('No se pudo enviar el aviso'); }
    } }, 'Enviar aviso por mail');
    subir.addEventListener('click', async () => {
      err.classList.add('oculto'); const a = archivo.files[0];
      if (!a) { err.textContent = 'Elegí el PDF de la factura.'; err.classList.remove('oculto'); return; }
      subir.disabled = true;
      try {
        const r = await fetch(`/api/facturas/${f.id}/comprobante`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/pdf', 'X-Nombre-Archivo': encodeURIComponent(a.name), 'X-Avisar': avisarChk.checked ? '1' : '0', 'X-Anexo': anexoChk.checked ? '1' : '0' }, body: a });
        if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(MSG[d.error] ?? 'No se pudo subir el archivo.'); }
        const d = await r.json().catch(() => ({}));
        toast(`${f.comprobante ? 'Comprobante reemplazado' : 'Comprobante subido'}${d.aviso ? (d.aviso.estado === 'enviado' ? ' · aviso enviado al cliente' : ` · aviso: ${ESTADOS_AVISO[d.aviso.estado]}`) : ''}`); recargar();
      } catch (x) { err.textContent = x.message; err.classList.remove('oculto'); subir.disabled = false; }
    });
    destino.append(h('div', { class: 'tarjeta no-imprimir', style: 'margin-top:16px' }, h('h2', null, 'Factura en PDF'),
      f.comprobante ? h('div', { style: 'display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:12px' },
        h('div', null, h('b', null, f.comprobante.nombre ?? 'Factura.pdf'), h('div', { class: 'apoyo' }, `${Math.max(1, Math.round(f.comprobante.bytes / 1024))} KB · subido el ${fecha(f.comprobante.subido_el)}${f.comprobante.subido_por ? ` por ${f.comprobante.subido_por}` : ''}${f.estado !== 'borrador' ? ' · el cliente lo ve en su portal' : ' · el cliente lo verá cuando la factura esté emitida'}`)),
        h('div', { class: 'acciones' }, h('a', { class: 'btn', href: `/api/facturas/${f.id}/comprobante`, target: '_blank', rel: 'noopener' }, 'Ver'), h('a', { class: 'btn', href: `/api/facturas/${f.id}/comprobante?descargar=1` }, 'Descargar'),
          edita && h('button', { class: 'btn', type: 'button', onclick: async () => { if (!window.confirm('¿Quitar el PDF de esta factura? El cliente deja de verlo en su portal.')) return; await api(`/api/facturas/${f.id}/comprobante`, { metodo: 'DELETE' }); toast('Comprobante quitado'); recargar(); } }, 'Quitar')))
        : h('p', { class: 'apoyo' }, 'Subí el PDF de la factura que emitiste. El cliente lo va a poder ver y descargar desde su portal.'),
      edita && h('div', { style: 'display:flex;gap:12px;align-items:center;flex-wrap:wrap' }, archivo, subir),
      edita && h('label', { style: 'display:flex;gap:8px;align-items:center;margin-top:12px' }, avisarChk, f.destinatarios_aviso.length ? `Avisar por mail a ${f.destinatarios_aviso.join(', ')}` : 'Avisar por mail (el cliente no tiene un contacto con rol Facturación y mail)'),
      edita && h('label', { style: 'display:flex;gap:8px;align-items:center;margin-top:8px' }, anexoChk, f.contrato ? 'Adjuntar el anexo en Excel con equipos, contadores y excedente' : 'Sin anexo: la factura no tiene un contrato del que sacar el detalle'),
      edita && h('div', { class: 'acciones', style: 'margin-top:8px' }, vista, f.contrato && h('a', { class: 'btn', href: `/api/facturas/${f.id}/anexo` }, 'Descargar anexo (Excel)'), f.comprobante && f.destinatarios_aviso.length > 0 && reenviar),
      f.avisos.length > 0 && h('p', { class: 'apoyo', style: 'margin-top:12px' }, `Último aviso: ${ESTADOS_AVISO[f.avisos[0].estado] ?? f.avisos[0].estado} el ${fecha(f.avisos[0].el)}${f.avisos[0].destinatarios.length ? ` a ${f.avisos[0].destinatarios.join(', ')}` : ''}`),
      err));
  }
  if (f.estado !== 'borrador') destino.append(h('div', { class: 'acciones no-imprimir', style: 'margin-top:16px' }, h('button', { class: 'btn', type: 'button', onclick: () => window.print() }, 'Imprimir')));
}

async function vistaVentaDirecta(destino) {
  const [clientes] = await Promise.all([api('/api/clientes?limite=100')]);
  const cli = h('select', { required: true, 'aria-label': 'Cliente' }, h('option', { value: '' }, 'Elegí un cliente…'), clientes.clientes.map((c) => h('option', { value: c.id }, c.nombre_comercial || c.razon_social)));
  const mon = h('select', { 'aria-label': 'Moneda' }, h('option', { value: 'USD' }, 'Dólares (USD)'), h('option', { value: 'ARS' }, 'Pesos (ARS)'));
  const inter = h('input', { type: 'checkbox', id: 'inter', style: 'width:auto;min-height:0' });
  const filas = []; const lista = h('div');
  const nuevaFila = () => {
    const tipo = h('select', { 'aria-label': 'Tipo' }, ['equipo', 'insumo', 'servicio', 'otro'].map((t) => h('option', { value: t }, t[0].toUpperCase() + t.slice(1)))); const des = h('input', { maxlength: 200, placeholder: 'Concepto', 'aria-label': 'Concepto' });
    const cant = h('input', { type: 'number', step: 'any', min: 0, value: 1, 'aria-label': 'Cantidad' }); const pre = h('input', { type: 'number', step: 'any', min: 0, placeholder: 'Precio unitario', 'aria-label': 'Precio' });
    const fila = { tipo, des, cant, pre }; filas.push(fila);
    fila.el = h('div', { class: 'item-rep', style: 'display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(120px,1fr))' }, tipo, des, cant, pre, h('button', { type: 'button', class: 'rapido', onclick: () => { filas.splice(filas.indexOf(fila), 1); fila.el.remove(); } }, 'Quitar'));
    lista.append(fila.el);
  };
  nuevaFila();
  destino.append(h('a', { href: '#/facturacion/facturas', class: 'apoyo' }, '← Facturas'), encabezado('Venta directa', 'Equipos, insumos o servicios fuera del abono mensual. Se crea como borrador.'),
    formularioEnLinea({ titulo: 'Datos', campos: [campoF('Cliente', cli, ''), campoF('Moneda', mon, ''), h('label', null, inter, ' Sin comprobante (cuenta interna, sin IVA)'), lista, h('button', { type: 'button', class: 'btn', onclick: nuevaFila }, '+ Otro renglón')], boton: 'Crear borrador',
      enviar: () => {
        const items = filas.filter((x) => x.des.value.trim() && x.pre.value !== '').map((x) => ({ tipo: x.tipo.value, descripcion: x.des.value.trim(), cantidad: Number(x.cant.value), precio_unitario: Number(x.pre.value) }));
        if (!items.length) { const e = new Error('x'); e.datos = { error: 'sin_items' }; throw e; }
        return api('/api/facturas', { metodo: 'POST', cuerpo: { cliente_id: Number(cli.value), moneda: mon.value, interno: inter.checked, items } });
      }, alExito: (r) => verFactura(r.id) }));
}

/* ---------- navegación ---------- */
const conf = crearConfiguracion({ h, agregar, vaciar, api, chip, cargando, encabezado, estado });
const crm = crearCrm({ h, agregar, vaciar, api, usd, fecha, chip, puede, cargando, encabezado, estado, cajon: cajonLateral, aviso: toast, kpiTarjeta });
const docs = crearDocumentos({ h, vaciar, api, fecha, chip, puede, cargando, cajon: cajonLateral, aviso: toast });
const portalAdm = crearPortalAdmin({ h, api, fecha, chip, cargando, cajon: cajonLateral, aviso: toast });
const rem = crearRemitos({ h, vaciar, api, fecha, cuando, chip, puede, cargando, encabezado, usd, cajon: cajonLateral, aviso: toast });
const eqn = crearEquiposNegocio({ h, vaciar, api, fecha, chip, cargando, nombreMes, puede, aviso: toast, navegar: () => navegar() });
const cst = crearCostos({ h, agregar, vaciar, api, usd, fecha, chip, cargando, encabezado, nombreMes, puede, cajon: cajonLateral, aviso: toast });
const pcl = crearPanelCliente({ h, vaciar, api, usd, fecha, chip, puede, cargando, kpiTarjeta, graficoFacturacion: grafico, columna, mesCorto, cajon: cajonLateral, chipTicket });
const cnt = crearContadores({ h, agregar, vaciar, api, chip, puede, cargando, encabezado, aviso: toast, fecha, cajon: cajonLateral });
const cot = crearCotizador({ h, encabezado, aviso: toast, cajon: cajonLateral });
const mon = crearMonitoreo({ h, agregar, vaciar, api, chip, puede, cargando, encabezado, aviso: toast, fecha });
const ctr = crearContratos({ documentos: (o) => docs.panel(o), cajon: cajonLateral, aviso: toast, h, agregar, vaciar, api, usd, usd2, monto, fecha, chip, puede, cargando, encabezado, estado, proximoAjuste, panelAjuste, plazoContrato: (c) => cob.plazoContrato(c), navegar: () => navegar() });
const cob = crearCobranzas({ h, agregar, vaciar, api, usd, usd2, monto, fecha, chip, puede, cargando, falla, encabezado, estado, nombreMes, mesCorto });

const buscador = crearBuscador({ h, vaciar, api, estado, puede, icono, chipEstado, chipTicket, fecha, monto, nombreMes });

let turno = 0; let pantallaPrevia = null;
async function navegar() {
  if (!estado.me || !contenedor) return;
  const [ruta = 'inicio', param, sub] = location.hash.replace(/^#\//, '').split('/');
  const yo = turno += 1; const lugar = ubicar(ruta, param); const desde = origen; origen = null;
  marcarMenu(lugar?.grupo);
  const destino = contenedor; const nuevo = h('div');
  if (!destino.childNodes.length) destino.append(cargando());
  destino.setAttribute('aria-busy', 'true'); // la pantalla anterior queda atenuada hasta tener la nueva: no hay destello en blanco
  try {
    if (ruta === 'inicio') await vistaInicio(nuevo);
    else if (ruta === 'clientes' && puede('clientes.ver')) await (param === 'nuevo' && puede('clientes.editar') ? crm.vistaNuevoCliente(nuevo) : param ? vistaCliente(nuevo, param, sub) : vistaClientes(nuevo));
    else if (ruta === 'hunting' && puede('leads.ver')) await crm.vistaHunting(nuevo);
    else if (ruta === 'contratos' && puede('contratos.ver')) await (param === 'nuevo' ? ctr.vistaNuevoContrato(nuevo, sub) : param ? ctr.vistaContrato(nuevo, param) : ctr.vistaContratos(nuevo));
    else if (ruta === 'contadores' && puede('contadores.ver')) await cnt.vistaContadores(nuevo, param, sub);
    else if (ruta === 'cotizador' && puede('contratos.ver')) cot.vistaCotizador(nuevo, param);
    else if (ruta === 'monitoreo' && puede('monitoreo.ver')) await mon.vistaMonitoreo(nuevo);
    else if (ruta === 'tickets' && puede('tickets.ver')) {
      if (param === 'nuevo' && puede('tickets.crear')) await vistaNuevoTicket(nuevo);
      else if (param && sub === 'cierre') await vistaCierre(nuevo, param);
      else if (param) await vistaTicket(nuevo, param);
      else await vistaTickets(nuevo);
    } else if (ruta === 'equipos' && puede('equipos.ver')) {
      if (param === 'nuevo' && puede('equipos.editar')) await vistaNuevoEquipo(nuevo);
      else if (param === 'escanear') nuevo.append(await escanear());
      else if (param === 'etiquetas' && sub) await vistaEtiquetas(nuevo, sub);
      else if (param === 'qr' && sub) { const r = await api(`/api/equipos/qr/${encodeURIComponent(sub)}`).catch(() => null); if (r) { location.replace(`#/equipos/${r.id}`); return; } nuevo.append(h('div', { class: 'tarjeta vacio' }, h('b', null, 'No encontramos ese equipo'), h('a', { href: '#/equipos' }, 'Ver equipos'))); }
      else if (param === 'cliente' && sub) await vistaEquipos(nuevo, Number(sub));
      else if (param) await vistaEquipo(nuevo, param);
      else await vistaEquipos(nuevo);
    } else if (ruta === 'insumos' && puede('insumos.ver')) {
      if (param === 'nuevo' && puede('insumos.mover')) await vistaNuevoInsumo(nuevo);
      else if (param === 'entrega' && puede('remitos.crear')) { location.replace('#/remitos/nuevo'); return; }
      else if (param) await vistaInsumo(nuevo, param);
      else await vistaInsumos(nuevo);
    } else if (ruta === 'remitos' && puede('insumos.ver')) {
      if (param === 'nuevo' && puede('remitos.crear')) await rem.vistaNuevoRemito(nuevo, sub);
      else if (param && sub === 'firmar' && puede('remitos.crear')) await rem.vistaFirma(nuevo, param);
      else if (param) await rem.vistaRemito(nuevo, param);
      else await rem.vistaRemitos(nuevo);
    } else if (ruta === 'servicio' && puede('tableros.servicio')) await vistaServicio(nuevo);
    else if (ruta === 'encuestas') { location.replace('#/conformidades'); return; }
    else if (ruta === 'conformidades' && puede('encuestas.ver')) {
      if (param && sub === 'firmar' && puede('remitos.crear')) await rem.vistaFirma(nuevo, param);
      else if (param) await rem.vistaRemito(nuevo, param);
      else await vistaConformidades(nuevo);
    }
    else if (ruta === 'facturacion' && puede('importes.ver')) {
      if (param === 'nueva' && puede('facturas.emitir')) await vistaVentaDirecta(nuevo);
      else if (param === 'factura' && sub) await vistaFactura(nuevo, sub);
      else await vistaFacturacion(nuevo, param);
    } else if (ruta === 'costos' && puede('costos.ver')) await cst.vistaCostos(nuevo);
    else if (ruta === 'ajustes-ipc' && puede('importes.ver')) await vistaAjustesIpc(nuevo);
    else if (ruta === 'flota' && puede('costos.ver')) await eqn.vistaFlota(nuevo);
    else if (ruta === 'cobranzas' && (puede('cobranzas.gestionar') || puede('cobranzas.escaladas'))) await cob.vistaCobranzas(nuevo);
    else if (ruta === 'configuracion' && puede('sistema.configurar')) await conf.vistaConfiguracion(nuevo, param);
    else if (ruta === 'usuarios' && puede('usuarios.administrar')) await (param ? vistaUsuario(nuevo, param) : vistaUsuarios(nuevo));
    else if (ruta === 'notificaciones') await vistaNotificaciones(nuevo);
    else if (ruta === 'alertas' && puede('alertas.configurar')) await vistaAlertas(nuevo);
    else if (ruta === 'mi-dia' && puede('tickets.atender')) await vistaMiDia(nuevo);
    else if (ruta === 'auditoria' && puede('auditoria.ver')) await vistaAuditoria(nuevo);
    else if (PRONTO[ruta]) vistaPronto(nuevo, ruta);
    else nuevo.append(h('div', { class: 'tarjeta vacio' }, h('b', null, 'No encontramos esa pantalla'), h('a', { href: '#/inicio' }, 'Ir al inicio')));
  } catch (e) {
    if (e.message === 'sesion') return;
    vaciar(nuevo).append(falla());
  }
  if (yo !== turno || !estado.me) return; // mientras cargaba se abrió otra pantalla
  const pantalla = `${ruta}/${param ?? ''}`; const misma = pantalla === pantallaPrevia; pantallaPrevia = pantalla;
  const titulo = nuevo.querySelector('h1'); const secciones = pantallasDelGrupo(lugar, param);
  const mostrar = () => {
    vaciar(destino).append(...(secciones ? [secciones] : []), ...nuevo.childNodes);
    destino.removeAttribute('aria-busy');
    if (secciones) secciones.scrollLeft = (secciones.querySelector('[aria-current]')?.offsetLeft ?? 0) - secciones.offsetLeft - 40; // en el celular, que se vea la pestaña activa
    if (!misma) window.scrollTo(0, 0); // al guardar algo en la misma pantalla, queda donde estaba
  };
  document.title = titulo ? `${titulo.textContent} · JustPrint` : 'JustPrint ERP';
  if (misma) { mostrar(); return; }
  const viaja = desde?.isConnected && titulo;
  if (viaja) desde.style.viewTransitionName = 'titulo';
  transicion(() => { mostrar(); if (viaja) { titulo.style.viewTransitionName = 'titulo'; setTimeout(() => { titulo.style.viewTransitionName = ''; }, 700); } });
}

function iniciar() {
  estado.filtros = {}; pantallaPrevia = null;
  armarEstructura();
  if (!location.hash) location.hash = '#/inicio';
  navegar();
}
window.addEventListener('hashchange', navegar);

(async () => {
  try { estado.me = await api('/api/me'); iniciar(); } catch { mostrarIngreso(); }
})();
