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
  window.addEventListener('hashchange', cerrar); window.addEventListener('scroll', cerrar, { passive: true });

  /** Agrupa las barras de un mes. `zona` es el rectángulo que responde al puntero, más grande que las barras. */
  return function columna({ zona, titulo, filas, barras, orden = 0 }) {
    return h('g', { class: 'columna', role: 'img', style: `--orden:${orden}`, 'aria-label': `${titulo}: ${filas.map(([n, v]) => `${n} ${v}`).join(', ')}`,
      onpointermove: (ev) => mostrar(ev, titulo, filas), onpointerdown: (ev) => mostrar(ev, titulo, filas), onpointerleave: cerrar },
    h('rect', { ...zona, fill: 'transparent' }), h('g', { class: 'columna-barras' }, barras));
  };
}
