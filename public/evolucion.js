// Evolución: cómo cambia lo que imprime cada cliente, qué equipos nuestros tiene y qué impresoras de otros hay en su red.
export function crearEvolucion(U) {
  const { h, vaciar, api, chip, puede, encabezado, fecha, kpiTarjeta, recordar, graficos: { barras, chispa, leyenda }, paginasPorMes } = U;
  const num = (n) => Number(n ?? 0).toLocaleString('es-AR');
  const plural = (n, uno, varios) => `${num(n)} ${n === 1 ? uno : varios}`;
  const SENSIBLE = 15; // % a partir del que un cambio merece verse
  const cambio = (v) => (v == null ? null : Math.abs(v) < SENSIBLE ? chip(`${v > 0 ? '+' : ''}${v}%`, 'mudo') : chip(`${v > 0 ? '▲ +' : '▼ '}${v}%`, v > 0 ? 'ok' : 'malo'));
  const nombre = (x) => [x.marca, x.modelo].filter(Boolean).join(' ') || 'Sin identificar';
  const reparto = (parte) => h('div', { class: 'reparto', role: 'img', 'aria-label': `${parte}% sale por equipos de JustPrint` }, h('i', { style: `width:${parte}%` }));

  // ---------- todos los clientes ----------
  async function vistaEvolucion(destino) {
    const f = recordar('evolucion', { q: '', filtro: 'todos', orden: 'paginas' });
    const { clientes } = await api('/api/evolucion');
    destino.append(encabezado('Evolución de clientes', 'Páginas de los últimos 12 meses, equipos nuestros e impresoras de otros'));
    if (!clientes.length) { destino.append(h('div', { class: 'tarjeta vacio' }, h('b', null, 'Todavía no hay historia para mostrar'), 'Aparece con la primera toma de contadores.')); return; }
    const FILTROS = { todos: ['Todos', () => true], bajan: ['Bajan', (c) => c.cambio != null && c.cambio <= -SENSIBLE], suben: ['Suben', (c) => c.cambio != null && c.cambio >= SENSIBLE], otras: ['Con impresoras de otros', (c) => c.otras > 0], sin: ['Sin comparar', (c) => c.cambio == null] };
    const vacios = (v, asc) => (v == null ? (asc ? Infinity : -Infinity) : v);
    const ORDEN = { paginas: ['Más páginas', (a, b) => vacios(b.paginas_por_mes) - vacios(a.paginas_por_mes)], cae: ['Más caída', (a, b) => vacios(a.cambio, true) - vacios(b.cambio, true)], sube: ['Más crecimiento', (a, b) => vacios(b.cambio) - vacios(a.cambio)],
      otros: ['Más páginas en otras impresoras', (a, b) => vacios(b.otras_por_mes) - vacios(a.otras_por_mes)], nombre: ['Cliente (A a Z)', () => 0] };
    const total = (k) => clientes.reduce((t, c) => t + (c[k] ?? 0), 0); const cuantos = (k) => clientes.filter(FILTROS[k][1]).length;
    const filtros = h('div', { class: 'otr-chips', role: 'group', 'aria-label': 'Mostrar' }); const lista = h('div'); const cuenta = h('div', { class: 'apoyo', role: 'status', style: 'margin:12px 0 8px' });
    const buscar = h('input', { type: 'search', value: f.q, placeholder: 'Buscar cliente', 'aria-label': 'Buscar cliente', oninput: () => { f.q = buscar.value; pintar(); } });
    const orden = h('select', { 'aria-label': 'Ordenar', onchange: () => { f.orden = orden.value; pintar(); } }, Object.entries(ORDEN).map(([k, [t]]) => h('option', { value: k, selected: f.orden === k }, t)));
    const abrir = (c) => { location.hash = `#/clientes/${c.id}/monitoreo`; };
    const filtrar = (k) => { f.filtro = k; pintar(); };

    function pintar() {
      vaciar(filtros).append(...Object.entries(FILTROS).map(([k, [t]]) => h('button', { type: 'button', class: 'otr-chip', 'aria-pressed': String(f.filtro === k), onclick: () => filtrar(k) }, k === 'todos' ? t : `${t} (${cuantos(k)})`)));
      const q = f.q.trim().toLowerCase(); const ls = clientes.filter((c) => FILTROS[f.filtro][1](c) && (!q || c.nombre.toLowerCase().includes(q))).sort(ORDEN[f.orden][1]);
      cuenta.textContent = plural(ls.length, 'cliente', 'clientes');
      vaciar(lista).append(!ls.length ? h('div', { class: 'tarjeta vacio' }, 'No hay clientes que coincidan.') : h('div', { class: 'tarjeta', style: 'padding:6px 8px' }, h('table', { class: 'tarjetas evo' },
        h('thead', null, h('tr', null, [['Cliente'], ['Últimos 12 meses'], ['Páginas por mes', 1], ['Equipos nuestros', 1], ['Impresoras de otros', 1], ['Sale por JustPrint', 1]].map(([t, n]) => h('th', { class: n ? 'num' : null }, t)))),
        h('tbody', null, ls.map((c) => h('tr', { class: 'fila', tabindex: '0', onclick: () => abrir(c), onkeydown: (ev) => { if (ev.key === 'Enter') abrir(c); } },
          h('td', { 'data-rotulo': 'Cliente' }, h('div', { class: 'nombre-cliente' }, c.nombre)),
          h('td', { 'data-rotulo': 'Últimos 12 meses' }, chispa(c.serie)),
          h('td', { class: 'num', 'data-rotulo': 'Páginas por mes' }, h('div', { class: 'evo-valor' }, c.paginas_por_mes == null ? h('span', { class: 'apoyo' }, 'Faltan tomas') : h('b', null, num(c.paginas_por_mes)), cambio(c.cambio))),
          h('td', { class: 'num', 'data-rotulo': 'Equipos nuestros' }, h('div', null, num(c.equipos), c.equipos_antes > 0 && c.equipos !== c.equipos_antes && h('div', { class: 'apoyo' }, `antes ${num(c.equipos_antes)}`))),
          h('td', { class: 'num', 'data-rotulo': 'Impresoras de otros' }, h('div', null, c.ultima_toma ? num(c.otras) : h('span', { class: 'apoyo' }, 'Sin agente'), c.otras_por_mes > 0 && h('div', { class: 'apoyo' }, `${num(c.otras_por_mes)} pág. por mes`))),
          h('td', { class: 'num', 'data-rotulo': 'Sale por JustPrint' }, c.parte == null ? '—' : h('div', { class: 'evo-parte' }, `${c.parte}%`, reparto(c.parte)))))))));
    }
    const tarjeta = (rotulo, valor, nota, clase, filtro) => { const k = kpiTarjeta(rotulo, valor, nota, clase); if (filtro) { k.classList.add('toca'); Object.assign(k, { tabIndex: 0, onclick: () => filtrar(filtro), onkeydown: (ev) => { if (ev.key === 'Enter') filtrar(filtro); } }); k.setAttribute('role', 'button'); } return k; };
    destino.append(h('div', { class: 'rejilla kpis' },
      tarjeta('Páginas por mes', num(total('paginas_por_mes')), 'en nuestros equipos, promedio de 3 meses'),
      tarjeta('Clientes que bajan', num(cuantos('bajan')), `${SENSIBLE}% o más contra los 3 meses anteriores`, cuantos('bajan') ? 'alerta' : '', 'bajan'),
      tarjeta('Clientes que suben', num(cuantos('suben')), `${SENSIBLE}% o más`, '', 'suben'),
      tarjeta('Impresoras de otros', num(total('otras')), `${num(total('otras_por_mes'))} páginas por mes`, '', 'otras')),
    h('div', { class: 'herramientas otr-filtros' }, buscar, orden, filtros), cuenta, lista);
    pintar();
  }

  // ---------- un cliente ----------
  const TONO = { nuestra: 'e-lugar', otra: 'e-otra' };
  /** Lista de hechos con fecha, lo último primero. Compartida con la ficha del equipo. */
  function historia(eventos, { tono = {}, cuantos = 8, vacio = 'Todavía no hay nada registrado.', chipDe = () => null } = {}) {
    const caja = h('div', { class: 'historia' }); let todos = false;
    const pintar = () => {
      vaciar(caja); if (!eventos.length) { caja.append(h('p', { class: 'apoyo' }, vacio)); return; }
      caja.append(...(todos ? eventos : eventos.slice(0, cuantos)).map((x) => h('div', { class: `evento ${tono[x.tipo] ?? ''}` }, h('div', { class: 'evento-cab' }, x.enlace ? h('a', { href: x.enlace }, x.titulo) : h('b', null, x.titulo), chipDe(x), h('span', { class: 'apoyo' }, fecha(x.fecha))),
        (x.detalle || x.usuario) && h('div', { class: 'apoyo' }, [x.detalle, x.usuario].filter(Boolean).join(' · ')))));
      if (eventos.length > cuantos) caja.append(h('button', { type: 'button', class: 'btn-texto', onclick: () => { todos = !todos; pintar(); } }, todos ? 'Ver menos' : `Ver los ${eventos.length}`));
    };
    pintar(); return caja;
  }

  async function panelCliente(clienteId) {
    const d = await api(`/api/clientes/${clienteId}/evolucion`).catch((e) => { if (e.message === 'sesion') throw e; return null; });
    if (!d) return h('div', { class: 'tarjeta vacio' }, 'No se pudo cargar la evolución.');
    if (!d.nuestros.length && !d.de_otros.length) return null;
    const ver = puede('equipos.ver'); const conPaginas = d.serie.some((s) => s.negro + s.color > 0);
    const presentes = d.de_otros.filter((x) => x.presente); const idos = d.de_otros.length - presentes.length;
   
    return h('div', { class: 'evolucion' },
      h('div', { class: 'rejilla kpis' },
        kpiTarjeta('Páginas por mes', d.paginas_por_mes == null ? '—' : num(d.paginas_por_mes), d.paginas_por_mes == null ? 'Faltan tomas para promediar' : d.cambio == null ? 'Promedio de los últimos 3 meses' : [cambio(d.cambio), ' contra los 3 anteriores']),
        kpiTarjeta('Equipos nuestros', num(d.equipos), d.equipos === d.equipos_antes ? 'Igual que hace un año' : d.equipos_antes ? `Eran ${num(d.equipos_antes)} hace un año` : 'Ninguno hace un año'),
        kpiTarjeta('Impresoras de otros', d.ultima_toma ? num(d.otras) : '—', d.ultima_toma ? (d.otras_por_mes != null ? `${num(d.otras_por_mes)} páginas por mes` : d.otras ? 'Falta otra toma para estimar' : 'Ninguna en su red') : 'Hace falta el agente'),
        d.parte != null && kpiTarjeta('Sale por JustPrint', `${d.parte}%`, reparto(d.parte))),
      h('div', { class: 'rejilla dos-iguales' }, conPaginas && paginasPorMes(d),
        h('div', { class: 'tarjeta grafico' }, h('p', { class: 'etiqueta' }, 'Impresoras en el cliente'), barras(d.parque, [{ clave: 'nuestras', color: 'var(--serie-1)', nombre: 'Nuestras' }, { clave: 'otras', color: 'var(--serie-2)', nombre: 'De otros' }], { etiqueta: 'Impresoras por mes', entero: true, apilado: true }),
          leyenda([['var(--serie-1)', 'Nuestras'], ['var(--serie-2)', 'De otros']]))),
      h('div', { class: 'rejilla dos-iguales sueltas' },
        h('div', null,
          d.nuestros.length > 0 && h('div', { class: 'tarjeta' }, h('h2', null, 'Equipos nuestros'), h('ul', { class: 'lista' }, d.nuestros.map((e) => h('li', { class: e.instalado ? null : 'pasado' },
            h('div', { style: 'min-width:0' }, ver ? h('a', { href: `#/equipos/${e.id}` }, nombre(e)) : h('b', null, nombre(e)), h('div', { class: 'apoyo' }, [e.serie, e.sede, e.instalado ? `desde ${fecha(e.desde)}` : `hasta ${fecha(e.hasta)}`].filter(Boolean).join(' · '))), chispa(e.paginas))))),
          d.de_otros.length > 0 && h('div', { class: 'tarjeta' }, h('h2', null, 'Impresoras de otros'), h('p', { class: 'apoyo' }, `Propias del cliente o de otro proveedor, vistas en su red.${idos ? ` ${plural(idos, 'ya no aparece', 'ya no aparecen')}.` : ''}`),
            h('ul', { class: 'lista' }, [...d.de_otros].sort((a, b) => Number(b.presente) - Number(a.presente) || (b.paginas_por_mes ?? -1) - (a.paginas_por_mes ?? -1)).map((x) => h('li', { class: x.presente ? null : 'pasado' },
              h('div', { style: 'min-width:0' }, h('b', null, nombre(x)), h('div', { class: 'apoyo' }, [x.numero_serie ?? x.ip, x.es_color === true ? 'color' : x.es_color === false ? 'monocromo' : null, `${x.presente ? 'desde' : 'dejó de verse el'} ${fecha(x.presente ? x.visto_primero : x.visto_ultimo)}`].filter(Boolean).join(' · '))),
              h('div', { style: 'text-align:right;white-space:nowrap' }, x.paginas_por_mes != null ? [h('b', null, num(x.paginas_por_mes)), h('div', { class: 'apoyo' }, 'pág. por mes')] : h('span', { class: 'apoyo' }, x.contador_total != null ? `contador ${num(x.contador_total)}` : '—'))))))),
        h('div', { class: 'tarjeta' }, h('h2', null, 'Qué fue cambiando'), historia(d.linea, { tono: TONO, cuantos: 10 }))));
  }

  return { vistaEvolucion, panelCliente, historia, cambio };
}
