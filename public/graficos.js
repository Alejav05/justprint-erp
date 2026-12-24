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
  const num = (n) => Number(n ?? 0).toLocaleString('es-AR');

  /** Barras por mes, una al lado de la otra o apiladas. */
  function barras(serie, series, { etiqueta, entero = false, apilado = false, amplio = false }) {
    const movil = window.innerWidth < 600; const datos = movil ? serie.slice(-6) : serie;
    const W = movil ? 380 : amplio ? 960 : 520; const H = amplio && !movil ? 260 : 200; const m = { i: 40, d: 8, s: 10, b: 26 };
    const max = Math.max(1, ...(apilado ? datos.map((s) => series.reduce((t, k) => t + (s[k.clave] ?? 0), 0)) : datos.flatMap((s) => series.map((k) => s[k.clave] ?? 0))));
    const crudo = max / 4; const pot = 10 ** Math.floor(Math.log10(crudo)); let paso = [1, 2, 2.5, 5, 10].map((f) => f * pot).find((v) => v >= crudo); if (entero) paso = Math.max(1, Math.ceil(paso)); const tope = paso * 4;
    const ancho = (W - m.i - m.d) / datos.length; const alto = (v) => (H - m.s - m.b) * (v / tope); const y = (v) => H - m.b - alto(v);
    const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': etiqueta });
    for (let k = 0; k <= 4; k += 1) { const v = paso * k; svg.append(h('line', { x1: m.i, x2: W - m.d, y1: y(v), y2: y(v), stroke: 'var(--linea)' }), h('text', { x: m.i - 6, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 11, fill: 'var(--gris)' }, v >= 1000 ? `${String(v / 1000).replace('.', ',')}k` : v)); }
    datos.forEach((s, i) => {
      const cx = m.i + i * ancho + ancho / 2; const n = apilado ? 1 : series.length; const bw = Math.min((apilado ? 22 : 16) * (amplio ? 1.6 : 1), ancho / (n + 1)); const total = n * bw + (n - 1) * 2; let base = 0;
      svg.append(columna({ zona: { x: m.i + i * ancho, y: m.s, width: ancho, height: H - m.s - m.b }, orden: i, titulo: `${mesCorto(s.periodo)} ${s.periodo.slice(0, 4)}`, filas: series.map((k) => [k.nombre, num(s[k.clave] ?? 0), k.color]),
        barras: series.map((k, j) => {
          const v = s[k.clave] ?? 0; const y0 = base; if (apilado) base += v; const corte = apilado && y0 > 0 && v > 0 ? 2 : 0; // 2 px de aire entre los tramos apilados
          return h('rect', { x: cx - total / 2 + (apilado ? 0 : j * (bw + 2)), y: y(y0 + v), width: bw, height: Math.max(0, alto(v) - corte), rx: 3, fill: k.color });
        }) }));
      svg.append(h('text', { x: cx, y: H - 8, 'text-anchor': 'middle', 'font-size': movil ? 12.5 : 11.5, fill: 'var(--gris)' }, mesCorto(s.periodo)));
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
  return { barras, niveles, chispa, leyenda };
}
