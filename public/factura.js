// La factura: el detalle a la izquierda, los datos y el envío a la derecha, y cada acción en su cajón.
const MEDIOS = [['transferencia', 'Transferencia'], ['efectivo', 'Efectivo'], ['cheque', 'Cheque'], ['mercadopago', 'Mercado Pago'], ['otro', 'Otro']];
const RENGLONES = [['servicio', 'Servicio'], ['insumo', 'Insumo'], ['equipo', 'Equipo'], ['abono', 'Abono'], ['excedente', 'Excedente'], ['otro', 'Otro'], ['bonificacion', 'Bonificación o descuento']];
const AVISOS = { enviado: 'Enviado', error: 'No salió', sin_destinatarios: 'Sin destinatarios', sin_mail: 'Mail sin configurar' };
const PDF_MAL = { no_es_pdf: 'El archivo no es un PDF.', archivo_muy_grande: 'El PDF pesa más de 10 MB.', archivo_invalido: 'No se pudo leer el archivo.', factura_anulada: 'La factura está anulada.' };

/** Lo que se puede hacer con una factura. La primera es la que toca ahora. */
export function accionesDeFactura(f, { puede }) {
  const emite = puede('facturas.emitir');
  if (f.estado === 'borrador') return emite ? ['emitir', 'renglon', 'eliminar'] : [];
  if (f.estado === 'anulada') return [];
  const abierta = f.estado === 'emitida' || f.estado === 'cobrada_parcial';
  return [abierta && puede('cobros.registrar') && 'cobrar', abierta && emite && !f.cobros.length && 'anular'].filter(Boolean);
}

export function crearFactura(U) {
  const { h, api, chip, puede, encabezado, fecha, monto, usd2, nombreMes, hoyAR, chipFactura, chipEnvio, cajon, aviso, navegar, campo, elegir, formulario } = U;
  const url = (f) => `/api/facturas/${f.id}`;
  const texto = (o = {}) => h('input', { type: 'text', ...o }); const dia = (valor, o = {}) => h('input', { type: 'date', value: valor ?? '', ...o });
  const numero = (o = {}) => h('input', { type: 'number', step: 'any', min: 0, inputmode: 'decimal', ...o });
  const tilde = (el, rotulo) => h('label', { class: 'marcar' }, el, rotulo); const caja = (o) => h('input', { type: 'checkbox', ...o });

  /* ---------- acciones ---------- */
  function emitir(f) {
    const fe = dia(hoyAR(), { max: hoyAR(), required: true }); const nu = texto({ maxlength: 20, placeholder: 'Opcional' }); const ve = dia();
    formulario(f.interno ? 'Confirmar cuenta' : 'Emitir factura', { campos: [h('p', { class: 'apoyo', style: 'margin-top:0' }, `${f.nombre} · ${monto(f.total, f.moneda)}`), !f.interno && campo('N° de comprobante', nu), h('div', { class: 'dos-col' }, campo('Fecha de emisión', fe), campo('Vencimiento', ve, 'Vacío: según el contrato'))],
      boton: f.interno ? 'Confirmar' : 'Emitir', listo: f.interno ? 'Cuenta confirmada' : 'Factura emitida', enviar: () => api(`${url(f)}/emitir`, { metodo: 'POST', cuerpo: { fecha_emision: fe.value, ...(nu.value.trim() ? { numero: nu.value.trim() } : {}), ...(ve.value ? { vencimiento: ve.value } : {}) } }) });
  }

  function renglon(f) {
    const tipo = elegir(RENGLONES); const des = texto({ required: true, minlength: 2, maxlength: 200 }); const cant = numero({ value: 1, required: true }); const pre = numero({ required: true });
    formulario('Agregar renglón', { campos: [campo('Tipo', tipo), campo('Concepto', des), h('div', { class: 'dos-col' }, campo('Cantidad', cant), campo(`Precio unitario (${f.moneda})`, pre))], boton: 'Agregar', listo: 'Renglón agregado',
      enviar: () => api(`${url(f)}/items`, { metodo: 'POST', cuerpo: { tipo: tipo.value === 'bonificacion' ? 'otro' : tipo.value, ...(tipo.value === 'bonificacion' ? { bonificacion: true } : {}), descripcion: des.value, cantidad: Number(cant.value), precio_unitario: Number(pre.value) } }) });
  }

  const datosDelCobro = (f, c) => {
    const imp = h('input', { type: 'number', step: '0.01', min: '0.01', inputmode: 'decimal', required: true, value: c?.importe ?? f.saldo, disabled: Boolean(c?.repartido) }); const fe = dia(c?.fecha_cobro ?? hoyAR(), { max: hoyAR(), required: true });
    const medio = elegir(MEDIOS, { valor: c?.medio }); const ref = texto({ maxlength: 120, value: c?.referencia ?? '', placeholder: 'Opcional' });
    return { campos: [campo(`Importe (${f.moneda})`, imp, c?.repartido ? 'Está repartido o tiene saldo a favor: para cambiar el importe, borralo y cargalo de nuevo.' : null), h('div', { class: 'dos-col' }, campo('Fecha', fe), campo('Medio', medio)), campo('Referencia', ref)],
      valor: () => ({ fecha_cobro: fe.value, medio: medio.value, referencia: ref.value.trim(), importe: Number(imp.value) }) };
  };
  function cobrar(f) {
    const d = datosDelCobro(f);
    formulario('Registrar cobro', { campos: [h('p', { class: 'apoyo', style: 'margin-top:0' }, `${f.nombre} · saldo ${monto(f.saldo, f.moneda)}`), ...d.campos], boton: 'Registrar cobro', listo: 'Cobro registrado',
      enviar: () => { const { referencia, ...v } = d.valor(); return api('/api/cobros', { metodo: 'POST', cuerpo: { cliente_id: f.cliente_id, moneda: f.moneda, ...v, ...(referencia ? { referencia } : {}), aplicaciones: [{ factura_id: f.id, importe: v.importe }] } }); } });
  }
  function corregirCobro(f, c) {
    const d = datosDelCobro(f, c);
    formulario('Corregir cobro', { campos: d.campos, boton: 'Guardar cambios', listo: 'Cobro corregido',
      enviar: () => { const { importe, referencia, ...v } = d.valor(); return api(`/api/cobros/${c.id}`, { metodo: 'PATCH', cuerpo: { ...v, referencia: referencia || null, ...(c.repartido ? {} : { importe }) } }); },
      extra: (cerrar) => h('button', { type: 'button', class: 'btn btn-peligro', style: 'margin-left:8px', onclick: async (ev) => {
        if (!window.confirm(`¿Borrar el cobro de ${monto(c.importe, f.moneda)}? La factura recupera ese saldo.`)) return;
        const b = ev.currentTarget; b.disabled = true;
        try { await api(`/api/cobros/${c.id}`, { metodo: 'DELETE' }); cerrar(); aviso('Cobro borrado'); navegar(); } catch (e) { if (e.message !== 'sesion') { aviso('No se pudo borrar el cobro'); b.disabled = false; } }
      } }, 'Borrar cobro') });
  }

  function anular(f) {
    const motivo = texto({ required: true, minlength: 3, maxlength: 255 });
    formulario('Anular factura', { campos: [h('p', { class: 'apoyo', style: 'margin-top:0' }, 'Deja de contar en facturación y cobranzas. El mes se puede volver a facturar.'), campo('Motivo', motivo)], boton: 'Anular factura', clase: 'btn-peligro', listo: 'Factura anulada', enviar: () => api(`${url(f)}/anular`, { metodo: 'POST', cuerpo: { motivo: motivo.value } }) });
  }
  async function eliminar(f) {
    if (!window.confirm('¿Eliminar este borrador?')) return;
    await api(url(f), { metodo: 'DELETE' }); aviso('Borrador eliminado'); location.hash = '#/facturacion/facturas';
  }

  /** Sube (o reemplaza) el PDF y, si se quiere, lo manda por mail en el mismo paso. Necesita el detalle completo de la factura. */
  function subirPdf(f) {
    const archivo = h('input', { type: 'file', accept: 'application/pdf,.pdf', required: true }); const hay = f.destinatarios_aviso.length > 0;
    const mail = caja({ checked: !f.comprobante && hay && f.estado !== 'borrador', disabled: !hay }); const anexo = caja({ checked: Boolean(f.contrato), disabled: !f.contrato });
    formulario(f.comprobante ? 'Reemplazar el PDF' : 'Subir el PDF', { campos: [campo('Archivo', archivo, 'El cliente lo ve en su portal.'),
      tilde(mail, hay ? `Enviarlo por mail a ${f.destinatarios_aviso.join(', ')}` : 'Enviarlo por mail: el cliente no tiene un contacto de Facturación con mail'), f.contrato && tilde(anexo, 'Adjuntar el anexo en Excel con equipos y contadores')], boton: 'Subir PDF',
    listo: (d) => `PDF subido${d.aviso ? (d.aviso.estado === 'enviado' ? ' y enviado al cliente' : ` · mail: ${AVISOS[d.aviso.estado]}`) : ''}`,
    enviar: async () => {
      const a = archivo.files[0];
      const r = await fetch(`${url(f)}/comprobante`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/pdf', 'X-Nombre-Archivo': encodeURIComponent(a.name), 'X-Avisar': mail.checked ? '1' : '0', 'X-Anexo': anexo.checked ? '1' : '0' }, body: a });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(PDF_MAL[d.error] ?? 'No se pudo subir el archivo.'), { explicado: true });
      return d;
    } });
  }

  /** Cómo le va a llegar el mail al cliente, con el botón para mandarlo y una prueba a la propia casilla. */
  async function mail(f) {
    const v = await api(`${url(f)}/aviso`); const puedeSalir = Boolean(v.adjunto) && v.mail_configurado; const anexo = caja({ checked: Boolean(v.anexo), disabled: !v.anexo });
    cajon('Enviar por mail', (cerrar) => {
      const msg = h('div', { class: 'apoyo', role: 'status' }); const casilla = h('input', { type: 'email', placeholder: 'tu@mail.com', 'aria-label': 'Mail para la prueba', maxlength: 160, style: 'flex:1;min-width:200px' });
      const mandar = h('button', { type: 'button', class: 'btn btn-principal', disabled: !puedeSalir || !v.para.length, onclick: async () => {
        mandar.disabled = true; msg.textContent = 'Enviando…';
        try { const r = await api(`${url(f)}/avisar`, { metodo: 'POST', cuerpo: { anexo: anexo.checked } }); if (r.estado === 'enviado') { cerrar(); aviso('Factura enviada'); navegar(); return; } msg.textContent = `No se envió: ${AVISOS[r.estado].toLowerCase()}.`; } catch (e) { if (e.message === 'sesion') return; msg.textContent = 'No se pudo enviar. Probá de nuevo.'; }
        mandar.disabled = false;
      } }, v.para.length ? `Enviar a ${v.para.join(', ')}` : 'Enviar');
      const prueba = h('button', { type: 'button', class: 'btn', onclick: async () => {
        if (!casilla.value.trim() || !casilla.checkValidity()) { msg.textContent = 'Escribí el mail donde querés recibir la prueba.'; return; }
        prueba.disabled = true; msg.textContent = 'Enviando…';
        try { await api(`${url(f)}/aviso/prueba`, { metodo: 'POST', cuerpo: { email: casilla.value.trim(), anexo: anexo.checked } }); msg.textContent = `Prueba enviada a ${casilla.value.trim()}. Al cliente no le llegó nada.`; } catch (x) { msg.textContent = x.datos?.detalle ? `No se pudo enviar (${x.datos.detalle}). Revisá las variables SMTP.` : 'No se pudo enviar. Revisá el mail y las variables SMTP.'; }
        prueba.disabled = false;
      } }, 'Enviarme una prueba');
      return h('div', null, h('dl', { class: 'datos una', style: 'margin:0' }, h('div', null, h('dt', null, 'Para'), h('dd', null, v.para.length ? v.para.join(', ') : 'Nadie: falta un contacto de Facturación con mail')), h('div', null, h('dt', null, 'Asunto'), h('dd', null, v.asunto)), h('div', null, h('dt', null, 'Adjunto'), h('dd', null, v.adjunto ?? 'Todavía no subiste el PDF'))),
        v.anexo && tilde(anexo, `Adjuntar también ${v.anexo}`), h('iframe', { title: 'Vista previa del mail', sandbox: '', srcdoc: `<body style="margin:16px;background:#fff">${v.html}</body>`, class: 'vista-mail' }),
        !v.mail_configurado && h('p', { class: 'apoyo' }, 'El envío de mails todavía no está configurado en el servidor.'), h('div', { class: 'acciones', style: 'margin:0 0 12px' }, mandar), msg,
        puedeSalir && h('details', { class: 'plegable', style: 'margin-top:12px' }, h('summary', null, 'Probarlo antes con tu mail'), h('div', { class: 'acciones', style: 'margin-top:8px' }, casilla, prueba)));
    });
  }
  function envioManual(f) {
    const fe = dia(hoyAR(), { max: hoyAR(), required: true }); const nota = texto({ maxlength: 200, placeholder: 'Por ejemplo: por WhatsApp a Marcela' });
    formulario('Ya se la envié', { campos: [campo('Fecha en que se envió', fe), campo('Cómo', nota)], boton: 'Registrar envío', listo: 'Envío registrado', enviar: () => api(`${url(f)}/envio-manual`, { metodo: 'POST', cuerpo: { fecha: fe.value, ...(nota.value.trim() ? { nota: nota.value.trim() } : {}) } }) });
  }

  /* ---------- pantalla ---------- */
  const A = { emitir: ['Emitir', emitir], renglon: ['Agregar renglón', renglon], eliminar: ['Eliminar borrador', eliminar], cobrar: ['Registrar cobro', cobrar], anular: ['Anular', anular] };
  const cuidado = (fn) => async (ev) => { const b = ev.currentTarget; b.disabled = true; try { await fn(); } catch (e) { if (e.message !== 'sesion') aviso('No se pudo. Probá de nuevo.'); } b.disabled = false; };

  function envio(f, edita) {
    const e = f.envio; const pdf = f.comprobante; const quitar = (pregunta, camino, listo) => cuidado(async () => { if (!window.confirm(pregunta)) return; await api(`${url(f)}/${camino}`, { metodo: 'DELETE' }); aviso(listo); navegar(); });
    if (f.estado === 'anulada' || (!pdf && !edita && !e.aplica)) return null;
    const cuando = e.estado === 'enviado' ? `Por mail el ${fecha(e.el)}${e.destinatarios.length ? ` a ${e.destinatarios.join(', ')}` : ''}` : e.estado === 'manual' ? `El ${fecha(e.el)}${e.nota ? `, ${e.nota}` : ''}${e.por ? ` · lo registró ${e.por}` : ''}` : null; const ultimo = f.avisos[0];
    return h('div', { class: 'tarjeta no-imprimir' }, h('h2', null, 'PDF y envío'),
      pdf ? h('div', { class: 'archivo' }, h('div', null, h('b', null, pdf.nombre ?? 'Factura.pdf'), h('div', { class: 'apoyo' }, `${Math.max(1, Math.round(pdf.bytes / 1024))} KB · ${fecha(pdf.subido_el)}${pdf.subido_por ? ` · ${pdf.subido_por}` : ''}`)),
        h('div', { class: 'acciones' }, h('a', { class: 'btn', href: `${url(f)}/comprobante`, target: '_blank', rel: 'noopener' }, 'Ver'), h('a', { class: 'btn', href: `${url(f)}/comprobante?descargar=1` }, 'Descargar'))) : h('p', { class: 'apoyo', style: 'margin-top:0' }, 'Todavía no tiene PDF. Cuando lo subas, el cliente lo ve en su portal.'),
      e.aplica && h('div', { style: 'margin-top:12px' }, chipEnvio(e.estado), cuando && h('div', { class: 'apoyo', style: 'margin-top:6px' }, cuando)),
      e.estado === 'pendiente' && ultimo && ultimo.estado !== 'enviado' && h('div', { class: 'apoyo', style: 'margin-top:6px' }, `Último intento: ${(AVISOS[ultimo.estado] ?? ultimo.estado).toLowerCase()}, ${fecha(ultimo.el)}`),
      edita && h('div', { class: 'acciones', style: 'margin-top:14px' }, !pdf && h('button', { type: 'button', class: 'btn btn-principal', onclick: () => subirPdf(f) }, 'Subir PDF'), f.estado !== 'borrador' && h('button', { type: 'button', class: `btn${pdf && e.estado === 'pendiente' ? ' btn-principal' : ''}`, onclick: cuidado(() => mail(f)) }, pdf ? (e.estado === 'enviado' ? 'Reenviar por mail' : 'Enviar por mail') : 'Ver el mail'),
        e.aplica && e.estado === 'pendiente' && h('button', { type: 'button', class: 'btn', onclick: () => envioManual(f) }, 'Ya se la envié'), f.contrato && h('a', { class: 'btn', href: `${url(f)}/anexo` }, 'Anexo en Excel')),
      edita && (pdf || e.estado === 'manual') && h('div', { class: 'acciones', style: 'margin-top:8px' }, pdf && [h('button', { type: 'button', class: 'btn-texto', onclick: () => subirPdf(f) }, 'Reemplazar PDF'), h('button', { type: 'button', class: 'btn-texto', onclick: quitar('¿Quitar el PDF? El cliente deja de verlo en su portal.', 'comprobante', 'PDF quitado') }, 'Quitar PDF')],
        e.estado === 'manual' && h('button', { type: 'button', class: 'btn-texto', onclick: quitar('¿Quitar el registro de envío?', 'envio-manual', 'Registro quitado') }, 'Quitar registro de envío')));
  }

  function cobros(f) {
    if (f.estado === 'borrador' || (f.estado === 'anulada' && !f.cobros.length)) return null;
    const medio = (m) => MEDIOS.find(([k]) => k === m)?.[1] ?? m;
    return h('div', { class: 'tarjeta' }, h('h2', null, 'Cobros'),
      h('div', { class: 'cobrado' }, h('div', { class: 'reparto avance', role: 'img', 'aria-label': `Cobrado ${monto(f.cobrado, f.moneda)} de ${monto(f.total, f.moneda)}` }, h('i', { style: `width:${f.total > 0 ? Math.min(100, (f.cobrado / f.total) * 100) : 0}%` })), h('div', null, h('span', null, 'Cobrado ', h('b', null, monto(f.cobrado, f.moneda))), h('span', null, 'Saldo ', h('b', null, monto(f.saldo, f.moneda))))),
      f.cobros.length ? h('ul', { class: 'lista' }, f.cobros.map((c) => h('li', null, h('div', null, h('b', null, monto(c.importe, f.moneda)), h('div', { class: 'apoyo' }, `${fecha(c.fecha_cobro)} · ${medio(c.medio)}${c.referencia ? ` · ${c.referencia}` : ''}`)), puede('cobros.registrar') && h('button', { type: 'button', class: 'btn-texto no-imprimir', onclick: () => corregirCobro(f, c) }, 'Corregir')))) : h('p', { class: 'apoyo', style: 'margin:0' }, 'Todavía sin cobros.'));
  }

  async function vistaFactura(destino, id) {
    const f = await api(`/api/facturas/${id}`).catch((x) => { if (x.estado === 404) return null; throw x; });
    if (!f) { destino.append(h('div', { class: 'tarjeta vacio' }, h('b', null, 'No encontramos esa factura'), h('a', { href: '#/facturacion/facturas' }, 'Volver'))); return; }
    const edita = puede('facturas.emitir'); const borrador = f.estado === 'borrador'; f.interno = !f.entidad_facturante_id; f.nombre = f.cliente.nombre_comercial || f.cliente.razon_social;
    const titulo = f.numero ? `Factura ${f.numero}` : borrador ? 'Borrador de factura' : f.interno ? 'Cuenta sin comprobante' : 'Factura';
    const fila = (k, v) => h('div', null, h('dt', null, k), h('dd', null, v)); const acciones = accionesDeFactura(f, { puede });
    const emisor = () => {
      const actual = f.entidad ? `${f.entidad.razon_social} · ${f.entidad.cuit}` : 'Sin comprobante'; if (!edita || borrador || f.estado === 'anulada') return fila('Emisor', actual);
      return U.dato({ rotulo: 'Emisor', valor: f.entidad_facturante_id, tipo: 'opciones', requerido: true, mostrar: (v) => (v === f.entidad_facturante_id ? actual : null), mensaje: U.msgError, alCambiar: navegar,
        opciones: () => api('/api/entidades-facturantes').then((r) => r.items.map((e) => [e.id, e.razon_social])), guardar: (v) => api(`${url(f)}/emisor`, { metodo: 'PATCH', cuerpo: { entidad_facturante_id: v } }) });
    };
    const quitar = (i) => h('button', { type: 'button', class: 'rapido', 'aria-label': `Quitar ${i.descripcion}`, onclick: cuidado(async () => { await api(`${url(f)}/items/${i.id}`, { metodo: 'DELETE' }); navegar(); }) }, '✕');

    destino.append(h('a', { href: '#/facturacion/facturas', class: 'apoyo no-imprimir' }, '← Facturas'),
      encabezado(h('span', null, `${titulo} `, chipFactura(f)), h('span', null, puede('clientes.ver') ? h('a', { href: `#/clientes/${f.cliente.id}/facturas` }, f.nombre) : f.nombre, ` · ${nombreMes(f.periodo)}${f.contrato ? ` · ${f.contrato}` : ''}`),
        h('div', { class: 'acciones no-imprimir' }, acciones.map((k, i) => h('button', { type: 'button', class: `btn${i === 0 && k !== 'anular' ? ' btn-principal' : ''}`, onclick: cuidado(() => A[k][1](f)) }, k === 'emitir' && f.interno ? 'Confirmar' : A[k][0])), !borrador && h('button', { class: 'btn', type: 'button', onclick: () => window.print() }, 'Imprimir'))),
      h('div', { class: 'rejilla dos-remito' },
        h('div', null, h('div', { class: 'tarjeta' }, h('h2', null, 'Detalle'),
          h('table', { class: 'renglones tarjetas' }, h('thead', null, h('tr', null, h('th', null, 'Concepto'), h('th', { class: 'num' }, 'Cant.'), h('th', { class: 'num' }, 'Precio'), h('th', { class: 'num' }, 'Subtotal'), borrador && edita && h('th', null, ''))),
            h('tbody', null, f.items.map((i) => h('tr', null, h('td', { 'data-rotulo': 'Concepto' }, i.descripcion, i.bonificacion ? [' ', chip('Bonificación', 'info')] : null), h('td', { class: 'num', 'data-rotulo': 'Cantidad' }, i.cantidad.toLocaleString('es-AR')), h('td', { class: 'num', 'data-rotulo': 'Precio' }, monto(i.precio_unitario, f.moneda)), h('td', { class: 'num', 'data-rotulo': 'Subtotal' }, monto(i.subtotal, f.moneda)), borrador && edita && h('td', { class: 'num' }, quitar(i)))))),
          h('div', { class: 'totales' }, h('div', null, `Neto ${monto(f.neto, f.moneda)}`), f.iva > 0 && h('div', null, `IVA 21% ${monto(f.iva, f.moneda)}`), h('b', null, `Total ${monto(f.total, f.moneda)}`), f.neto_usd != null && f.moneda === 'ARS' && h('div', { class: 'apoyo' }, `Equivale a ${usd2(f.neto_usd)} neto`))), cobros(f)),
        h('div', null, h('div', { class: 'tarjeta' }, h('h2', null, 'Datos'), h('dl', { class: 'datos una', style: 'margin:0' }, fila('Cliente', `${f.nombre}${f.cliente.cuit ? ` · ${f.cliente.cuit}` : ''}`), emisor(),
          fila('Emisión', f.fecha_emision ? `${fecha(f.fecha_emision)}${f.fecha_emision_estimada ? ' (estimada)' : ''}` : '—'), f.vencimiento && fila('Vencimiento', fecha(f.vencimiento)), f.tipo_cambio && fila('Cotización BNA usada', `$ ${f.tipo_cambio.toLocaleString('es-AR')}`))), envio(f, edita))));
  }

  return { vistaFactura, emitir, cobrar, subirPdf, mail, envioManual };
}
