// Cotizador: a partir del costo del equipo y sus insumos sugiere el abono mensual y los excedentes.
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
  const { h, encabezado, aviso } = U;
  const CLAVE = 'erp-cotizador';
  const BASE = { tipo: 'color', equipo: 900, meses: 24, kC: 45, kR: 2500, cC: 55, cR: 1500, mC: 55, mR: 1500, yC: 55, yR: 1500, uiC: 120, uiR: 25000, vM: 1000, vC: 200, margen: 35, service: 10 };
  const fmt = (n, d) => Number(n).toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const usdF = (n, d = 2) => (Number.isFinite(n) ? `USD ${fmt(n, d)}` : '—');
  const pag = (n) => fmt(n, 0);
  const red = (n, d) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : '');

  function vistaCotizador(destino) {
    let d; try { d = { ...BASE, ...JSON.parse(localStorage.getItem(CLAVE) || '{}') }; } catch { d = { ...BASE }; }
    const guardar = () => { try { localStorage.setItem(CLAVE, JSON.stringify(d)); } catch { /* sin almacenamiento */ } };
    const manual = { abono: null, excMono: null, excColor: null };

    const num = (k, sufijo, attrs = {}) => {
      const i = h('input', { id: `cot-${k}`, type: 'number', min: '0', step: 'any', inputmode: 'decimal', value: d[k], ...attrs });
      i.addEventListener('input', () => { d[k] = i.value === '' ? 0 : Number(i.value); guardar(); pintar(); });
      return sufijo ? h('div', { class: 'cot-unidad' }, i, h('span', null, sufijo)) : i;
    };
    const campo = (k, rotulo, sufijo, extra) => h('div', { class: `campo ${extra ?? ''}` }, h('label', { for: `cot-${k}` }, rotulo), num(k, sufijo));
    const par = (k, rotulo, extra) => h('div', { class: `cot-par ${extra ?? ''}` }, h('span', { class: 'cot-punto', style: `background:var(--cot-${k})` }), campo(`${k}C`, `${rotulo}`, 'USD'), campo(`${k}R`, 'Rinde', 'pág.'));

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

    // Resultado: los tres precios finales son editables; si se tocan, quedan fijos hasta "Usar sugerido".
    const final = (k, rotulo, dec) => {
      const i = h('input', { id: `cot-f-${k}`, type: 'number', min: '0', step: 'any', inputmode: 'decimal' });
      const sug = h('button', { type: 'button', class: 'btn-texto cot-sug' });
      i.addEventListener('input', () => { manual[k] = i.value === '' ? null : Number(i.value); pintar(false); });
      sug.addEventListener('click', () => { manual[k] = null; pintar(); });
      return { k, dec, i, sug, caja: h('div', { class: `campo cot-final cot-f-${k}` }, h('label', { for: `cot-f-${k}` }, rotulo), h('div', { class: 'cot-unidad' }, h('span', { class: 'pre' }, 'USD'), i), sug) };
    };
    const fAbono = final('abono', 'Abono mensual', 2); const fMono = final('excMono', 'Excedente mono', 3); const fColor = final('excColor', 'Excedente color', 3);
    const incluye = h('p', { class: 'apoyo cot-incluye' });
    const datos = h('ul', { class: 'lista cot-datos' });
    const error = h('div', { class: 'error oculto', role: 'alert' }, 'Revisá que los rendimientos y la amortización sean mayores a cero.');
    let texto = '';
    const copiar = h('button', { type: 'button', class: 'btn btn-principal grande' }, 'Copiar cotización');
    copiar.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(texto); } catch {
        const t = h('textarea', { style: 'position:fixed;opacity:0' }); t.value = texto; document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
      }
      aviso('Cotización copiada');
    });
    const reiniciar = h('button', { type: 'button', class: 'btn-texto' }, 'Volver a los valores de ejemplo');
    reiniciar.addEventListener('click', () => { d = { ...BASE }; guardar(); manual.abono = manual.excMono = manual.excColor = null; for (const k of Object.keys(BASE)) { const i = raiz.querySelector(`#cot-${k}`); if (i) i.value = d[k]; } pintar(); });
    fColor.caja.classList.add('cot-color');
    const resultado = h('div', { class: 'tarjeta cot-resultado' }, h('h2', null, 'Cotización'), error, fAbono.caja, incluye, h('div', { class: 'dos-col' }, fMono.caja, fColor.caja), datos, copiar);

    // Gráfico: resultado acumulado por mes y el mes en que se alcanza el break even.
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('role', 'img');
    const resumen = h('p', { class: 'apoyo cot-graf-sub' });
    const grafico = h('div', { class: 'tarjeta cot-graf' }, h('h2', null, 'Evolución mes a mes'), resumen, h('div', { class: 'cot-fig' }, svg));
    let serie = []; let equilibrio = null;
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    let reintentos = 0;
    function dibujar() {
      const W = svg.clientWidth; const H = svg.clientHeight;
      // Al abrir la pantalla el gráfico todavía no está en la página: reintenta en los próximos cuadros hasta que tenga tamaño.
      if (!W || !H) { if (reintentos < 60) { reintentos += 1; requestAnimationFrame(dibujar); } return; }
      reintentos = 0;
      if (!serie.length || !serie.every(Number.isFinite)) { svg.innerHTML = ''; return; }
      const n = serie.length; const lo = Math.min(0, -Number(d.equipo || 0), ...serie); const hi = Math.max(0, ...serie);
      const izq = 70; const der = 12; const arr = 26; const aba = 26;
      const y = (v) => arr + ((hi - v) / ((hi - lo) || 1)) * (H - arr - aba); const bw = (W - izq - der) / n; const y0 = y(0);
      let t = '';
      for (const v of new Set([lo, 0, hi])) { t += `<line x1="${izq}" x2="${W - der}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 0 ? '#6B7C88' : '#E1E7EC'}" stroke-width="1"/><text x="${izq - 8}" y="${y(v) + 4}" text-anchor="end">${esc(usdF(v, 0))}</text>`; }
      serie.forEach((v, i) => {
        const x = izq + i * bw + bw * 0.14; const w = Math.max(1, bw * 0.72); const top = Math.min(y(v), y0); const alto = Math.max(1, Math.abs(y(v) - y0));
        t += `<rect x="${x}" y="${top}" width="${w}" height="${alto}" rx="2" fill="${v < 0 ? '#CBD8DE' : '#00BCD4'}"><title>Mes ${i + 1}: ${esc(usdF(v, 0))}</title></rect>`;
      });
      const paso = Math.ceil(n / (W < 520 ? 6 : 12));
      for (let i = 0; i < n; i += paso) t += `<text x="${izq + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${i + 1}</text>`;
      if ((n - 1) % paso) t += `<text x="${izq + (n - 1) * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${n}</text>`;
      if (equilibrio && equilibrio <= n) {
        const x = izq + (equilibrio - 1) * bw + bw / 2; const fin = x > W * 0.7;
        t += `<line x1="${x}" x2="${x}" y1="${arr - 14}" y2="${H - aba}" stroke="#0D1B2A" stroke-width="2" stroke-dasharray="4 3"/><text x="${x + (fin ? -8 : 8)}" y="${arr - 4}" text-anchor="${fin ? 'end' : 'start'}" class="fuerte">Break even: mes ${equilibrio}</text>`;
      }
      svg.innerHTML = t;
    }
    const observador = new ResizeObserver(dibujar); observador.observe(svg);

    const raiz = h('div', null, h('div', { class: 'rejilla cot' }, costos, resultado), grafico);

    function pintar(todo = true) {
      bMono.setAttribute('aria-pressed', String(d.tipo !== 'color')); bColor.setAttribute('aria-pressed', String(d.tipo === 'color'));
      raiz.querySelectorAll('.cot-color').forEach((e) => e.classList.toggle('oculto', d.tipo !== 'color'));
      const r = calcularCotizacion(d);
      error.classList.toggle('oculto', r.valido);
      for (const f of [fAbono, fMono, fColor]) {
        const sugerido = r[f.k]; const fijo = manual[f.k] != null;
        if (todo || !fijo) { if (document.activeElement !== f.i) f.i.value = fijo ? manual[f.k] : red(sugerido, f.dec); }
        f.sug.textContent = fijo ? `Sugerido ${usdF(sugerido, f.dec)} · usar` : `Sugerido ${usdF(sugerido, f.dec)}`;
        f.sug.disabled = !fijo; f.caja.classList.toggle('editado', fijo);
      }
      const abono = manual.abono ?? red(r.abono, 2); const exM = manual.excMono ?? red(r.excMono, 3); const exC = manual.excColor ?? red(r.excColor, 3);
      const vM = Number(d.vM) || 0; const vC = Number(d.vC) || 0;
      incluye.textContent = `Incluye ${pag(vM)} páginas mono${r.color ? ` y ${pag(vC)} color` : ''}.`;
      const res = resultadoCon(r, Number(abono), d.equipo);
      const li = (a, b, cls) => h('li', null, h('span', null, a), h('b', { class: cls ?? '' }, b));
      datos.replaceChildren(
        li('Costo por página mono', usdF(r.pagMono, 4)),
        r.color && li('Costo por página color', usdF(r.pagColor, 4)),
        li('Costo mensual', usdF(r.costo)),
        li('Margen', Number.isFinite(res.margen) ? `${fmt(res.margen * 100, 1)}% · ${usdF(res.ganancia)} por mes` : '—', res.ganancia < 0 ? 'neg' : ''),
        li('El equipo se paga en', res.recupero ? `${res.recupero} ${res.recupero === 1 ? 'mes' : 'meses'}` : 'No se paga', res.recupero ? '' : 'neg'),
      );
      texto = [`Abono fijo mensual: ${usdF(Number(abono))}`,
        `Incluye ${pag(vM)} páginas mono${r.color ? ` + ${pag(vC)} páginas color` : ''}`,
        `Excedente: ${usdF(Number(exM), 3)} por página mono, desde la ${pag(vM + 1)}${r.color ? `; ${usdF(Number(exC), 3)} por página color, desde la ${pag(vC + 1)}` : ''}`,
        'Precios en USD, IVA no incluido.'].join('\n');
      copiar.disabled = !r.valido && manual.abono == null;
      equilibrio = res.recupero;
      serie = r.valido || manual.abono != null ? serieRecupero(r, Number(abono), d.equipo, Math.max(Number(d.meses) || 0, equilibrio ? equilibrio + 2 : 0)) : [];
      const fin = serie.at(-1);
      resumen.textContent = !serie.length ? 'Completá los datos para ver la evolución.' : equilibrio
        ? `Recuperás el equipo en el mes ${equilibrio}. Al mes ${serie.length} llevás ${usdF(fin, 0)}.`
        : 'Con este abono el equipo no se recupera.';
      svg.setAttribute('aria-label', resumen.textContent);
      dibujar();
    }

    destino.append(encabezado('Cotizador', 'Cargá los costos y ajustá el precio final.', reiniciar), raiz);
    pintar();
  }

  return { vistaCotizador };
}
