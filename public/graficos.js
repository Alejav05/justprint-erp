// Columnas interactivas para los gráficos de barras: al pasar o tocar un mes, crece, atenúa al resto y muestra sus valores.
export function crearColumnas({ h, vaciar }) {
  let globo = null;
  const cerrar = () => { globo?.remove(); globo = null; };
  function mostrar(ev, titulo, filas) {
    if (!globo) { globo = h('div', { class: 'globo', role: 'status' }); document.body.append(globo); }
    vaciar(globo).append(h('b', null, titulo), ...filas.map(([nombre, valor, color]) => h('div', null, h('i', { style: `background:${color}` }), nombre, h('span', null, valor))));
    const { width, height } = globo.getBoundingClientRect(); const x = ev.clientX; const y = ev.clientY;
    globo.style.left = `${Math.max(8, Math.min(window.innerWidth - width - 8, x - width / 2))}px`;
    globo.style.top = `${y - height - 16 < 8 ? y + 20 : y - height - 16}px`;
  }
  // Con el dedo, los valores quedan a la vista hasta tocar otro lado o desplazar la pantalla.
  document.addEventListener('pointerdown', (ev) => { if (!ev.target.closest?.('.columna')) cerrar(); });
  window.addEventListener('hashchange', cerrar); window.addEventListener('scroll', cerrar, { passive: true });

  /** Agrupa las barras de un mes. `zona` es el rectángulo que responde al puntero, más grande que las barras. */
  return function columna({ zona, titulo, filas, barras, orden = 0 }) {
    return h('g', { class: 'columna', role: 'img', style: `--orden:${orden}`, 'aria-label': `${titulo}: ${filas.map(([n, v]) => `${n} ${v}`).join(', ')}`,
      onpointermove: (ev) => mostrar(ev, titulo, filas), onpointerdown: (ev) => mostrar(ev, titulo, filas), onpointerleave: (ev) => { if (ev.pointerType !== 'touch') cerrar(); } },
    h('rect', { ...zona, fill: 'transparent' }), h('g', { class: 'columna-barras' }, barras));
  };
}

/** Gráficos chicos y reutilizables. Todos muestran sus valores al pasar o tocar. */
export function crearGraficos({ h, columna, mesCorto, fecha }) {
  const num = (n) => Number(n ?? 0).toLocaleString('es-AR').replace('-', '−');

  /** Los pasos del eje: cuatro desde cero, o los que hagan falta cuando hay valores negativos. */
  function eje(min, max, entero = false) {
    const crudo = (max - min) / 4; const pot = 10 ** Math.floor(Math.log10(crudo)); let paso = [1, 2, 2.5, 5, 10].map((f) => f * pot).find((v) => v >= crudo * 0.9999); if (entero) paso = Math.max(1, Math.ceil(paso));
    const desde = Math.floor(min / paso); const hasta = min < 0 ? Math.max(0, Math.ceil(max / paso)) : 4;
    return { piso: desde * paso, tope: hasta * paso, marcas: Array.from({ length: hasta - desde + 1 }, (_, k) => (desde + k) * paso) };
  }
  const corto = (v) => `${v < 0 ? '−' : ''}${Math.abs(v) >= 1000 ? `${String(Math.abs(v) / 1000).replace('.', ',')}k` : String(Math.abs(v)).replace('.', ',')}`;
  const lineasEje = (svg, marcas, y, m, W) => { for (const v of marcas) svg.append(h('line', { x1: m.i, x2: W - m.d, y1: y(v), y2: y(v), stroke: v === 0 && marcas[0] < 0 ? 'var(--gris)' : 'var(--linea)' }), h('text', { x: m.i - 6, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 11, fill: 'var(--gris)' }, corto(v))); };

  /** Barras por mes, una al lado de la otra o apiladas. Lo negativo baja desde la línea del cero, con el color `negativo` de su serie si lo tiene. */
  function barras(serie, series, { etiqueta, entero = false, apilado = false, amplio = false }) {
    const movil = window.innerWidth < 600; const datos = movil ? serie.slice(-6) : serie;
    const W = movil ? 380 : amplio ? 960 : 520; const H = amplio && !movil ? 260 : 200; const m = { i: 40, d: 8, s: 10, b: 26 };
    const pila = (s, signo) => series.reduce((t, k) => t + Math.max(0, signo * (s[k.clave] ?? 0)), 0) * signo;
    const vals = apilado ? datos.flatMap((s) => [pila(s, 1), pila(s, -1)]) : datos.flatMap((s) => series.map((k) => s[k.clave] ?? 0));
    const { piso, tope, marcas } = eje(Math.min(0, ...vals), Math.max(1, ...vals), entero);
    const ancho = (W - m.i - m.d) / datos.length; const alto = (v) => (H - m.s - m.b) * (Math.abs(v) / (tope - piso)); const y = (v) => H - m.b - (H - m.s - m.b) * ((v - piso) / (tope - piso));
    const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': etiqueta }); lineasEje(svg, marcas, y, m, W);
    datos.forEach((s, i) => {
      const cx = m.i + i * ancho + ancho / 2; const n = apilado ? 1 : series.length; const bw = Math.min((apilado ? 22 : 16) * (amplio ? 1.6 : 1), ancho / (n + 1)); const total = n * bw + (n - 1) * 2; let sube = 0; let baja = 0;
      const color = (k) => ((s[k.clave] ?? 0) < 0 && k.negativo) || k.color;
      svg.append(columna({ zona: { x: m.i + i * ancho, y: m.s, width: ancho, height: H - m.s - m.b }, orden: i, titulo: `${mesCorto(s.periodo)} ${s.periodo.slice(0, 4)}`, filas: series.map((k) => [k.nombre, num(s[k.clave] ?? 0), color(k)]),
        barras: series.map((k, j) => {
          const v = s[k.clave] ?? 0; const y0 = apilado ? (v < 0 ? baja : sube) : 0; if (apilado) { if (v < 0) baja += v; else sube += v; } const corte = apilado && y0 !== 0 && v !== 0 ? 2 : 0; // 2 px de aire entre los tramos apilados
          return h('rect', { x: cx - total / 2 + (apilado ? 0 : j * (bw + 2)), y: v < 0 ? y(y0) + corte : y(y0 + v), width: bw, height: v ? Math.max(1, alto(v) - corte) : 0, rx: 3, fill: color(k) });
        }) }));
      svg.append(h('text', { x: cx, y: H - 8, 'text-anchor': 'middle', 'font-size': movil ? 12.5 : 11.5, fill: 'var(--gris)' }, mesCorto(s.periodo)));
    });
    return svg;
  }

  /** Una línea por serie a lo largo de los meses, con el cero marcado. La que tiene `fuerte` va entera; las demás, punteadas. */
  function lineas(serie, series, { etiqueta }) {
    const movil = window.innerWidth < 600; const W = movil ? 380 : 960; const H = movil ? 230 : 280; const m = { i: 44, d: 14, s: 12, b: 28 }; const vals = serie.flatMap((s) => series.map((k) => s[k.clave] ?? 0));
    const { piso, tope, marcas } = eje(Math.min(0, ...vals), Math.max(1, ...vals)); const y = (v) => H - m.b - (H - m.s - m.b) * ((v - piso) / (tope - piso)); const ancho = (W - m.i - m.d) / serie.length; const x = (i) => m.i + (i + 0.5) * ancho;
    const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': etiqueta }); lineasEje(svg, marcas, y, m, W); const cada = Math.ceil(serie.length / (movil ? 5 : 12));
    for (const k of [...series].sort((a, b) => Number(!!a.fuerte) - Number(!!b.fuerte))) {
      if (serie.length > 1) svg.append(h('polyline', { points: serie.map((s, i) => `${x(i).toFixed(1)},${y(s[k.clave] ?? 0).toFixed(1)}`).join(' '), fill: 'none', stroke: k.color, 'stroke-width': k.fuerte ? 3 : 2, 'stroke-dasharray': k.fuerte ? null : '5 5', opacity: k.fuerte ? null : 0.8, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      svg.append(h('circle', { cx: x(serie.length - 1), cy: y(serie.at(-1)[k.clave] ?? 0), r: k.fuerte ? 5 : 3.5, fill: k.color }));
    }
    serie.forEach((s, i) => {
      svg.append(columna({ zona: { x: m.i + i * ancho, y: m.s, width: ancho, height: H - m.s - m.b }, orden: i, titulo: `${mesCorto(s.periodo)} ${s.periodo.slice(0, 4)}`, filas: series.map((k) => [k.nombre, num(s[k.clave] ?? 0), k.color]),
        barras: series.map((k) => h('circle', { class: 'punto', cx: x(i), cy: y(s[k.clave] ?? 0), r: 4.5, fill: k.color, stroke: 'var(--panel)', 'stroke-width': 2 })) }));
      if ((serie.length - 1 - i) % cada === 0) svg.append(h('text', { x: x(i), y: H - 8, 'text-anchor': 'middle', 'font-size': movil ? 12.5 : 11.5, fill: 'var(--gris)' }, `${mesCorto(s.periodo)}${serie.length > 12 ? ` ${s.periodo.slice(2, 4)}` : ''}`));
    });
    return svg;
  }

  /** Niveles de 0 a 100 % en el tiempo: una línea por serie ({ nombre, color, puntos: [{ fecha, nivel }] }). */
  function niveles(series, { etiqueta }) {
    const W = window.innerWidth < 600 ? 380 : 520; const H = 200; const m = { i: 40, d: 12, s: 10, b: 26 };
    const fechas = [...new Set(series.flatMap((s) => s.puntos.map((p) => p.fecha)))].sort(); const t0 = Date.parse(fechas[0]); const t1 = Math.max(Date.parse(fechas.at(-1)), t0 + 86400000);
    const x = (f) => m.i + (W - m.i - m.d) * ((Date.parse(f) - t0) / (t1 - t0)); const y = (v) => m.s + (H - m.s - m.b) * (1 - v / 100);
    const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': etiqueta });
    for (const v of [0, 25, 50, 75, 100]) svg.append(h('line', { x1: m.i, x2: W - m.d, y1: y(v), y2: y(v), stroke: 'var(--linea)' }), h('text', { x: m.i - 6, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 11, fill: 'var(--gris)' }, `${v}%`));
    for (const s of series) svg.append(h('polyline', { class: 'trazo', pathLength: 1, points: s.puntos.map((p) => `${x(p.fecha)},${y(p.nivel)}`).join(' '), fill: 'none', stroke: s.color, 'stroke-width': 2.2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    fechas.forEach((f, i) => {
      const izq = i ? (x(fechas[i - 1]) + x(f)) / 2 : m.i; const der = i < fechas.length - 1 ? (x(f) + x(fechas[i + 1])) / 2 : W - m.d;
      const hoy = series.map((s) => [s, s.puntos.find((p) => p.fecha === f)]).filter(([, p]) => p);
      svg.append(columna({ zona: { x: izq, y: m.s, width: Math.max(1, der - izq), height: H - m.s - m.b }, titulo: fecha(f), filas: hoy.map(([s, p]) => [s.nombre, `${p.nivel}%`, s.color]),
        barras: hoy.map(([s, p]) => h('circle', { class: 'punto', cx: x(f), cy: y(p.nivel), r: 4.5, fill: s.color, stroke: 'var(--panel)', 'stroke-width': 2 })) }));
    });
    svg.append(h('text', { x: m.i, y: H - 8, 'font-size': 11.5, fill: 'var(--gris)' }, fecha(fechas[0]).slice(0, 5)), fechas.length > 1 && h('text', { x: W - m.d, y: H - 8, 'text-anchor': 'end', 'font-size': 11.5, fill: 'var(--gris)' }, fecha(fechas.at(-1)).slice(0, 5)));
    return svg;
  }

  /** Doce meses en miniatura, para comparar filas de una lista. El último, que está en curso, queda más claro. Lo negativo baja desde la línea del cero, en rojo. */
  function chispa(serie, { nombre = 'Páginas', llenar = false } = {}) {
    const W = 120; const H = 32; const max = Math.max(1, ...serie.map((s) => s.paginas)); const min = Math.min(0, ...serie.map((s) => s.paginas)); const ancho = W / serie.length;
    const escala = (H - 2) / (max - min); const cero = H + min * escala;
    return h('svg', { class: 'chispa', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: llenar ? 'none' : null, role: 'img', 'aria-label': `${nombre} por mes` }, serie.map((s, i) => columna({
      zona: { x: i * ancho, y: 0, width: ancho, height: H }, orden: i, titulo: `${mesCorto(s.periodo)} ${s.periodo.slice(0, 4)}`, filas: [[nombre, num(s.paginas), s.paginas < 0 ? 'var(--r)' : 'var(--serie-1)']],
      barras: (() => { const alto = s.paginas ? Math.max(2, Math.abs(s.paginas) * escala) : 1.5; return h('rect', { x: i * ancho + 1, y: s.paginas < 0 ? Math.min(cero, H - alto) : cero - alto, width: ancho - 2, height: alto, rx: 1.5, fill: s.paginas < 0 ? 'var(--r)' : s.paginas ? 'var(--serie-1)' : 'var(--borde)', opacity: i === serie.length - 1 ? 0.55 : 1 }); })() })));
  }

  const leyenda = (items) => h('div', { class: 'leyenda' }, items.map(([c, t]) => h('span', null, h('i', { style: `background:${c}` }), t)));
  return { barras, lineas, niveles, chispa, leyenda };
}
