// Equipos y negocio: el costo de cada equipo y la pestaña "Equipos" de la ficha del cliente, con el evolutivo de contadores.
export function crearEquiposNegocio(U) {
  const { h, vaciar, api, fecha, chip, cargando, nombreMes, puede, aviso, navegar, graficos, usd, usd2, kpiTarjeta } = U;
  const num = (n) => (n == null ? '—' : Number(n).toLocaleString('es-AR'));
  const ERR = { equipo_sin_costo: 'Primero cargá el costo del equipo.', sin_cotizacion: 'No hay cotización del dólar cargada para convertir los pesos.', fecha_futura: 'La fecha no puede ser futura.', no_esta_de_baja: 'El precio de venta se carga cuando el equipo está dado de baja.' };
  const COLORES = ['var(--serie-1)', 'var(--serie-3)', 'var(--serie-2)', 'var(--v)', 'var(--a)', 'var(--gris)'];

  /** El costo de un equipo: cuánto se amortizó, quién cargó cada cuota y su costo residual. Solo con permiso de costos. `formularios` abre los cajones de edición. */
  async function tarjetaCosto(equipoId, { formulario, campo, elegir }) {
    if (!puede('costos.ver')) return null;
    const c = await api(`/api/equipos/${equipoId}/costo`).catch(() => null); if (!c) return null;
    const edita = puede('costos.cargar'); const url = `/api/equipos/${equipoId}`; const hay = c.costo_usd > 0; const baja = c.estado === 'baja'; const hoyAR = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
    const plata = (o = {}) => h('input', { type: 'number', min: '0', step: '0.01', inputmode: 'decimal', ...o }); const monedas = (valor = 'USD') => elegir([['USD', 'USD'], ['ARS', 'Pesos']], { valor });
    const guardar = (fn) => async () => { try { return await fn(); } catch (e) { if (ERR[e.datos?.error]) throw Object.assign(new Error(ERR[e.datos.error]), { explicado: true }); throw e; } };

    const editarCosto = () => {
      const importe = plata({ value: c.costo_adquisicion ?? '' }); const accesorios = plata({ value: c.costo_accesorios ?? '' }); const moneda = monedas(c.moneda); const compra = h('input', { type: 'date', value: c.fecha_adquisicion ?? '' }); const vida = h('input', { type: 'number', min: 1, max: 120, step: 1, inputmode: 'numeric', required: true, value: c.vida_util_meses });
      formulario('Costo del equipo', { campos: [h('div', { class: 'dos-col' }, campo('Costo', importe), campo('Moneda', moneda)), campo('Accesorios que vinieron con la compra', accesorios), campo('Fecha de compra', compra, 'Si no la cargás, cuenta desde la primera instalación.'),
        campo('Vida útil, en meses', vida, 'El costo se reparte en partes iguales en estos meses.'), hay && h('p', { class: 'apoyo' }, 'Cambiar el costo, la fecha o la vida útil recalcula también las cuotas de los meses anteriores.')], boton: 'Guardar costo', listo: 'Costo guardado',
      enviar: guardar(() => api(`${url}/costo`, { metodo: 'PATCH', cuerpo: { costo_adquisicion: importe.value === '' ? null : Number(importe.value), costo_accesorios: accesorios.value === '' ? null : Number(accesorios.value), moneda: moneda.value, fecha_adquisicion: compra.value || null, vida_util_meses: Number(vida.value) } })) });
    };
    const agregarAccesorio = () => {
      const concepto = h('input', { type: 'text', required: true, minlength: 2, maxlength: 200, placeholder: 'Por ejemplo: bandeja' }); const importe = plata({ required: true, min: '0.01' }); const moneda = monedas(); const dia = h('input', { type: 'date', required: true, max: hoyAR, value: hoyAR });
      formulario('Agregar accesorio', { campos: [campo('Qué es', concepto), h('div', { class: 'dos-col' }, campo('Costo', importe), campo('Moneda', moneda)), campo('Fecha', dia, 'Se reparte desde ese mes, sin cambiar los anteriores.')], boton: 'Agregar accesorio', listo: 'Accesorio agregado',
        enviar: guardar(() => api(`${url}/accesorios`, { metodo: 'POST', cuerpo: { concepto: concepto.value.trim(), importe: Number(importe.value), moneda: moneda.value, fecha: dia.value } })) });
    };
    const quitarAccesorio = async (a) => {
      if (!window.confirm(`¿Quitar este accesorio?\n\n${a.concepto} · ${usd2(a.importe_usd)}\n\n${a.de_costos ? 'Vuelve a la lista de costos, como estaba antes.' : 'Deja de sumar al costo del equipo.'}`)) return;
      try { await api(`${url}/accesorios/${a.id}`, { metodo: 'DELETE' }); aviso('Accesorio quitado'); navegar(); } catch (e) { if (e.message !== 'sesion') aviso('No se pudo quitar. Probá de nuevo.'); }
    };
    const editarVenta = () => {
      const precio = plata({ value: c.venta?.importe ?? '' }); const moneda = monedas(c.venta?.moneda);
      formulario('Precio de venta', { campos: [h('div', { class: 'dos-col' }, campo('Precio', precio), campo('Moneda', moneda)), h('p', { class: 'apoyo' }, 'Vacío, el equipo queda como baja sin venta.')], boton: 'Guardar precio', listo: 'Precio guardado',
        enviar: guardar(() => api(`${url}/venta`, { metodo: 'PATCH', cuerpo: { importe: precio.value === '' ? null : Number(precio.value), moneda: moneda.value } })) });
    };

    if (!hay) return h('div', { class: 'tarjeta', style: 'margin-bottom:16px' }, h('div', { class: 'cab-grafico' }, h('h2', null, 'Costo del equipo'), edita && h('button', { class: 'btn', type: 'button', onclick: editarCosto }, 'Cargar costo')), h('p', { class: 'apoyo' }, 'Sin costo cargado, el equipo no suma costo a ningún cliente.'));

    const falta = c.valor_en_libros; const perdio = c.perdida_baja; const mesesFalta = Math.max(0, c.vida_util_meses - c.meses_amortizados); const partes = c.reparto.map((r, i) => ({ nombre: r.cliente, href: r.cliente_id && `#/clientes/${r.cliente_id}/negocio`, meses: r.meses, usd: r.usd, color: COLORES[i % COLORES.length] }));
    if (falta > 0) partes.push({ nombre: 'Falta amortizar (costo residual)', meses: mesesFalta, usd: falta, color: 'var(--serie-n)' });
    if (c.venta) partes.push({ nombre: `Venta${c.venta.resultado < 0 ? ', con pérdida' : ', con ganancia'} de ${usd(Math.abs(c.venta.resultado))}`, meses: '—', usd: c.costo_usd - c.amortizado, color: 'var(--serie-n)' }); else if (perdio) partes.push({ nombre: 'Baja sin venta (pérdida de la flota)', meses: '—', usd: perdio, color: 'var(--r)' });
    const reparto = h('div', { class: 'tarjeta' }, h('h2', null, 'Quién cargó cada cuota'), h('div', { class: 'repartido', role: 'img', 'aria-label': 'Reparto del costo del equipo' }, partes.filter((p) => p.usd > 0).map((p) => h('i', { style: `flex:${p.usd};background:${p.color}`, title: `${p.nombre}: ${usd(p.usd)}` }))),
      h('table', { class: 'foto' }, h('thead', null, h('tr', null, h('th', null, 'Dónde estuvo'), h('th', { class: 'num' }, 'Meses'), h('th', { class: 'num' }, 'USD'))), h('tbody', null, partes.map((p) => h('tr', null, h('td', null, h('i', { class: 'muestra-color', style: `background:${p.color}` }), p.href ? h('a', { href: p.href }, p.nombre) : p.nombre), h('td', { class: 'num' }, String(p.meses)), h('td', { class: 'num' }, usd2(p.usd)))),
        h('tr', { class: 'total' }, h('td', null, 'Costo del equipo'), h('td', { class: 'num' }, String(c.vida_util_meses)), h('td', { class: 'num' }, usd2(c.costo_usd))))),
      c.retiros.length > 0 && h('details', { class: 'plegable' }, h('summary', null, 'Costo residual al salir de cada cliente'), h('ul', { class: 'lista' }, c.retiros.map((r) => h('li', null, h('span', null, r.cliente, h('div', { class: 'apoyo' }, fecha(r.fecha))), h('b', null, usd2(r.valor_en_libros)))))));
    const dato = (t, nota, valor) => h('li', null, h('span', null, t, nota && h('div', { class: 'apoyo' }, nota)), h('b', null, valor));
    const datos = h('div', { class: 'tarjeta' }, h('div', { class: 'cab-grafico' }, h('h2', null, 'Datos del costo'), edita && h('button', { class: 'btn', type: 'button', onclick: editarCosto }, 'Editar')),
      h('ul', { class: 'lista' }, dato('Compra', c.fecha_adquisicion ? fecha(c.fecha_adquisicion) : 'Cuenta desde la primera instalación', c.moneda === 'ARS' ? `$ ${num(c.costo_adquisicion)}` : usd2(c.costo_adquisicion)), c.costo_accesorios > 0 && dato('Accesorios de la compra', null, c.moneda === 'ARS' ? `$ ${num(c.costo_accesorios)}` : usd2(c.costo_accesorios)), dato('Vida útil', null, `${c.vida_util_meses} meses`),
        c.accesorios.map((a) => h('li', null, h('span', null, a.concepto, h('div', { class: 'apoyo' }, `Accesorio desde el ${fecha(a.fecha)}`)), h('span', { style: 'text-align:right' }, h('b', null, usd2(a.importe_usd)), edita && h('div', null, h('button', { class: 'btn-texto', type: 'button', 'aria-label': `Quitar ${a.concepto}`, onclick: () => quitarAccesorio(a) }, 'Quitar')))))),
      edita && !baja && h('button', { class: 'btn', type: 'button', style: 'margin-top:12px', onclick: agregarAccesorio }, 'Agregar accesorio'));
    const venta = () => {
      if (baja) return h('div', { class: 'tarjeta' }, h('div', { class: 'cab-grafico' }, h('h2', null, c.venta ? 'Venta' : 'Baja'), edita && h('button', { class: 'btn', type: 'button', onclick: editarVenta }, c.venta ? 'Corregir precio' : 'Cargar precio de venta')),
        h('ul', { class: 'lista' }, dato('Fecha', null, fecha(c.fecha_baja)), c.venta && dato('Precio de venta', null, c.venta.moneda === 'ARS' ? `$ ${num(c.venta.importe)}` : usd2(c.venta.importe)), dato(c.venta ? (c.venta.resultado < 0 ? 'Pérdida' : 'Ganancia') : 'Pérdida', 'Contra el costo residual de ese día', usd2(c.venta ? Math.abs(c.venta.resultado) : perdio ?? 0))));
      const precio = plata({ placeholder: 'Precio en USD' }); const rotulo = h('div', { class: 'rotulo' }); const valor = h('div', { class: 'valor' });
      const pintar = () => { const d = Number(precio.value) - falta; const vacio = precio.value === ''; rotulo.textContent = vacio ? 'Resultado de la venta' : d < 0 ? 'Pérdida' : 'Ganancia'; valor.textContent = vacio ? '—' : usd(Math.abs(d)); valor.className = `valor ${vacio ? '' : d < 0 ? 'neg' : 'pos'}`; };
      precio.addEventListener('input', pintar); pintar();
      return h('div', { class: 'tarjeta' }, h('h2', null, 'Si lo vendés'), h('div', { class: 'simulador' }, campo('Precio de venta (USD)', precio), h('div', null, rotulo, valor)), h('p', { class: 'apoyo', style: 'margin:12px 0 0' }, `Precio menos el costo residual de ${usd2(falta)}. Es una cuenta de prueba: el precio real se carga al darlo de baja.`));
    };
    return h('div', { class: 'pila-costos', style: 'margin-bottom:16px' }, h('div', { class: 'rejilla kpis', style: 'margin-bottom:0' }, kpiTarjeta('Costo', usd(c.costo_usd), `desde ${nombreMes(c.inicio.slice(0, 7))}`), kpiTarjeta('Cuota de este mes', c.cuota ? usd2(c.cuota) : '—', c.cuota ? `en ${c.vida_util_meses} meses de vida útil` : baja ? 'dado de baja' : 'ya está amortizado'),
      kpiTarjeta('Amortizado', usd(c.amortizado), `${c.meses_amortizados} de ${c.vida_util_meses} meses`), kpiTarjeta('Costo residual hoy', usd(falta), baja ? 'dado de baja' : 'con esto entraría a otro cliente')), reparto, h('div', { class: 'rejilla dos-iguales' }, datos, venta()));
  }

  /* ---------- flota ---------- */
  async function vistaFlota(destino) {
    const cuerpo = h('div'); let mes = null;
    const sel = h('input', { type: 'month', 'aria-label': 'Mes' });
    const cargar = async () => {
      vaciar(cuerpo).append(cargando());
      const [d, rev] = await Promise.all([api(`/api/flota${mes ? `?mes=${mes}` : ''}`), api('/api/flota/revision').catch(() => null)]);
      mes = d.mes; sel.value = d.mes;
      const kpi = (r, v, nota) => h('div', { class: 'tarjeta kpi' }, h('div', { class: 'rotulo' }, r), h('div', { class: 'valor' }, v), nota && h('div', { class: 'nota' }, nota));
      const grupos = (rev ? [['sin_costo', 'Equipos sin costo cargado', 'No suman costo a ningún negocio hasta que les cargues el valor.', (x) => h('span', null, x.equipo, h('div', { class: 'apoyo' }, x.cliente ? `En ${x.cliente}` : x.estado))],
        ['fechas', 'Fechas que no cierran', 'La amortización arranca en la fecha de instalación o de compra: conviene que sean las reales.', (x) => h('span', null, x.equipo, h('div', { class: 'apoyo' }, `${x.cliente ? `${x.cliente} · ` : ''}${x.problema}`))],
        ['duplicados', 'Costo del equipo contado dos veces', 'El costo del equipo ya se reparte mes a mes; un costo suelto del mismo equipo lo suma otra vez.', (x) => h('span', null, x.equipo, h('div', { class: 'apoyo' }, `${x.cliente ? `${x.cliente} · ` : ''}${x.problema}`))],
        ['estados', 'Estados que no coinciden', 'El estado del equipo y su asignación tienen que decir lo mismo.', (x) => h('span', null, x.equipo, h('div', { class: 'apoyo' }, x.problema))]] : []);
      vaciar(cuerpo).append(
        h('div', { class: 'rejilla negocio-kpis' }, kpi('Costo de flota del mes', usd2(d.total), 'Vista Contable, aparte de lo que se carga a cada cliente'), kpi('Equipos sin cliente', `${d.equipos_deposito} + ${d.equipos_taller}`, 'En depósito y en taller'), kpi(d.perdidas < 0 ? 'Ganancia por ventas' : 'Pérdidas del mes', usd2(Math.abs(d.perdidas)), 'Bajas y ventas contra su costo residual')),
        h('div', { class: 'rejilla dos-iguales sueltas', style: 'margin-top:16px' }, h('div', { class: 'tarjeta grafico' }, h('h2', null, 'Últimos 12 meses, en USD'), d.serie.some((x) => x.usd !== 0) ? graficos.barras(d.serie.map((x) => ({ periodo: x.mes, usd: x.usd })), [{ clave: 'usd', nombre: 'Flota (USD)', color: 'var(--serie-3)', negativo: 'var(--v)' }], { etiqueta: 'Costo de flota por mes' }) : h('p', { class: 'apoyo' }, 'Sin costos de flota en este período.')),
          h('div', { class: 'tarjeta' }, h('h2', null, `Detalle de ${nombreMes(d.mes)}`),
            d.detalle.length ? h('ul', { class: 'lista' }, d.detalle.map((x) => h('li', null, h('span', null, x.concepto, h('div', { class: 'apoyo' }, x.tipo !== 'amortizacion' ? `${x.tipo === 'venta' ? (x.usd < 0 ? 'Ganancia por la venta' : 'Pérdida por la venta') : 'Baja'} del ${fecha(x.fecha)}` : (x.estado === 'reparacion' ? 'En taller' : x.estado === 'deposito' ? 'En depósito' : 'Mes sin cliente'))), h('b', null, usd2(x.usd)))))
              : h('p', { class: 'apoyo' }, 'Este mes la flota no cargó costos.'))),
        ...(rev ? [h('div', { class: 'tarjeta' }, h('h2', null, 'Control de datos'), h('p', { class: 'apoyo' }, rev.total ? `${rev.total} datos para revisar. Hasta corregirlos, la amortización puede no ser real.` : 'Todo en orden: costos, fechas y estados cierran.'),
          grupos.filter(([k]) => rev[k].length).map(([k, t, ayuda, fila]) => h('details', { class: 'plegable renglon' }, h('summary', null, t, ' ', chip(String(rev[k].length), 'aviso')), h('p', { class: 'apoyo' }, ayuda),
            h('ul', { class: 'lista' }, rev[k].map((x) => h('li', null, fila(x), h('a', { href: `#/equipos/${x.equipo_id}` }, 'Abrir')))))))] : [])
      );
    };
    sel.addEventListener('change', () => { if (sel.value) { mes = sel.value; cargar().catch(() => vaciar(cuerpo).append(h('div', { class: 'error' }, 'No se pudo cargar la flota.'))); } });
    vaciar(destino).append(h('div', { class: 'encabezado' }, h('div', null, h('h1', null, 'Flota'), h('p', null, 'Lo que cuestan los equipos que no están en ningún cliente.')), sel), cuerpo);
    await cargar().catch(() => vaciar(cuerpo).append(h('div', { class: 'error' }, 'No se pudo cargar la flota.')));
  }

  /* ---------- evolutivo ---------- */
  const COL_NEGRO = 'var(--serie-1)'; const COL_COLOR = 'var(--serie-3)';
  const sumar = (equipos, periodo) => { let n = null; let c = null; for (const e of equipos) { const s = e.serie.find((x) => x.periodo === periodo); if (s && s.negro != null) { n = (n ?? 0) + s.negro; c = (c ?? 0) + (s.color ?? 0); } } return n == null ? null : { negro: n, color: c }; };

  function grafico(equipos, periodos) {
    const movil = window.innerWidth < 600; const W = movil ? 360 : 720; const H = 200; const m = { i: 44, d: 8, s: 14, b: 26 };
    const datos = periodos.map((p) => ({ p, v: sumar(equipos, p) }));
    if (!datos.some((d) => d.v)) return h('div', { class: 'apoyo' }, 'Todavía no hay lecturas para armar el gráfico.');
    const max = Math.max(1, ...datos.map((d) => (d.v ? d.v.negro + d.v.color : 0)));
    const paso = (() => { const c = max / 4; const p = 10 ** Math.floor(Math.log10(c)); return [1, 2, 2.5, 5, 10].map((f) => f * p).find((v) => v >= c); })(); const tope = paso * 4;
    const pw = W - m.i - m.d; const ph = H - m.s - m.b; const y = (v) => m.s + ph * (1 - v / tope); const ancho = pw / datos.length; const bw = Math.min(26, ancho * 0.6);
    const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Páginas impresas por mes, negro y color', style: 'width:100%;height:auto;max-width:760px' });
    for (let k = 0; k <= 4; k += 1) { const v = paso * k; svg.append(h('line', { x1: m.i, x2: W - m.d, y1: y(v), y2: y(v), stroke: 'var(--linea)' }), h('text', { x: m.i - 6, y: y(v) + 4, 'text-anchor': 'end', 'font-size': '10', fill: 'var(--gris)' }, v >= 1000 ? `${(v / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1 })}k` : String(Math.round(v)))); }
    const cada = Math.max(1, Math.ceil(datos.length / (movil ? 6 : 12)));
    datos.forEach((d, k) => {
      const cx = m.i + k * ancho + ancho / 2;
      if (k % cada === 0) svg.append(h('text', { x: cx, y: H - 8, 'text-anchor': 'middle', 'font-size': '10', fill: 'var(--gris)' }, nombreMes(d.p).slice(0, 3)));
      if (!d.v) return;
      const hn = ph * (d.v.negro / tope); const hc = ph * (d.v.color / tope);
      svg.append(h('rect', { x: cx - bw / 2, y: y(d.v.negro), width: bw, height: hn, fill: COL_NEGRO, rx: 2 }, h('title', null, `${nombreMes(d.p)} · negro: ${num(d.v.negro)} páginas`)));
      if (d.v.color > 0) svg.append(h('rect', { x: cx - bw / 2, y: y(d.v.negro) - hc, width: bw, height: hc, fill: COL_COLOR, rx: 2 }, h('title', null, `${nombreMes(d.p)} · color: ${num(d.v.color)} páginas`)));
    });
    return svg;
  }

  const leyenda = () => h('div', { class: 'apoyo', style: 'display:flex;gap:14px;margin:4px 0 8px' }, h('span', null, h('span', { style: `display:inline-block;width:10px;height:10px;border-radius:2px;background:${COL_NEGRO};margin-right:6px` }), 'Negro'), h('span', null, h('span', { style: `display:inline-block;width:10px;height:10px;border-radius:2px;background:${COL_COLOR};margin-right:6px` }), 'Color'));

  /** Tabla mes a mes de un conjunto de equipos (último mes primero). */
  function tablaMeses(equipos, periodos) {
    const filas = [...periodos].reverse().map((p) => ({ p, v: sumar(equipos, p) })).filter((x) => x.v);
    if (!filas.length) return null;
    return h('table', null, h('thead', null, h('tr', null, h('th', null, 'Mes'), h('th', { class: 'num' }, 'Negro'), h('th', { class: 'num' }, 'Color'), h('th', { class: 'num' }, 'Total'))),
      h('tbody', null, filas.map(({ p, v }) => h('tr', null, h('td', null, nombreMes(p)), h('td', { class: 'num' }, num(v.negro)), h('td', { class: 'num' }, num(v.color)), h('td', { class: 'num' }, h('b', null, num(v.negro + v.color)))))));
  }

  function filaEquipo(e, periodos) {
    const u = e.ultima_lectura; const ultimoMes = [...periodos].reverse().map((p) => sumar([e], p)).find(Boolean);
    const det = h('details', null, h('summary', null, h('a', { href: `#/equipos/${e.equipo_id}` }, h('b', null, `${e.marca} ${e.modelo}`)), ' ', h('span', { class: 'apoyo' }, `${e.numero_serie} · ${e.contrato}`), ' ',
      e.vigente ? null : chip(`Retirado ${fecha(e.hasta)}`, 'mudo'), ' ', h('span', { class: 'apoyo' }, u ? `Contador ${num(u.negro)}${e.tipo === 'color' ? ` / ${num(u.color)}` : ''}` : 'Sin lecturas'), ultimoMes ? h('span', { class: 'apoyo' }, ` · último mes ${num(ultimoMes.negro + ultimoMes.color)} págs.`) : null));
    det.addEventListener('toggle', () => { if (det.open && det.children.length === 1) { det.append(h('div', { style: 'margin:8px 0 12px' }, leyenda(), grafico([e], periodos), tablaMeses([e], periodos) ?? h('div', { class: 'apoyo' }, 'Sin lecturas todavía.'))); } });
    return h('div', { style: 'padding:6px 0;border-top:1px solid var(--linea)' }, det);
  }

  /** Pestaña Equipos del cliente: agrupa por local o por contrato, siempre con el total del cliente arriba. */
  async function pestanaEquipos(clienteId) {
    const caja = h('div', null, cargando());
    const r = await api(`/api/clientes/${clienteId}/equipos`).catch(() => null);
    if (!r) return h('div', { class: 'tarjeta vacio' }, 'No se pudieron cargar los equipos.');
    if (!r.equipos.length) return h('div', { class: 'tarjeta vacio' }, h('b', null, 'Todavía no tiene equipos'), 'Se ven acá cuando instalás un equipo en uno de sus contratos.');
    const f = { vista: 'local', meses: 12, retirados: false };
    const cuerpo = h('div'); const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Agrupar por', style: 'margin:0' });
    const mesSel = h('select', { 'aria-label': 'Período' }, [[6, 'Últimos 6 meses'], [12, 'Últimos 12 meses'], [24, 'Últimos 24 meses']].map(([v, t]) => h('option', { value: v, selected: v === f.meses }, t)));
    const chkRet = h('input', { type: 'checkbox', id: 'eq-ret' });
    const hayRetirados = r.equipos.some((e) => !e.vigente);
    const pintar = () => {
      vaciar(seg).append(...[['local', 'Por local'], ['contrato', 'Por contrato'], ['lista', 'Lista']].map(([k, t]) => h('button', { type: 'button', class: 'pill', 'aria-pressed': String(f.vista === k), onclick: () => { f.vista = k; pintar(); } }, t)));
      const equipos = r.equipos.filter((e) => f.retirados || e.vigente);
      const todos = r.equipos.filter((e) => f.retirados || e.vigente);
      const mesesSet = new Set(todos.flatMap((e) => e.serie.map((s) => s.periodo))); const periodos = [...mesesSet].sort().slice(-f.meses);
      const grupos = new Map();
      const clave = (e) => (f.vista === 'local' ? [`s${e.sede_id ?? 0}`, e.sede, e.localidad] : [`c${e.contrato_id}`, e.contrato, null]);
      if (f.vista !== 'lista') for (const e of equipos) { const [k, t, sub] = clave(e); if (!grupos.has(k)) grupos.set(k, { titulo: t, sub, equipos: [] }); grupos.get(k).equipos.push(e); }
      const nContratos = new Set(equipos.map((e) => e.contrato_id)).size;
      vaciar(cuerpo).append(
        h('div', { class: 'tarjeta' }, h('h2', null, nContratos > 1 ? 'Total del cliente (todos los contratos)' : 'Total del cliente'), h('div', { class: 'apoyo' }, `${equipos.filter((e) => e.vigente).length} equipo${equipos.filter((e) => e.vigente).length === 1 ? '' : 's'} instalado${equipos.filter((e) => e.vigente).length === 1 ? '' : 's'}. Páginas impresas por mes.`), leyenda(), grafico(equipos, periodos),
          h('details', null, h('summary', null, 'Ver tabla mes a mes'), tablaMeses(equipos, periodos) ?? h('div', { class: 'apoyo' }, 'Sin lecturas todavía.'))),
        ...(f.vista === 'lista' ? [h('div', { class: 'tarjeta' }, equipos.map((e) => filaEquipo(e, periodos)))]
          : [...grupos.values()].map((g) => h('div', { class: 'tarjeta' }, h('h2', null, g.titulo), g.sub && h('div', { class: 'apoyo' }, g.sub), h('div', { class: 'apoyo' }, `${g.equipos.filter((e) => e.vigente).length} instalado${g.equipos.filter((e) => e.vigente).length === 1 ? '' : 's'}`),
            leyenda(), grafico(g.equipos, periodos), h('details', null, h('summary', null, 'Ver tabla mes a mes'), tablaMeses(g.equipos, periodos) ?? h('div', { class: 'apoyo' }, 'Sin lecturas todavía.')),
            h('div', { style: 'margin-top:10px' }, g.equipos.map((e) => filaEquipo(e, periodos)))))));
    };
    mesSel.addEventListener('change', () => { f.meses = Number(mesSel.value); pintar(); });
    chkRet.addEventListener('change', () => { f.retirados = chkRet.checked; pintar(); });
    pintar();
    vaciar(caja).append(h('div', { class: 'herramientas', style: 'display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:12px' }, seg, mesSel, hayRetirados && h('label', { class: 'interruptor', for: 'eq-ret' }, chkRet, h('span', null, 'Incluir equipos retirados'))), cuerpo);
    return caja;
  }

  return { tarjetaCosto, pestanaEquipos, vistaFlota };
}
