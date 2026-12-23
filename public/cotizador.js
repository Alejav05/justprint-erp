// Cotizador: a partir del costo del equipo y sus insumos sugiere el abono mensual y los excedentes.
// Dos pestañas: un equipo, o varios equipos en dos grupos (monocromo y color) que comparten una bolsa de páginas cada uno.
// El abono y los excedentes se pueden corregir a mano antes de copiar la cotización. No guarda nada en el servidor.

/**
 * Cuenta pura (sin DOM), la usan la pantalla y las pruebas.
 * Costo por página = tóner (costo ÷ rendimiento) + unidad de imagen (costo ÷ rendimiento); la color consume los cuatro tóneres.
 * Abono = (amortización + insumos de las páginas incluidas + service) ÷ (1 − margen). Excedente = costo por página ÷ (1 − margen).
 */
export function calcularCotizacion(d) {
  const color = d.tipo === 'color';
  const por = (c, r) => (Number(r) > 0 ? Number(c || 0) / Number(r) : NaN);
  const m = Math.min(Math.max(Number(d.margen) || 0, 0), 95) / 100;
  const ui = por(d.uiC, d.uiR); const negro = por(d.kC, d.kR);
  const colores = color ? por(d.cC, d.cR) + por(d.mC, d.mR) + por(d.yC, d.yR) : 0;
  const pagMono = negro + ui; const pagColor = color ? negro + colores + ui : 0;
  const vM = Number(d.vM) || 0; const vC = color ? Number(d.vC) || 0 : 0;
  const amortizacion = Number(d.meses) > 0 ? Number(d.equipo || 0) / Number(d.meses) : NaN;
  const insumos = vM * pagMono + vC * pagColor; const service = Number(d.service) || 0;
  const costo = amortizacion + insumos + service;
  const r = { color, pagMono, pagColor, amortizacion, insumos, service, costo, abono: costo / (1 - m), excMono: pagMono / (1 - m), excColor: color ? pagColor / (1 - m) : 0 };
  r.valido = [r.abono, r.excMono, r.excColor].every(Number.isFinite);
  return r;
}

/** Reparte una bolsa de páginas entre las unidades: las filas con páginas fijadas a mano se respetan y el resto se divide en partes iguales. */
export function repartir(items, bolsa, clave) {
  const fijas = items.filter((x) => x[clave] != null && x[clave] !== '');
  const usadas = fijas.reduce((t, x) => t + Number(x[clave]) * (Number(x.cant) || 0), 0);
  const libres = items.filter((x) => !fijas.includes(x)).reduce((t, x) => t + (Number(x.cant) || 0), 0);
  const cada = libres > 0 ? Math.max(0, (Number(bolsa) || 0) - usadas) / libres : 0;
  return { porItem: items.map((x) => (fijas.includes(x) ? Number(x[clave]) : cada)), sobra: (Number(bolsa) || 0) - usadas - cada * libres, excede: usadas > (Number(bolsa) || 0) };
}

/**
 * Un grupo de equipos del mismo tipo con su bolsa de páginas. Cada fila es un modelo con su cantidad.
 * El abono del grupo sale de sumar el costo de cada unidad con las páginas que le tocan; el excedente es el costo por página promedio
 * (ponderado por las páginas incluidas de cada equipo) con el mismo margen.
 */
export function calcularGrupo(items, tipo, c) {
  const color = tipo === 'color'; const m = Math.min(Math.max(Number(c.margen) || 0, 0), 95) / 100;
  const pm = repartir(items, c.vM, 'pM'); const pc = color ? repartir(items, c.vC, 'pC') : { porItem: items.map(() => 0), excede: false };
  const filas = items.map((x, i) => {
    const r = calcularCotizacion({ ...x, tipo, meses: c.meses, margen: c.margen, service: c.service, vM: pm.porItem[i], vC: pc.porItem[i] });
    return { ...r, cant: Number(x.cant) || 0, pagM: pm.porItem[i], pagC: pc.porItem[i], equipoUsd: Number(x.equipo) || 0 };
  });
  const suma = (f) => filas.reduce((t, x) => t + x.cant * f(x), 0);
  const unidades = suma(() => 1);
  const g = { color, filas, unidades, amortizacion: suma((x) => x.amortizacion), insumos: suma((x) => x.insumos), service: suma((x) => x.service), equipo: suma((x) => x.equipoUsd) };
  g.costo = g.amortizacion + g.insumos + g.service; g.abono = g.costo / (1 - m);
  const prom = (pag, costo) => { const p = suma(pag); return p > 0 ? suma((x) => pag(x) * costo(x)) / p : (unidades ? suma(costo) / unidades : NaN); };
  g.pagMono = prom((x) => x.pagM, (x) => x.pagMono); g.pagColor = color ? prom((x) => x.pagC, (x) => x.pagColor) : 0;
  g.excMono = g.pagMono / (1 - m); g.excColor = color ? g.pagColor / (1 - m) : 0;
  g.excede = pm.excede || pc.excede;
  g.valido = unidades > 0 && filas.every((x) => x.valido) && [g.abono, g.excMono, g.excColor].every(Number.isFinite);
  return g;
}

/** Margen real con un abono elegido a mano y cuántos meses tarda en pagarse el equipo. */
export function resultadoCon(r, abono, equipo) {
  const margen = abono > 0 ? (abono - r.costo) / abono : NaN;
  const aporte = abono - r.insumos - r.service;
  return { margen, ganancia: abono - r.costo, recupero: aporte > 0 ? Math.ceil(Number(equipo || 0) / aporte) : null };
}

/** Resultado acumulado mes a mes: arranca con el equipo en contra y cada mes suma abono − insumos − service. */
export function serieRecupero(r, abono, equipo, meses) {
  const aporte = abono - r.insumos - r.service; const n = Math.max(1, Math.min(120, Math.round(Number(meses) || 0)));
  return Array.from({ length: n }, (_, i) => Math.round((-Number(equipo || 0) + aporte * (i + 1)) * 100) / 100);
}

export function crearCotizador(U) {
  const { h, encabezado, aviso, cajon } = U;
  const BASE = { tipo: 'color', equipo: 900, meses: 24, kC: 45, kR: 2500, cC: 55, cR: 1500, mC: 55, mR: 1500, yC: 55, yR: 1500, uiC: 120, uiR: 25000, vM: 1000, vC: 200, margen: 35, service: 10 };
  const BASE_GRUPO = {
    meses: 24, margen: 35, service: 10,
    mono: { vM: 6000, items: [{ id: 1, modelo: 'Brother HL-L5100DN', cant: 3, equipo: 350, kC: 60, kR: 8000, uiC: 90, uiR: 50000, pM: null }] },
    color: { vM: 2000, vC: 400, items: [{ id: 2, modelo: 'Brother MFC-9970CDW', cant: 2, equipo: 900, kC: 45, kR: 2500, cC: 55, cR: 1500, mC: 55, mR: 1500, yC: 55, yR: 1500, uiC: 120, uiR: 25000, pM: null, pC: null }] },
  };
  const fmt = (n, d) => Number(n).toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const usdF = (n, d = 2) => (Number.isFinite(n) ? `USD ${fmt(n, d)}` : '—');
  const pag = (n) => fmt(n, 0);
  const red = (n, d) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : '');
  const leer = (clave, base) => { try { return { ...structuredClone(base), ...JSON.parse(localStorage.getItem(clave) || '{}') }; } catch { return structuredClone(base); } };
  const escribir = (clave, d) => { try { localStorage.setItem(clave, JSON.stringify(d)); } catch { /* sin almacenamiento */ } };
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const li = (a, b, cls) => h('li', null, h('span', null, a), h('b', { class: cls ?? '' }, b));

  const pestanas = (activa) => h('div', { class: 'pestanas' }, [['', 'Un equipo'], ['grupo', 'Varios equipos']].map(([k, t]) => h('button', { type: 'button', class: k === activa ? 'activa' : '', onclick: () => { location.hash = k ? `#/cotizador/${k}` : '#/cotizador'; } }, t)));

  /** Botón que copia un texto al portapapeles. `texto()` se lee al momento del clic. */
  function botonCopiar(texto) {
    const b = h('button', { type: 'button', class: 'btn btn-principal grande' }, 'Copiar cotización');
    b.addEventListener('click', async () => {
      const t = texto();
      try { await navigator.clipboard.writeText(t); } catch { const a = h('textarea', { style: 'position:fixed;opacity:0' }); a.value = t; document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); }
      aviso('Cotización copiada');
    });
    return b;
  }

  /** Precio final editable: muestra el sugerido y, si se toca, queda fijo hasta "usar". `manual` guarda los fijados. */
  function precioFinal(id, rotulo, dec, manual, k, alCambiar, grande = false) {
    const i = h('input', { id, type: 'number', min: '0', step: 'any', inputmode: 'decimal' });
    const sug = h('button', { type: 'button', class: 'btn-texto cot-sug' });
    i.addEventListener('input', () => { manual[k] = i.value === '' ? null : Number(i.value); alCambiar(false); });
    sug.addEventListener('click', () => { manual[k] = null; alCambiar(true); });
    const caja = h('div', { class: `campo cot-final ${grande ? 'cot-f-abono' : ''}` }, h('label', { for: id }, rotulo), h('div', { class: 'cot-unidad' }, h('span', null, 'USD'), i), sug);
    return {
      caja,
      valor: (sugerido) => manual[k] ?? red(sugerido, dec),
      pintar(sugerido, todo) {
        const fijo = manual[k] != null;
        if ((todo || !fijo) && document.activeElement !== i) i.value = fijo ? manual[k] : red(sugerido, dec);
        sug.textContent = fijo ? `Sugerido ${usdF(sugerido, dec)} · usar` : `Sugerido ${usdF(sugerido, dec)}`;
        sug.disabled = !fijo; caja.classList.toggle('editado', fijo);
      },
    };
  }

  /** Gráfico de barras del resultado acumulado por mes con la línea del break even. */
  function graficoRecupero() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('role', 'img');
    const resumen = h('p', { class: 'apoyo cot-graf-sub' });
    const el = h('div', { class: 'tarjeta cot-graf' }, h('h2', null, 'Evolución mes a mes'), resumen, h('div', { class: 'cot-fig' }, svg));
    let serie = []; let equilibrio = null; let inversion = 0; let reintentos = 0;
    function dibujar() {
      const W = svg.clientWidth; const H = svg.clientHeight;
      // Al abrir la pantalla el gráfico todavía no está en la página: reintenta en los próximos cuadros hasta que tenga tamaño.
      if (!W || !H) { if (reintentos < 60) { reintentos += 1; requestAnimationFrame(dibujar); } return; }
      reintentos = 0;
      if (!serie.length || !serie.every(Number.isFinite)) { svg.innerHTML = ''; return; }
      const n = serie.length; const lo = Math.min(0, -inversion, ...serie); const hi = Math.max(0, ...serie);
      const izq = 74; const der = 12; const arr = 26; const aba = 26;
      const y = (v) => arr + ((hi - v) / ((hi - lo) || 1)) * (H - arr - aba); const bw = (W - izq - der) / n; const y0 = y(0);
      let t = '';
      for (const v of new Set([lo, 0, hi])) t += `<line x1="${izq}" x2="${W - der}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 0 ? 'var(--gris)' : 'var(--linea)'}" stroke-width="1"/><text x="${izq - 8}" y="${y(v) + 4}" text-anchor="end">${esc(usdF(v, 0))}</text>`;
      serie.forEach((v, i) => {
        const x = izq + i * bw + bw * 0.14; const w = Math.max(1, bw * 0.72); const top = Math.min(y(v), y0); const alto = Math.max(1, Math.abs(y(v) - y0));
        t += `<rect x="${x}" y="${top}" width="${w}" height="${alto}" rx="2" fill="${v < 0 ? 'var(--serie-n)' : 'var(--serie-2)'}"><title>Mes ${i + 1}: ${esc(usdF(v, 0))}</title></rect>`;
      });
      const paso = Math.ceil(n / (W < 520 ? 6 : 12));
      for (let i = 0; i < n; i += paso) t += `<text x="${izq + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${i + 1}</text>`;
      if ((n - 1) % paso) t += `<text x="${izq + (n - 1) * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${n}</text>`;
      if (equilibrio && equilibrio <= n) {
        const x = izq + (equilibrio - 1) * bw + bw / 2; const fin = x > W * 0.7;
        t += `<line x1="${x}" x2="${x}" y1="${arr - 14}" y2="${H - aba}" stroke="var(--serie-1)" stroke-width="2" stroke-dasharray="4 3"/><text x="${x + (fin ? -8 : 8)}" y="${arr - 4}" text-anchor="${fin ? 'end' : 'start'}" class="fuerte">Break even: mes ${equilibrio}</text>`;
      }
      svg.innerHTML = t;
    }
    const observador = new ResizeObserver(dibujar); observador.observe(svg);
    return {
      el,
      /** r: objeto con costo, insumos y service; quien: "el equipo" o "los equipos". */
      actualizar(r, abono, equipo, meses, valido, quien) {
        const res = resultadoCon(r, abono, equipo); equilibrio = res.recupero; inversion = Number(equipo) || 0;
        serie = valido ? serieRecupero(r, abono, equipo, Math.max(Number(meses) || 0, equilibrio ? equilibrio + 2 : 0)) : [];
        resumen.textContent = !serie.length ? 'Completá los datos para ver la evolución.' : equilibrio
          ? `Recuperás ${quien} en el mes ${equilibrio}. Al mes ${serie.length} llevás ${usdF(serie.at(-1), 0)}.`
          : `Con este abono ${quien} no se recupera${quien === 'los equipos' ? 'n' : ''}.`;
        svg.setAttribute('aria-label', resumen.textContent);
        dibujar();
        return res;
      },
    };
  }

  /* ---------- un equipo ---------- */
  function vistaUnEquipo(destino) {
    const CLAVE = 'erp-cotizador';
    let d = leer(CLAVE, BASE);
    const guardar = () => escribir(CLAVE, d);
    const manual = { abono: null, excMono: null, excColor: null };

    const num = (k, sufijo) => {
      const i = h('input', { id: `cot-${k}`, type: 'number', min: '0', step: 'any', inputmode: 'decimal', value: d[k] });
      i.addEventListener('input', () => { d[k] = i.value === '' ? 0 : Number(i.value); guardar(); pintar(); });
      return h('div', { class: 'cot-unidad' }, i, h('span', null, sufijo));
    };
    const campo = (k, rotulo, sufijo, extra) => h('div', { class: `campo ${extra ?? ''}` }, h('label', { for: `cot-${k}` }, rotulo), num(k, sufijo));
    const par = (k, rotulo, extra) => h('div', { class: `cot-par ${extra ?? ''}` }, h('span', { class: 'cot-punto', style: `background:var(--cot-${k})` }), campo(`${k}C`, rotulo, 'USD'), campo(`${k}R`, 'Rinde', 'pág.'));

    const bMono = h('button', { type: 'button' }, 'Monocromo'); const bColor = h('button', { type: 'button' }, 'Color');
    const tipo = (t) => { d.tipo = t; guardar(); pintar(); };
    bMono.addEventListener('click', () => tipo('mono')); bColor.addEventListener('click', () => tipo('color'));

    const costos = h('div', { class: 'tarjeta' },
      h('h2', null, 'Equipo'),
      h('div', { class: 'dos-col' }, campo('equipo', 'Costo', 'USD'), campo('meses', 'Amortización', 'meses')),
      h('div', { class: 'seg-chico cot-tipo', role: 'group', 'aria-label': 'Tipo de equipo' }, bMono, bColor),
      h('h2', { style: 'margin-top:20px' }, 'Tóner'),
      par('k', 'Negro'), par('c', 'Cian', 'cot-color'), par('m', 'Magenta', 'cot-color'), par('y', 'Amarillo', 'cot-color'),
      h('h2', { style: 'margin-top:8px' }, 'Unidad de imagen'),
      h('div', { class: 'dos-col' }, campo('uiC', 'Costo', 'USD'), campo('uiR', 'Rinde', 'pág.')),
      h('h2', { style: 'margin-top:8px' }, 'Abono'),
      h('div', { class: 'dos-col' }, campo('vM', 'Páginas mono incluidas', 'pág.'), campo('vC', 'Páginas color incluidas', 'pág.', 'cot-color'), campo('margen', 'Margen sobre el precio', '%'), campo('service', 'Service por mes', 'USD')));

    const fAbono = precioFinal('cot-f-abono', 'Abono mensual', 2, manual, 'abono', (t) => pintar(t), true);
    const fMono = precioFinal('cot-f-excMono', 'Excedente mono', 3, manual, 'excMono', (t) => pintar(t));
    const fColor = precioFinal('cot-f-excColor', 'Excedente color', 3, manual, 'excColor', (t) => pintar(t));
    fColor.caja.classList.add('cot-color');
    const incluye = h('p', { class: 'apoyo cot-incluye' });
    const datos = h('ul', { class: 'lista cot-datos' });
    const error = h('div', { class: 'error oculto', role: 'alert' }, 'Revisá que los rendimientos y la amortización sean mayores a cero.');
    let texto = '';
    const copiar = botonCopiar(() => texto);
    const reiniciar = h('button', { type: 'button', class: 'btn-texto' }, 'Volver a los valores de ejemplo');
    reiniciar.addEventListener('click', () => { d = structuredClone(BASE); guardar(); manual.abono = manual.excMono = manual.excColor = null; for (const k of Object.keys(BASE)) { const i = raiz.querySelector(`#cot-${k}`); if (i) i.value = d[k]; } pintar(); });
    const resultado = h('div', { class: 'tarjeta cot-resultado' }, h('h2', null, 'Cotización'), error, fAbono.caja, incluye, h('div', { class: 'dos-col' }, fMono.caja, fColor.caja), datos, copiar);
    const grafico = graficoRecupero();
    const raiz = h('div', null, h('div', { class: 'rejilla cot' }, costos, resultado), grafico.el);

    function pintar(todo = true) {
      bMono.setAttribute('aria-pressed', String(d.tipo !== 'color')); bColor.setAttribute('aria-pressed', String(d.tipo === 'color'));
      raiz.querySelectorAll('.cot-color').forEach((e) => e.classList.toggle('oculto', d.tipo !== 'color'));
      const r = calcularCotizacion(d);
      error.classList.toggle('oculto', r.valido);
      fAbono.pintar(r.abono, todo); fMono.pintar(r.excMono, todo); fColor.pintar(r.excColor, todo);
      const abono = Number(fAbono.valor(r.abono)); const exM = Number(fMono.valor(r.excMono)); const exC = Number(fColor.valor(r.excColor));
      const vM = Number(d.vM) || 0; const vC = Number(d.vC) || 0;
      incluye.textContent = `Incluye ${pag(vM)} páginas mono${r.color ? ` y ${pag(vC)} color` : ''}.`;
      const res = grafico.actualizar(r, abono, d.equipo, d.meses, r.valido || manual.abono != null, 'el equipo');
      datos.replaceChildren(
        li('Costo por página mono', usdF(r.pagMono, 4)),
        r.color && li('Costo por página color', usdF(r.pagColor, 4)),
        li('Costo mensual', usdF(r.costo)),
        li('Margen', Number.isFinite(res.margen) ? `${fmt(res.margen * 100, 1)}% · ${usdF(res.ganancia)} por mes` : '—', res.ganancia < 0 ? 'neg' : ''),
        li('El equipo se paga en', res.recupero ? `${res.recupero} ${res.recupero === 1 ? 'mes' : 'meses'}` : 'No se paga', res.recupero ? '' : 'neg'),
      );
      texto = [`Abono fijo mensual: ${usdF(abono)}`,
        `Incluye ${pag(vM)} páginas mono${r.color ? ` + ${pag(vC)} páginas color` : ''}`,
        `Excedente: ${usdF(exM, 3)} por página mono, desde la ${pag(vM + 1)}${r.color ? `; ${usdF(exC, 3)} por página color, desde la ${pag(vC + 1)}` : ''}`,
        'Precios en USD, IVA no incluido.'].join('\n');
      copiar.disabled = !r.valido && manual.abono == null;
    }

    destino.append(encabezado('Cotizador', 'Cargá los costos y ajustá el precio final.', reiniciar), pestanas(''), raiz);
    pintar();
  }

  /* ---------- varios equipos ---------- */
  function vistaGrupo(destino) {
    const CLAVE = 'erp-cotizador-grupo';
    let d = leer(CLAVE, BASE_GRUPO);
    const guardar = () => escribir(CLAVE, d);
    const manual = { mono: { abono: null, excMono: null }, color: { abono: null, excMono: null, excColor: null } };
    const NOMBRE = { mono: 'monocromo', color: 'color' };

    // Condiciones comunes a los dos grupos.
    const comun = (k, rotulo, sufijo) => {
      const i = h('input', { id: `cg-${k}`, type: 'number', min: '0', step: 'any', inputmode: 'decimal', value: d[k] });
      i.addEventListener('input', () => { d[k] = i.value === '' ? 0 : Number(i.value); guardar(); pintar(); });
      return h('div', { class: 'campo' }, h('label', { for: `cg-${k}` }, rotulo), h('div', { class: 'cot-unidad' }, i, h('span', null, sufijo)));
    };
    const condiciones = h('div', { class: 'tarjeta' }, h('div', { class: 'cot-tres' }, comun('meses', 'Amortización', 'meses'), comun('margen', 'Margen sobre el precio', '%'), comun('service', 'Service por equipo y mes', 'USD')));

    /** Formulario del equipo en el cajón lateral: alta o edición de una fila del grupo. */
    function editarEquipo(tipo, actual) {
      const color = tipo === 'color';
      const x = actual ? { ...actual } : { id: Date.now(), modelo: '', cant: 1, equipo: '', kC: '', kR: '', uiC: '', uiR: '', pM: null, ...(color ? { cC: '', cR: '', mC: '', mR: '', yC: '', yR: '', pC: null } : {}) };
      cajon(actual ? 'Editar equipo' : `Agregar equipo ${NOMBRE[tipo]}`, (cerrar) => {
        const inp = (k, rotulo, sufijo, tipoInput = 'number') => {
          const i = h('input', { type: tipoInput, value: x[k] ?? '', ...(tipoInput === 'number' ? { min: '0', step: 'any', inputmode: 'decimal' } : { maxlength: 80 }) });
          i.addEventListener('input', () => { x[k] = tipoInput === 'number' ? (i.value === '' ? '' : Number(i.value)) : i.value; });
          return h('div', { class: 'campo' }, h('label', null, rotulo), sufijo ? h('div', { class: 'cot-unidad' }, i, h('span', null, sufijo)) : i);
        };
        const toner = (k, rotulo) => h('div', { class: 'cot-par' }, h('span', { class: 'cot-punto', style: `background:var(--cot-${k})` }), inp(`${k}C`, rotulo, 'USD'), inp(`${k}R`, 'Rinde', 'pág.'));
        const error = h('div', { class: 'error oculto', role: 'alert' });
        return h('form', { class: 'cot', onsubmit: (ev) => {
          ev.preventDefault();
          const faltan = ['cant', 'equipo', 'kC', 'kR', 'uiC', 'uiR', ...(color ? ['cC', 'cR', 'mC', 'mR', 'yC', 'yR'] : [])].filter((k) => !(Number(x[k]) > 0));
          if (faltan.length) { error.textContent = 'Completá cantidad, costo del equipo y costo y rendimiento de cada insumo.'; error.classList.remove('oculto'); return; }
          if (!String(x.modelo).trim()) x.modelo = color ? 'Equipo color' : 'Equipo monocromo';
          const lista = d[tipo].items; const k = lista.findIndex((y) => y.id === x.id);
          if (k >= 0) lista[k] = x; else lista.push(x);
          guardar(); cerrar(); pintar();
        } }, error, inp('modelo', 'Modelo', null, 'text'), h('div', { class: 'dos-col' }, inp('cant', 'Cantidad', 'equipos'), inp('equipo', 'Costo por equipo', 'USD')),
        h('h2', { style: 'margin-top:8px' }, 'Tóner'), toner('k', 'Negro'), color && [toner('c', 'Cian'), toner('m', 'Magenta'), toner('y', 'Amarillo')],
        h('h2', { style: 'margin-top:8px' }, 'Unidad de imagen'), h('div', { class: 'dos-col' }, inp('uiC', 'Costo', 'USD'), inp('uiR', 'Rinde', 'pág.')),
        h('button', { class: 'btn btn-principal grande', type: 'submit' }, actual ? 'Guardar' : 'Agregar'));
      });
    }

    /** Tarjeta de un grupo: bolsa de páginas, listado de equipos y precios del grupo. */
    function armarGrupo(tipo) {
      const color = tipo === 'color'; const g = d[tipo];
      const bolsa = (k, rotulo) => {
        const i = h('input', { id: `cg-${tipo}-${k}`, type: 'number', min: '0', step: 'any', inputmode: 'decimal', value: g[k] });
        i.addEventListener('input', () => { g[k] = i.value === '' ? 0 : Number(i.value); guardar(); pintar(); });
        return h('div', { class: 'campo' }, h('label', { for: `cg-${tipo}-${k}` }, rotulo), h('div', { class: 'cot-unidad' }, i, h('span', null, 'pág.')));
      };
      const agregar = h('button', { type: 'button', class: 'btn' }, '+ Agregar equipo');
      agregar.addEventListener('click', () => editarEquipo(tipo));
      const cuerpo = h('div');
      const nota = h('p', { class: 'apoyo cot-aviso oculto' });
      const m = manual[tipo];
      const fAbono = precioFinal(`cg-${tipo}-abono`, 'Abono del grupo', 2, m, 'abono', (t) => pintar(t));
      const fMono = precioFinal(`cg-${tipo}-excMono`, 'Excedente mono', 3, m, 'excMono', (t) => pintar(t));
      const fColor = color ? precioFinal(`cg-${tipo}-excColor`, 'Excedente color', 3, m, 'excColor', (t) => pintar(t)) : null;
      const datos = h('ul', { class: 'lista cot-datos' });
      const el = h('div', { class: 'tarjeta cot-grupo' },
        h('div', { class: 'cot-grupo-cab' }, h('h2', null, `Equipos ${NOMBRE[tipo]}`), agregar),
        h('div', { class: 'cot-grupo-cuerpo' },
          h('div', null, h('div', { class: color ? 'dos-col' : 'cot-una' }, bolsa('vM', 'Páginas mono incluidas del grupo'), color && bolsa('vC', 'Páginas color incluidas del grupo')), nota, cuerpo),
          h('div', { class: 'cot-grupo-precios' }, fAbono.caja, fMono.caja, fColor?.caja, datos)));

      const paginas = (x, k, auto) => {
        const i = h('input', { type: 'number', min: '0', step: 'any', inputmode: 'numeric', value: x[k] ?? '', placeholder: pag(auto), 'aria-label': `Páginas ${k === 'pM' ? 'mono' : 'color'} por equipo` });
        i.addEventListener('change', () => { x[k] = i.value === '' ? null : Number(i.value); guardar(); pintar(); });
        return h('div', { class: 'cot-pag' }, color && h('span', null, k === 'pM' ? 'Mono' : 'Color'), i);
      };

      return {
        el,
        pintar(todo) {
          const r = calcularGrupo(g.items, tipo, { meses: d.meses, margen: d.margen, service: d.service, vM: g.vM, vC: g.vC });
          if (!g.items.length) {
            cuerpo.replaceChildren(h('div', { class: 'vacio' }, h('b', null, `Sin equipos ${NOMBRE[tipo]}`), 'Agregá un modelo con su cantidad y costos.'));
          } else {
            cuerpo.replaceChildren(h('table', { class: 'tarjetas cot-tabla' },
              h('thead', null, h('tr', null, h('th', null, 'Modelo'), h('th', { class: 'num' }, 'Cant.'), h('th', { class: 'num' }, 'Costo/pág.'), h('th', { class: 'num' }, 'Páginas por equipo'), h('th', { class: 'num' }, 'Costo por mes'), h('th'))),
              h('tbody', null, g.items.map((x, i) => { const f = r.filas[i]; return h('tr', null,
                h('td', { 'data-rotulo': 'Modelo' }, h('b', null, x.modelo), h('div', { class: 'apoyo' }, usdF(Number(x.equipo), 0))),
                h('td', { class: 'num', 'data-rotulo': 'Cantidad' }, pag(f.cant)),
                h('td', { class: 'num', 'data-rotulo': 'Costo por página' }, h('div', null, usdF(f.pagMono, 4)), color && h('div', { class: 'apoyo' }, `color ${usdF(f.pagColor, 4)}`)),
                h('td', { class: 'num', 'data-rotulo': 'Páginas por equipo' }, paginas(x, 'pM', f.pagM), color && paginas(x, 'pC', f.pagC)),
                h('td', { class: 'num', 'data-rotulo': 'Costo por mes' }, usdF(f.costo * f.cant)),
                h('td', { class: 'num cot-acciones' }, h('button', { type: 'button', class: 'btn-texto', onclick: () => editarEquipo(tipo, x) }, 'Editar'), h('button', { type: 'button', class: 'btn-texto', onclick: () => { g.items = g.items.filter((y) => y !== x); guardar(); pintar(); } }, 'Quitar')));
              }))));
          }
          nota.textContent = r.excede ? 'Las páginas fijadas a mano superan la bolsa del grupo.' : 'Dejá vacías las páginas por equipo para repartir la bolsa en partes iguales.';
          nota.classList.toggle('oculto', !g.items.length); nota.classList.toggle('neg', r.excede);
          fAbono.pintar(r.abono, todo); fMono.pintar(r.excMono, todo); fColor?.pintar(r.excColor, todo);
          const abono = g.items.length ? Number(fAbono.valor(r.abono)) || 0 : 0;
          const res = resultadoCon(r, abono, r.equipo);
          datos.replaceChildren(li('Costo mensual', usdF(r.costo)), li('Margen', Number.isFinite(res.margen) ? `${fmt(res.margen * 100, 1)}%` : '—', res.ganancia < 0 ? 'neg' : ''));
          el.querySelector('.cot-grupo-precios').classList.toggle('oculto', !g.items.length);
          return { r, abono, exM: Number(fMono.valor(r.excMono)), exC: fColor ? Number(fColor.valor(r.excColor)) : 0, hay: g.items.length > 0 };
        },
      };
    }

    const grupos = { mono: armarGrupo('mono'), color: armarGrupo('color') };
    const totalAbono = h('div', { class: 'cot-total-valor' });
    const totalDatos = h('ul', { class: 'lista cot-datos' });
    let texto = '';
    const copiar = botonCopiar(() => texto);
    const grafico = graficoRecupero();
    const total = h('div', { class: 'tarjeta cot-total' }, h('div', null, h('p', { class: 'etiqueta' }, 'Abono total'), totalAbono, totalDatos), h('div', { class: 'cot-total-copiar' }, copiar));
    const reiniciar = h('button', { type: 'button', class: 'btn-texto' }, 'Volver a los valores de ejemplo');
    reiniciar.addEventListener('click', () => { d = structuredClone(BASE_GRUPO); guardar(); location.reload(); });

    function pintar(todo = true) {
      const a = grupos.mono.pintar(todo); const b = grupos.color.pintar(todo);
      const hay = [a, b].filter((x) => x.hay);
      const suma = (f) => hay.reduce((t, x) => t + f(x), 0);
      const tot = { costo: suma((x) => x.r.costo), insumos: suma((x) => x.r.insumos), service: suma((x) => x.r.service) };
      const abono = suma((x) => x.abono); const equipo = suma((x) => x.r.equipo);
      const valido = hay.length > 0 && hay.every((x) => x.r.valido);
      totalAbono.textContent = hay.length ? usdF(abono) : '—';
      const res = grafico.actualizar(tot, abono, equipo, d.meses, valido, 'los equipos');
      totalDatos.replaceChildren(
        li('Equipos', `${pag(a.hay ? a.r.unidades : 0)} mono · ${pag(b.hay ? b.r.unidades : 0)} color`),
        li('Inversión en equipos', usdF(equipo, 0)),
        li('Margen', Number.isFinite(res.margen) ? `${fmt(res.margen * 100, 1)}% · ${usdF(res.ganancia)} por mes` : '—', res.ganancia < 0 ? 'neg' : ''),
        li('Los equipos se pagan en', res.recupero ? `${res.recupero} ${res.recupero === 1 ? 'mes' : 'meses'}` : 'No se pagan', res.recupero ? '' : 'neg'));
      const lineas = ['Equipos:'];
      for (const [t, x] of [['mono', a], ['color', b]]) if (x.hay) for (const y of d[t].items) lineas.push(`- ${pag(y.cant)} × ${y.modelo} (${NOMBRE[t]})`);
      lineas.push(`Abono fijo mensual: ${usdF(abono)}${a.hay && b.hay ? ` (monocromo ${usdF(a.abono)} + color ${usdF(b.abono)})` : ''}`);
      if (a.hay) lineas.push(`Equipos monocromo: incluye ${pag(d.mono.vM)} páginas mono. Excedente ${usdF(a.exM, 3)} por página, desde la ${pag(d.mono.vM + 1)}.`);
      if (b.hay) lineas.push(`Equipos color: incluye ${pag(d.color.vM)} páginas mono + ${pag(d.color.vC)} color. Excedente ${usdF(b.exM, 3)} por página mono, desde la ${pag(d.color.vM + 1)}; ${usdF(b.exC, 3)} por página color, desde la ${pag(d.color.vC + 1)}.`);
      lineas.push('Precios en USD, IVA no incluido.');
      texto = lineas.join('\n'); copiar.disabled = !hay.length;
    }

    destino.append(encabezado('Cotizador', 'Varios equipos: cada grupo reparte sus páginas entre sus equipos.', reiniciar), pestanas('grupo'),
      h('div', { class: 'cot-grupos' }, condiciones, grupos.mono.el, grupos.color.el, total, grafico.el));
    pintar();
  }

  function vistaCotizador(destino, modo) { if (modo === 'grupo') vistaGrupo(destino); else vistaUnEquipo(destino); }

  return { vistaCotizador };
}
