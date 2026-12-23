// Buscador general (Ctrl K). Usa los listados de cada módulo, que ya respetan permisos, alcance y módulos ocultos.
import { crearDe, menuDe } from './menu.js';

const llano = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function crearBuscador({ h, vaciar, api, estado, puede, icono, chipEstado, chipTicket, fecha, monto, nombreMes }) {
  const FUENTES = [
    { titulo: 'Clientes', icono: 'clientes', permiso: 'clientes.ver', url: (q) => `/api/clientes?q=${q}&limite=5`, filas: (r) => r.clientes,
      fila: (c) => ({ ruta: `clientes/${c.id}`, texto: c.nombre_comercial || c.razon_social, sub: c.nombre_comercial ? c.razon_social : c.cuit, extra: chipEstado(c.estado) }) },
    { titulo: 'Equipos', icono: 'equipos', permiso: 'equipos.ver', url: (q) => `/api/equipos?q=${q}&limite=5`, filas: (r) => r.items,
      fila: (e) => ({ ruta: `equipos/${e.id}`, texto: `${e.marca} ${e.modelo}`, sub: [e.numero_serie, e.nombre_comercial || e.razon_social || e.ubicacion].filter(Boolean).join(' · ') }) },
    { titulo: 'Tickets', icono: 'tickets', permiso: 'tickets.ver', url: (q) => `/api/tickets?q=${q}&limite=5`, filas: (r) => r.items,
      fila: (t) => ({ ruta: `tickets/${t.id}`, texto: t.asunto, sub: `${t.numero} · ${t.nombre_comercial || t.cliente}`, extra: chipTicket(t.estado) }) },
    { titulo: 'Contratos', icono: 'contratos', permiso: 'contratos.ver', url: (q) => `/api/contratos?q=${q}`, filas: (r) => r.items,
      fila: (c) => ({ ruta: `contratos/${c.id}`, texto: c.nombre, sub: c.cliente }) },
    { titulo: 'Facturas', icono: 'facturacion', permiso: 'importes.ver', url: (q) => `/api/facturas?q=${q}`, filas: (r) => r.items,
      fila: (f) => ({ ruta: `facturacion/factura/${f.id}`, texto: f.cliente, sub: [f.numero, f.periodo ? nombreMes(f.periodo) : fecha(f.fecha_emision)].filter(Boolean).join(' · '), extra: h('b', null, monto(f.total, f.moneda)) }) },
  ];
  let abierto = null;

  function abrir() {
    if (abierto || !estado.me || document.querySelector('.cajon-velo')) return;
    const previo = document.activeElement; let filas = []; let actual = 0; let vuelta = 0; let tiempo; let viejas = false; let enterPendiente = false;
    const campo = h('input', { type: 'search', class: 'pal-campo', placeholder: 'Buscá un cliente, serie, ticket, factura o pantalla', 'aria-label': 'Buscar en todo el sistema', autocomplete: 'off',
      role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'pal-lista' });
    const lista = h('div', { class: 'pal-lista', id: 'pal-lista', role: 'listbox', 'aria-label': 'Resultados' });
    const velo = h('div', { class: 'pal-velo' }, h('div', { class: 'paleta', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Buscador' }, campo, lista));
    const cerrar = () => { clearTimeout(tiempo); vuelta += 1; velo.remove(); document.removeEventListener('keydown', tecla); document.body.style.overflow = ''; abierto = null; previo?.focus?.(); };
    const ir = (ruta) => { cerrar(); location.hash = `#/${ruta}`; };
    const marcar = (i) => {
      if (!filas.length) { campo.removeAttribute('aria-activedescendant'); return; }
      actual = (i + filas.length) % filas.length;
      filas.forEach((f, k) => f.el.setAttribute('aria-selected', String(k === actual)));
      campo.setAttribute('aria-activedescendant', filas[actual].el.id); filas[actual].el.scrollIntoView({ block: 'nearest' });
    };
    function seccion(titulo, nombreIcono, items) {
      if (!items.length) return;
      lista.append(h('div', { class: 'pal-titulo' }, titulo), ...items.map((x) => {
        const n = filas.length;
        const el = h('div', { class: 'pal-fila', role: 'option', id: `pal-${n}`, 'aria-selected': 'false', onclick: () => ir(x.ruta), onmousemove: () => { if (actual !== n) marcar(n); } },
          icono(x.icono ?? nombreIcono), h('span', { class: 'pal-texto' }, h('b', null, x.texto), x.sub && h('small', null, x.sub)), x.extra);
        filas.push({ el, ruta: x.ruta }); return el;
      }));
    }
    const listo = () => { viejas = false; marcar(0); if (enterPendiente && filas[0]) ir(filas[0].ruta); enterPendiente = false; };
    const pantallas = (q) => menuDe(estado.me).flatMap((g) => g.pantallas.map((p) => ({ ruta: p.ruta, icono: g.clave, texto: p.texto, sub: p.texto === g.texto ? null : g.texto }))).filter((p) => llano(`${p.texto} ${p.sub ?? ''}`).includes(q));
    const acciones = (q) => crearDe(estado.me).map((c) => ({ ...c, texto: `Crear ${c.texto.toLowerCase()}` })).filter((c) => llano(c.texto).includes(q));

    async function pintar() {
      const q = campo.value.trim(); const yo = vuelta += 1;
      if (q.length < 2) {
        vaciar(lista); filas = []; seccion('Crear', 'inicio', acciones(llano(q))); seccion('Ir a', 'inicio', pantallas(llano(q))); listo(); return;
      }
      const fuentes = FUENTES.filter((f) => puede(f.permiso)); let fallas = 0;
      const res = await Promise.all(fuentes.map((f) => api(f.url(encodeURIComponent(q))).then((r) => f.filas(r).slice(0, 5).map(f.fila), (e) => { if (e.datos?.error !== 'modulo_oculto') fallas += 1; return []; })));
      if (yo !== vuelta) return; // llegó tarde: ya se escribió otra cosa
      vaciar(lista); filas = [];
      fuentes.forEach((f, i) => seccion(f.titulo, f.icono, res[i]));
      seccion('Crear', 'inicio', acciones(llano(q))); seccion('Ir a', 'inicio', pantallas(llano(q)));
      if (fallas) lista.append(h('p', { class: 'pal-nada' }, 'No se pudo buscar en todos los módulos. Probá de nuevo.'));
      else if (!filas.length) lista.append(h('p', { class: 'pal-nada' }, `No encontramos nada con “${q}”.`));
      listo();
    }
    const tecla = (ev) => {
      if (ev.key === 'Escape') { ev.preventDefault(); cerrar(); }
      else if (ev.key === 'ArrowDown') { ev.preventDefault(); marcar(actual + 1); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); marcar(actual - 1); }
      else if (ev.key === 'Enter') { ev.preventDefault(); if (viejas) enterPendiente = true; else if (filas[actual]) ir(filas[actual].ruta); }
      else if (ev.key === 'Tab') ev.preventDefault();
    };
    campo.addEventListener('input', () => { viejas = true; enterPendiente = false; clearTimeout(tiempo); tiempo = setTimeout(pintar, campo.value.trim().length < 2 ? 0 : 200); });
    velo.addEventListener('click', (ev) => { if (ev.target === velo) cerrar(); });
    document.addEventListener('keydown', tecla); document.body.style.overflow = 'hidden';
    document.body.append(velo); abierto = cerrar; campo.focus(); pintar();
  }
  document.addEventListener('keydown', (ev) => { if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && ev.key.toLowerCase() === 'k') { ev.preventDefault(); if (abierto) abierto(); else abrir(); } });
  return { abrir, cerrar: () => abierto?.() };
}
