// Cierre de mes: los seis pasos, de los contadores a la cobranza. Cada uno muestra lo que falta y deja resolverlo ahí mismo.
export const PASOS = [
  ['contadores', 'Contadores', 'Las lecturas que faltan para poder calcular el consumo.'],
  ['ajustes', 'Ajustes por IPC', 'Aplicalos antes de facturar: una vez facturado el mes, ya no se puede.'],
  ['borradores', 'Generar', 'Elegí los contratos y creá sus borradores. Todavía no se emite nada.'],
  ['emitir', 'Emitir', 'Revisá cada borrador y poné el número de comprobante.'],
  ['enviar', 'Enviar', 'Subí el PDF y mandáselo al cliente.'],
  ['cobrar', 'Cobrar', 'Registrá los cobros. Las más atrasadas van primero.'],
];
const CUENTA = { contadores: 'equipos', ajustes: 'contratos', borradores: 'contratos', emitir: 'facturas', enviar: 'facturas', cobrar: 'facturas' };
const FALTA = { borradores: ['contrato por facturar', 'contratos por facturar'], emitir: ['borrador por emitir', 'borradores por emitir'], enviar: ['factura por enviar', 'facturas por enviar'] };

/** Los contratos que vienen marcados: completos y sin un ajuste de precio pendiente. */
export const marcados = (items) => items.filter((f) => f.estado === 'completo' && !f.ajuste_pendiente).map((f) => f.contrato_id);
export const mesVecino = (p, n) => { const [a, m] = p.split('-').map(Number); return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7); };

export function crearCierre(U) {
  const { h, vaciar, api, chip, puede, encabezado, fecha, monto, usd, nombreMes, mesActual, mesAnterior, msgError, kpiTarjeta, recordar, transicion, aviso, navegar, factura } = U;
  const nombre = (k) => PASOS.find((p) => p[0] === k)[1];
  const plural = (n, [uno, varios]) => `${n} ${n === 1 ? uno : varios}`;

  function anillo(p, i) {
    const parte = p.total ? p.hechos / p.total : 0; const vuelta = 2 * Math.PI * 17;
    return h('svg', { class: 'anillo', viewBox: '0 0 40 40', 'aria-hidden': 'true' }, h('circle', { cx: 20, cy: 20, r: 17, class: 'anillo-pista' }), parte > 0 && h('circle', { cx: 20, cy: 20, r: 17, class: 'anillo-avance', 'stroke-dasharray': `${vuelta * parte} ${vuelta}`, style: `--vuelta:${vuelta}`, transform: 'rotate(-90 20 20)' }),
      p.estado === 'listo' ? h('path', { d: 'M13.5 20.5l4.5 4.5 8.5-9.5', class: 'anillo-ok' }) : h('text', { x: 20, y: 25, 'text-anchor': 'middle' }, String(i + 1)));
  }

  /** Botón que se bloquea mientras trabaja y explica si algo sale mal. */
  const boton = (texto, fn, clase = '') => h('button', { type: 'button', class: `btn ${clase}`, onclick: async (ev) => {
    const b = ev.currentTarget; b.disabled = true;
    try { await fn(); } catch (e) { if (e.message !== 'sesion') aviso(msgError(e), 5000); }
    b.disabled = false;
  } }, texto);
  const tabla = (columnas, filas) => h('table', { class: 'tarjetas cierre-tabla' }, h('thead', null, h('tr', null, columnas.map(([t, num]) => h('th', { class: num ? 'num' : '' }, t)))), h('tbody', null, filas.map((celdas) => h('tr', null, celdas.map((c, i) => h('td', { class: columnas[i][1] ? 'num' : '', 'data-rotulo': columnas[i][0] || null }, c))))));
  const quien = (f, enlace) => h('div', null, h('div', { class: 'nombre-cliente' }, enlace ? h('a', { href: enlace }, f.cliente) : f.cliente), h('div', { class: 'apoyo' }, [f.contrato ?? (f.id ? 'Venta directa' : null), f.numero, f.interno && 'sin comprobante'].filter(Boolean).join(' · ')));
  const verFactura = (f) => `#/facturacion/factura/${f.id}`; const comoFactura = (f) => ({ ...f, nombre: f.cliente });

  const PANEL = {
    contadores: ({ items }, r) => ({ cuerpo: tabla([['Cliente'], ['Equipos sin lectura'], ['']], items.map((f) => [quien(f), h('div', null, h('b', null, `${f.faltan.length} de ${f.equipos}`), h('div', { class: 'apoyo' }, f.faltan.slice(0, 4).join(', '), f.faltan.length > 4 && ` y ${f.faltan.length - 4} más`)),
      puede('contadores.ver') && h('a', { class: 'btn', href: `#/contadores/${r.periodo}/${f.cliente_id}` }, puede('contadores.cargar') ? 'Cargar' : 'Ver')])),
    pie: 'Si una lectura no va a llegar, en Generar podés facturar solo el abono: ese consumo se suma al mes siguiente.' }),

    ajustes: ({ items }) => ({ cuerpo: tabla([['Cliente'], ['Rige desde'], ['Ajuste', 1], ['Abono', 1], ['']], items.map((a) => [quien(a), nombreMes(a.desde), a.pct == null ? '—' : `${a.pct.toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`,
      a.nuevo == null ? monto(a.actual, 'ARS') : h('span', null, h('span', { class: 'apoyo' }, `${monto(a.actual, 'ARS')} → `), h('b', null, monto(a.nuevo, 'ARS'))), a.estado === 'faltan_ipc' ? chip(`Falta el IPC de ${a.faltan.map(nombreMes).join(', ')}`, 'aviso') : a.estado === 'revisar' ? chip('Revisar índices', 'info') : chip('Listo para aplicar', 'ok')])),
    accion: h('a', { class: 'btn btn-principal', href: '#/ajustes-ipc' }, 'Ir a aplicarlos') }),

    borradores: ({ items }, r) => {
      const sel = new Set(marcados(items)); const elegibles = items.filter((f) => f.estado !== 'sin_condiciones'); const nota = h('span', { class: 'apoyo', role: 'status' });
      const generar = boton('', async () => {
        const solo = items.some((f) => sel.has(f.contrato_id) && f.estado === 'incompleto'); const conAjuste = items.filter((f) => sel.has(f.contrato_id) && f.ajuste_pendiente);
        if (conAjuste.length && !window.confirm(`${conAjuste.map((f) => f.cliente).join(', ')}: ${conAjuste.length === 1 ? 'tiene' : 'tienen'} un ajuste por IPC sin aplicar y después de facturar ya no se va a poder. ¿Facturar igual?`)) return;
        const g = await api('/api/facturacion/generar', { metodo: 'POST', cuerpo: { periodo: r.periodo, contrato_ids: [...sel], sin_contadores: solo } });
        recordar('cierre', {}).paso = g.creadas.length ? 'emitir' : 'borradores'; aviso(`${g.creadas.length === 1 ? 'Se creó 1 borrador' : `Se crearon ${g.creadas.length} borradores`}${g.saltadas.length ? ` · ${g.saltadas.length} quedaron afuera` : ''}`, 4000); navegar();
      }, 'btn-principal');
      const rotulo = () => {
        generar.textContent = sel.size === 1 ? 'Generar 1 borrador' : `Generar ${sel.size} borradores`; generar.disabled = !sel.size;
        const n = items.filter((f) => sel.has(f.contrato_id) && f.estado === 'incompleto').length; nota.textContent = n ? `${n === 1 ? '1 va' : `${n} van`} solo con el abono` : '';
      };
      const marca = (f) => h('input', { type: 'checkbox', checked: sel.has(f.contrato_id), disabled: f.estado === 'sin_condiciones', 'aria-label': `Incluir ${f.cliente}`, onchange: (ev) => { if (ev.target.checked) sel.add(f.contrato_id); else sel.delete(f.contrato_id); rotulo(); } });
      const situacion = (f) => h('span', { class: 'chips' }, f.estado === 'sin_condiciones' ? h('a', { href: `#/contratos/${f.contrato_id}` }, chip('Contrato sin precios', 'malo')) : f.estado === 'incompleto' ? chip('Faltan lecturas: solo abono', 'aviso') : !f.ajuste_pendiente && chip('Listo', 'ok'), f.ajuste_pendiente && chip('Ajuste por IPC sin aplicar', 'aviso'));
      rotulo();
      return { cuerpo: tabla([[''], ['Cliente'], ['Abono', 1], ['Excedente', 1], ['Neto', 1], ['Situación']], items.map((f) => [marca(f), quien(f), f.abono == null ? '—' : monto(f.abono, f.moneda), f.excedente ? monto(f.excedente, f.moneda) : '—', f.neto == null ? '—' : h('b', null, monto(f.neto, f.moneda)), situacion(f)])),
        accion: elegibles.length > 0 && [nota, generar], pie: h('span', null, 'El detalle del consumo está en ', h('a', { href: '#/facturacion/liquidacion' }, 'Liquidación del mes'), '.') };
    },

    emitir: ({ items }) => {
      const internas = items.filter((f) => f.interno);
      const todas = internas.length > 1 && boton(`Confirmar las ${internas.length} sin comprobante`, async () => {
        if (!window.confirm(`¿Confirmar ${internas.length} cuentas sin comprobante con fecha de hoy?`)) return;
        let n = 0; try { for (const f of internas) { await api(`/api/facturas/${f.id}/emitir`, { metodo: 'POST', cuerpo: {} }); n += 1; } } finally { if (n) navegar(); }
        aviso(`Se confirmaron ${n} cuentas`);
      });
      return { accion: todas, cuerpo: tabla([['Cliente'], ['Total', 1], ['']], items.map((f) => [quien(f, verFactura(f)), h('b', null, monto(f.total, f.moneda)), h('span', { class: 'acciones' }, h('a', { class: 'btn', href: verFactura(f) }, 'Revisar'), boton(f.interno ? 'Confirmar' : 'Emitir', () => factura.emitir(comoFactura(f))))])) };
    },

    enviar: ({ items }) => ({ cuerpo: tabla([['Cliente'], ['Total', 1], ['PDF'], ['']], items.map((f) => [quien(f, verFactura(f)), monto(f.total, f.moneda), f.tiene_pdf ? chip('Subido', 'ok') : chip('Falta', 'aviso'),
      h('span', { class: 'acciones' }, f.tiene_pdf ? boton('Enviar por mail', () => factura.mail(f)) : boton('Subir PDF', async () => factura.subirPdf(await api(`/api/facturas/${f.id}`))), boton('Ya se la envié', () => factura.envioManual(f)))])) }),

    cobrar: ({ items }) => ({ cuerpo: tabla([['Cliente'], ['Vence'], ['Saldo', 1], ['']], items.map((f) => [quien(f, verFactura(f)), h('div', null, fecha(f.vence), h('div', null, f.dias_vencida > 0 ? chip(f.dias_vencida === 1 ? 'Venció ayer' : `Vencida hace ${f.dias_vencida} días`, f.color === 'rojo' ? 'malo' : 'aviso') : chip('En plazo', 'ok'))),
      h('div', null, h('b', null, monto(f.saldo, f.moneda)), f.saldo < f.total && h('div', { class: 'apoyo' }, `de ${monto(f.total, f.moneda)}`)), puede('cobros.registrar') && boton('Registrar cobro', () => factura.cobrar(comoFactura(f)))])),
    pie: puede('cobranzas.gestionar') && h('span', null, 'Los reclamos se siguen en ', h('a', { href: '#/cobranzas' }, 'Cobranzas'), '.') }),
  };

  function panel(r, paso, irA) {
    const p = r.pasos[paso]; const [, titulo, ayuda] = PASOS.find((x) => x[0] === paso); const orden = PASOS.map((x) => x[0]);
    const sigue = orden.slice(orden.indexOf(paso) + 1).find((k) => r.pasos[k].estado === 'pendiente') ?? r.siguiente; const ir = (k, texto) => h('button', { type: 'button', class: 'btn btn-principal', onclick: () => irA(k) }, texto);
    if (p.estado !== 'pendiente') {
      const traba = p.estado === 'espera' && ['borradores', 'emitir', 'enviar'].find((k) => r.pasos[k].items.length);
      const [t, d] = p.estado === 'listo' ? ['Paso terminado', `${p.hechos} de ${p.total} ${CUENTA[paso]}.`] : traba ? ['Todavía no hay nada para hacer acá', `Antes hay ${plural(r.pasos[traba].items.length, FALTA[traba])}.`] : ['Este mes no tiene nada en este paso', null];
      const destino = traba || sigue;
      return h('div', { class: 'tarjeta cierre-vacio' }, p.estado === 'listo' && h('svg', { viewBox: '0 0 40 40', class: 'cierre-tilde', 'aria-hidden': 'true' }, h('circle', { cx: 20, cy: 20, r: 20 }), h('path', { d: 'M12 20.5l5.5 5.5 10.5-12' })), h('h2', null, `${titulo}: ${t.toLowerCase()}`), d && h('p', { class: 'apoyo' }, d), destino && destino !== paso ? ir(destino, `Ir a ${nombre(destino)}`) : !r.siguiente && p.total > 0 && h('p', null, h('b', null, `${nombreMes(r.periodo)} está cerrado.`)));
    }
    const { cuerpo, accion, pie } = PANEL[paso](p, r);
    return h('div', { class: 'tarjeta' }, h('div', { class: 'cierre-cab' }, h('div', null, h('h2', null, titulo), h('p', { class: 'apoyo' }, ayuda)), accion && h('div', { class: 'acciones' }, accion)), cuerpo, pie && h('p', { class: 'apoyo', style: 'margin:14px 0 0' }, pie));
  }

  async function vistaCierre(destino, param) {
    const memoria = recordar('cierre', { periodo: null, paso: null }); const pedido = /^\d{4}-(0[1-9]|1[0-2])$/.test(param ?? '') ? param : null; const periodo = pedido ?? memoria.periodo ?? mesAnterior();
    if (periodo !== memoria.periodo) { memoria.periodo = periodo; memoria.paso = null; }
    const r = await api(`/api/facturacion/cierre?periodo=${periodo}`); let paso = memoria.paso ?? r.siguiente ?? 'cobrar'; memoria.paso = paso;
    const a = (p) => { location.hash = `#/cierre/${p}`; };
    const mes = h('input', { type: 'month', value: periodo, max: mesActual(), 'aria-label': 'Mes a cerrar', onchange: (ev) => { if (ev.target.value) a(ev.target.value); } });
    const flecha = (n, texto, d) => h('button', { type: 'button', class: 'btn mes-flecha', 'aria-label': texto, disabled: n > 0 && periodo >= mesActual(), onclick: () => a(mesVecino(periodo, n)) }, h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d })));

    const s = r.resumen; const falta = s.borradores_usd + s.por_facturar_usd; const parte = s.facturado_usd > 0 ? Math.round((s.cobrado_usd / s.facturado_usd) * 100) : 0;
    const barra = h('div', { class: 'pasos', role: 'tablist', 'aria-label': 'Pasos del cierre' }); const zona = h('div', { class: 'ficha-panel', role: 'tabpanel' });
    const cuenta = (k) => { const p = r.pasos[k]; return p.estado === 'nada' ? 'Nada este mes' : p.estado === 'espera' && !p.total ? 'En espera' : p.estado === 'listo' ? 'Listo' : `${p.hechos} de ${p.total}`; };
    const pintar = () => {
      vaciar(barra).append(...PASOS.map(([k, t], i) => h('button', { type: 'button', role: 'tab', class: `paso ${r.pasos[k].estado}`, 'aria-selected': String(k === paso), onclick: () => irA(k) }, anillo(r.pasos[k], i), h('span', null, h('b', null, t), h('small', null, cuenta(k))))));
      vaciar(zona).append(panel(r, paso, irA));
    };
    const irA = (k) => { if (k === paso) return; paso = k; memoria.paso = k; transicion(() => { pintar(); barra.querySelector('[aria-selected=true]')?.focus({ preventScroll: true }); }, 'pestana'); };
    pintar();
    destino.append(encabezado('Cierre de mes', r.siguiente ? `${nombreMes(periodo)} · sigue ${nombre(r.siguiente)}` : `${nombreMes(periodo)} · ${s.contratos ? 'todo listo' : 'sin contratos'}`, h('div', { class: 'acciones mes' }, flecha(-1, 'Mes anterior', 'M15 5l-7 7 7 7'), mes, flecha(1, 'Mes siguiente', 'M9 5l7 7-7 7'))),
      h('div', { class: 'rejilla kpis' }, kpiTarjeta('Facturado', usd(s.facturado_usd), s.sin_comprobante.facturas ? `y ${usd(s.sin_comprobante.usd)} sin comprobante` : 'Neto, sin IVA'), kpiTarjeta('Falta facturar', usd(falta), s.borradores_usd ? `${usd(s.borradores_usd)} ya en borrador` : null, falta ? 'alerta' : ''),
        kpiTarjeta('Cobrado', usd(s.cobrado_usd), [`${parte}% de lo facturado`, h('div', { class: 'reparto avance' }, h('i', { style: `width:${parte}%` }))]), kpiTarjeta('Dólar BNA', r.cotizacion ? `$ ${Number(r.cotizacion.valor).toLocaleString('es-AR')}` : '—', r.cotizacion?.fecha ? fecha(r.cotizacion.fecha) : 'Sin cotización')),
      barra, zona);
  }
  return { vistaCierre };
}
