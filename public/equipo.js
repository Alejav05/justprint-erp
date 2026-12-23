// Ficha de un equipo: cuánto imprime, cómo viene el toner, todo lo que le pasó en una sola línea y las acciones que admite hoy.
const MARCAS = { negro: ['Negro', 'var(--tinta)'], cian: ['Cian', '#00A9E0'], magenta: ['Magenta', '#E0287A'], amarillo: ['Amarillo', '#D9A400'] };
const TIPOS = [['', 'Todo'], ['lugar', 'Dónde estuvo'], ['servicio', 'Servicio'], ['insumo', 'Insumos'], ['error', 'Errores']];
const TONO = { servicio: 'e-otra', insumo: 'e-insumo', error: 'e-error' };

/** Lo que se puede hacer con un equipo según dónde está. */
export function accionesDeEquipo(e, { puede }) {
  const l = [];
  if (e.estado !== 'baja' && (puede('equipos.editar') || puede('tickets.atender'))) l.push('lectura');
  if (e.puede_editar && e.estado === 'instalado') l.push(...(puede('costos.ver') ? ['reemplazar'] : []), 'retirar');
  if (e.puede_editar && ['deposito', 'reparacion'].includes(e.estado)) l.push('instalar', 'baja');
  return l;
}

export function crearFichaEquipo(U) {
  const { h, vaciar, api, fecha, chip, puede, encabezado, chipEquipo, chipTicket, dato, msgError, navegar, cajon, aviso, kpiTarjeta, graficos: { niveles, leyenda }, paginasPorMes, historia, cambio, tarjetaCosto, corregirLectura, etiquetaSoporte, imprimirEtiquetas } = U;
  const num = (n) => Number(n ?? 0).toLocaleString('es-AR');
  const contador = (l, color) => `${num(l.contador_negro)}${color ? ` / ${num(l.contador_color)}` : ''}`;
  const campo = (rotulo, el, ayuda) => h('div', { class: 'campo' }, h('label', null, rotulo, el), ayuda && h('div', { class: 'apoyo' }, ayuda));
  const elegir = (opciones, o = {}) => h('select', o, opciones.map(([v, t]) => h('option', { value: v }, t)));

  /** Los contadores que pide cada acción, con el último a la vista. El de color solo en equipos color. */
  function contadores(color, ultima, rotulos = ['Contador negro', 'Contador color', 'Contador']) {
    const entrada = () => h('input', { type: 'number', min: 0, inputmode: 'numeric', required: true });
    const n = entrada(); const c = color ? entrada() : null;
    return { nodo: h('div', null, h('div', { class: 'dos-col' }, campo(color ? rotulos[0] : rotulos[2], n), c && campo(rotulos[1], c)), ultima && h('p', { class: 'apoyo', style: 'margin:0 0 12px' }, `Última lectura: ${contador(ultima, color)} · ${fecha(ultima.fecha)}`)),
      valor: (pre = '') => ({ [`${pre}contador_negro`]: Number(n.value), ...(c ? { [`${pre}contador_color`]: Number(c.value) } : {}) }) };
  }

  function formulario(titulo, { campos, boton, clase = 'btn-principal', enviar, listo }) {
    cajon(titulo, (cerrar) => {
      const error = h('div', { class: 'error oculto', role: 'alert' }); const b = h('button', { class: `btn ${clase}`, type: 'submit' }, boton);
      return h('form', { class: 'formulario', onsubmit: async (ev) => {
        ev.preventDefault(); error.classList.add('oculto'); b.disabled = true;
        try { await enviar(); cerrar(); aviso(listo); navegar(); } catch (e) { if (e.message === 'sesion') return; error.textContent = msgError(e); error.classList.remove('oculto'); b.disabled = false; }
      } }, error, campos, b);
    });
  }

  function acciones(e) {
    const color = e.tipo === 'color'; const ult = e.lecturas[0]; const url = `/api/equipos/${e.id}`; const nombre = `${e.marca} ${e.modelo}`; const mover = (cuerpo) => api(`${url}/mover`, { metodo: 'POST', cuerpo });
    const A = {
      lectura: ['Cargar lectura', () => { const c = contadores(color, ult); formulario('Cargar lectura', { campos: c.nodo, boton: 'Guardar lectura', listo: 'Lectura guardada', enviar: () => api(`${url}/lecturas`, { metodo: 'POST', cuerpo: c.valor() }) }); }],
      retirar: ['Retirar', () => {
        const c = contadores(color, ult); const destino = elegir([['deposito', 'Depósito'], ['reparacion', 'Taller']]); const motivo = h('input', { type: 'text', maxlength: 255, placeholder: 'Opcional' });
        formulario('Retirar del cliente', { campos: [campo('Va a', destino), c.nodo, campo('Motivo', motivo)], boton: 'Retirar equipo', listo: 'Equipo retirado', enviar: () => mover({ accion: 'retirar', destino: destino.value, ...c.valor(), ...(motivo.value.trim() ? { motivo: motivo.value.trim() } : {}) }) });
      }],
      reemplazar: ['Reemplazar', async () => {
        const libres = await api('/api/equipos?estado=deposito&limite=200').then((r) => r.items).catch(() => []);
        if (!libres.length) { aviso('No hay equipos en el depósito para reemplazarlo'); return; }
        const nuevo = h('select', { required: true }, h('option', { value: '' }, 'Elegí un equipo del depósito'), libres.map((x) => h('option', { value: x.id }, `${x.marca} ${x.modelo} · ${x.numero_serie}`)));
        const motivo = elegir([['perdida', 'No tiene arreglo: se da de baja'], ['garantia', 'Está en garantía: va al taller']]); const sale = contadores(color, ult); const hueco = h('div'); let entra = null;
        nuevo.addEventListener('change', () => { const x = libres.find((y) => y.id === Number(nuevo.value)); vaciar(hueco); entra = x ? contadores(x.tipo === 'color', null, ['Negro del que entra', 'Color del que entra', 'Contador del que entra']) : null; if (entra) hueco.append(entra.nodo); });
        formulario('Reemplazar por falla', { campos: [h('p', { class: 'apoyo', style: 'margin-top:0' }, 'El contrato y la cuota del cliente no cambian. La diferencia la absorbe la flota.'), campo('Qué pasa con este equipo', motivo), sale.nodo, campo('Entra', nuevo), hueco], boton: 'Reemplazar equipo', listo: 'Equipo reemplazado',
          enviar: () => api(`${url}/reemplazar`, { metodo: 'POST', cuerpo: { nuevo_equipo_id: Number(nuevo.value), motivo: motivo.value, ...sale.valor(), ...entra.valor('nuevo_') } }) });
      }],
      instalar: ['Instalar', async () => {
        const contratos = await api('/api/equipos-ayuda/contratos'); const c = contadores(color, ult);
        const sel = h('select', { required: true }, h('option', { value: '' }, 'Elegí el cliente y el contrato'), contratos.map((x) => h('option', { value: x.id }, `${x.nombre_comercial || x.razon_social} · ${x.nombre}`))); const sede = h('select', { disabled: true }, h('option', { value: '' }, 'Primero elegí el contrato'));
        sel.addEventListener('change', () => { const l = contratos.find((x) => x.id === Number(sel.value))?.sedes ?? []; sede.disabled = !l.length; vaciar(sede).append(...(l.length ? l.map((s) => h('option', { value: s.id }, s.nombre)) : [h('option', { value: '' }, 'Sin locales cargados')])); });
        formulario('Instalar en un cliente', { campos: [campo('Cliente y contrato', sel), campo('Local', sede), c.nodo], boton: 'Instalar equipo', listo: 'Equipo instalado', enviar: () => mover({ accion: 'instalar', contrato_id: Number(sel.value), ...(sede.value ? { sede_id: Number(sede.value) } : {}), ...c.valor() }) });
      }],
      baja: ['Dar de baja', () => {
        const motivo = h('input', { type: 'text', required: true, minlength: 3, maxlength: 255, placeholder: 'Por ejemplo: sin arreglo, vendido' });
        formulario('Dar de baja', { campos: [h('p', { class: 'apoyo', style: 'margin-top:0' }, `${nombre}, serie ${e.numero_serie}, no se va a poder instalar más. Su historia queda.`), campo('Motivo', motivo)], boton: 'Dar de baja', clase: 'btn-peligro', listo: 'Equipo dado de baja', enviar: () => mover({ accion: 'baja', motivo: motivo.value.trim() }) });
      }],
    };
    const principal = e.estado === 'instalado' ? 'lectura' : 'instalar';
    const etiqueta = h('button', { type: 'button', class: 'btn', onclick: () => cajon('Etiqueta del equipo', () => h('div', { class: 'etiqueta-qr' }, etiquetaSoporte(e), h('p', { class: 'apoyo' }, 'Autoadhesiva de 90 × 58 mm. Al escanearla, el cliente escribe a soporte con el número de serie ya cargado.'), h('button', { class: 'btn btn-principal', type: 'button', onclick: imprimirEtiquetas }, 'Imprimir'))) }, 'Etiqueta');
    const boton = (k) => h('button', { type: 'button', class: `btn${k === principal ? ' btn-principal' : ''}`, onclick: async (ev) => { const b = ev.currentTarget; b.disabled = true; try { await A[k][1](); } catch (x) { if (x.message !== 'sesion') aviso('No se pudo abrir. Probá de nuevo.'); } b.disabled = false; } }, A[k][0]);
    return h('div', { class: 'acciones' }, accionesDeEquipo(e, { puede }).sort((a, b) => Number(b === principal) - Number(a === principal)).map(boton), etiqueta);
  }

  function lineaDeTiempo(e) {
    const hay = new Set(e.linea.map((x) => x.tipo)); let tipo = ''; const caja = h('div'); const filtros = h('div', { class: 'otr-chips', role: 'group', 'aria-label': 'Mostrar', style: 'margin-bottom:14px' });
    const pintar = () => {
      vaciar(filtros).append(...TIPOS.filter(([k]) => !k || hay.has(k)).map(([k, t]) => h('button', { type: 'button', class: 'otr-chip', 'aria-pressed': String(tipo === k), onclick: () => { tipo = k; pintar(); } }, t)));
      vaciar(caja).append(historia(e.linea.filter((x) => !tipo || x.tipo === tipo), { tono: TONO, cuantos: 12, chipDe: (x) => (x.estado ? chipTicket(x.estado) : null) }));
    };
    pintar(); return h('div', { class: 'tarjeta' }, h('h2', null, 'Historia'), hay.size > 1 && filtros, caja);
  }

  async function vistaEquipo(destino, id) {
    const e = await api(`/api/equipos/${id}`).catch((x) => { if (x.estado === 404) return null; throw x; });
    if (!e) { destino.append(h('div', { class: 'tarjeta vacio' }, h('b', null, 'No encontramos ese equipo'), h('a', { href: '#/equipos' }, 'Volver a equipos'))); return; }
    const color = e.tipo === 'color'; const ult = e.lecturas[0];
    const fila = (k, v) => h('div', null, h('dt', null, k), h('dd', null, v ?? '—'));
    const corregir = (rotulo, clave, o = {}) => dato({ rotulo, valor: e[clave], editable: e.puede_editar, mensaje: msgError, alCambiar: navegar, guardar: (v) => api(`/api/equipos/${id}`, { metodo: 'PATCH', cuerpo: { [clave]: v } }), ...o });
    const cliente = () => e.cliente_id && h('a', { href: `#/clientes/${e.cliente_id}` }, e.nombre_comercial || e.razon_social);

    // Promedio de los meses cerrados con uso; el mes en curso recién empieza y lo tiraría abajo.
    const conUso = e.paginas.slice(0, -1).filter((p) => p.negro + p.color > 0).slice(-3); const porMes = conUso.length ? Math.round(conUso.reduce((t, p) => t + p.negro + p.color, 0) / conUso.length) : null;
    const antes = e.paginas.slice(0, -1).filter((p) => p.negro + p.color > 0).slice(-6, -3); const dif = conUso.length === 3 && antes.length === 3 ? Math.round((porMes / (antes.reduce((t, p) => t + p.negro + p.color, 0) / 3) - 1) * 100) : null;
    const toner = e.toner.map((s) => ({ ...s, nombre: MARCAS[s.color]?.[0] ?? s.nombre, color: MARCAS[s.color]?.[1] ?? 'var(--serie-1)' }));
    const bajo = toner.map((s) => ({ nombre: s.nombre, ...s.puntos.at(-1) })).sort((a, b) => a.nivel - b.nivel)[0];
    const abiertos = e.linea.filter((x) => x.tipo === 'servicio' && !['cerrado', 'cancelado', 'resuelto'].includes(x.estado)).length;
    const graficos = [e.paginas.some((p) => p.negro + p.color > 0) && paginasPorMes({ serie: e.paginas, color }),
      toner.some((s) => s.puntos.length > 1) && h('div', { class: 'tarjeta grafico' }, h('p', { class: 'etiqueta' }, 'Nivel de toner'), niveles(toner, { etiqueta: 'Nivel de toner por día' }), leyenda(toner.map((s) => [s.color, s.nombre])))].filter(Boolean);
    const costo = h('div');

    const lecturas = h('div', { class: 'tarjeta' }, h('details', { class: 'plegable' }, h('summary', null, h('h2', null, `Lecturas de contadores (${e.lecturas.length})`)), e.lecturas.length ? h('ul', { class: 'lista' }, e.lecturas.map((l) => h('li', null,
          h('div', null, h('b', null, contador(l, color)), h('div', { class: 'apoyo' }, `${fecha(l.fecha)} · período ${l.periodo ?? String(l.fecha).slice(0, 7)} · ${l.origen}${l.usuario ? ` · ${l.usuario}` : ''}`)),
          puede('contadores.cargar') && h('button', { class: 'btn-texto', type: 'button', onclick: () => corregirLectura(l, color, navegar) }, 'Corregir fecha')))) : h('p', { class: 'apoyo' }, 'Todavía no hay lecturas.')));
    destino.append(h('a', { href: '#/equipos', class: 'apoyo' }, '← Equipos'),
      encabezado(h('span', null, `${e.marca} ${e.modelo} `, chipEquipo(e.estado)), h('span', null, `Serie ${e.numero_serie} · `, cliente() || (e.ubicacion ?? 'sin ubicación'), e.sede ? ` · ${e.sede}` : ''), acciones(e)),
      h('div', { class: 'rejilla kpis' },
        kpiTarjeta('Páginas por mes', porMes == null ? '—' : num(porMes), dif == null ? (porMes == null ? 'Todavía sin tomas' : 'Promedio de los últimos 3 meses') : [cambio(dif), ' contra los 3 anteriores']),
        kpiTarjeta(color ? 'Contador negro / color' : 'Contador', ult ? contador(ult, color) : '—', ult ? `Leído el ${fecha(ult.fecha)}` : 'Sin lecturas'),
        bajo && kpiTarjeta('Toner más bajo', `${bajo.nivel}%`, `${bajo.nombre} · ${fecha(bajo.fecha)}`, bajo.nivel < 15 ? 'alerta' : ''),
        puede('tickets.ver') && kpiTarjeta('Tickets abiertos', num(abiertos), `${num(e.linea.filter((x) => x.tipo === 'servicio').length)} en total`, abiertos ? 'alerta' : '')),
      graficos.length > 1 ? h('div', { class: 'rejilla dos-iguales' }, graficos) : '',
      h('div', { class: 'rejilla dos-iguales sueltas' }, h('div', null, graficos.length === 1 && graficos, lineaDeTiempo(e), lecturas), h('div', null,
        h('div', { class: 'tarjeta' }, h('h2', null, 'Datos'), h('dl', { class: 'datos una', style: 'margin:0' },
          e.puede_editar ? [corregir('Serie', 'numero_serie', { requerido: true, max: 80 }), corregir('Modelo', 'modelo_id', { tipo: 'opciones', requerido: true, mostrar: (v) => (v === e.modelo_id ? `${e.marca} ${e.modelo}` : null), opciones: () => api('/api/modelos').then((l) => l.map((m) => [m.id, `${m.marca} ${m.modelo}`])) })] : null,
          fila('Tipo', color ? 'Color' : 'Monocromo'), fila('Cliente', cliente() || (e.ubicacion ?? '—')), fila('Local', e.sede), fila('Contrato', e.contrato), corregir('Fecha de compra', 'fecha_adquisicion', { tipo: 'fecha' })),
        h('p', { class: 'etiqueta', style: 'margin:14px 0 4px' }, 'Observaciones'), corregir('Observaciones', 'observaciones', { tipo: 'parrafo', max: 2000, bloque: true, sinDato: 'Sin observaciones.' })),
        costo)));
    tarjetaCosto(id).then((t) => { if (t) costo.replaceWith(t); }).catch(() => {}); // el hueco ya está en pantalla
  }

  return { vistaEquipo };
}
