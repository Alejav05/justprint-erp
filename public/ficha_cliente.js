// Ficha del cliente: todo lo de una cuenta en un solo lugar, ordenado por tema. Los datos se corrigen tocándolos.
const IVA = [['responsable_inscripto', 'Responsable inscripto'], ['monotributo', 'Monotributo'], ['exento', 'Exento'], ['consumidor_final', 'Consumidor final']];

/** Pestañas que ve esa persona. Las que juntan varias pantallas las traen en `partes`; cada parte conserva su dirección. */
export function pestanasCliente({ puede, ocultos = [], d }) {
  const n = (t, lista) => `${t} (${lista.length})`;
  const todas = [
    { texto: 'Resumen', partes: [['resumen', 'Resumen', true]] },
    { texto: d.contratos ? n('Contratos', d.contratos) : 'Contratos', partes: [['contratos', 'Contratos', !!d.contratos, 'contratos']] },
    { texto: 'Facturas', partes: [['facturas', 'Facturas', puede('importes.ver'), 'facturacion']] },
    { texto: 'Equipos', partes: [['equipos', 'Equipos', puede('equipos.ver'), 'equipos']] },
    { texto: 'Servicio', partes: [['servicio', 'Servicio', puede('tickets.ver'), 'tickets']] },
    { texto: 'Monitoreo', partes: [['monitoreo', 'Monitoreo', puede('monitoreo.ver') || puede('contadores.ver'), 'monitoreo']] },
    { texto: 'Negocio', partes: [['negocio', 'Rentabilidad y cobros', puede('importes.ver')], ['costos', 'Costos', puede('costos.ver'), 'costos']] },
    { texto: 'Documentos', partes: [['documentos', 'Documentos', !!d.contratos || puede('insumos.ver')]] },
    { texto: 'Contactos y datos', partes: [['contactos', d.contactos ? n('Contactos', d.contactos) : 'Contactos', !!d.contactos], ['datos', 'Datos', true], ['sedes', n('Locales', d.sedes), true], ['portal', 'Portal', puede('portal.gestionar')]] },
    { texto: 'Seguimiento', partes: [['seguimiento', 'Gestiones', puede('crm.gestionar')], ['cartera', 'Responsable', puede('cartera.asignar') || puede('crm.gestionar')]] },
  ];
  return todas.map((p) => ({ texto: p.texto, partes: p.partes.filter(([, , ve, modulo]) => ve && !(modulo && ocultos.includes(modulo))).map(([clave, texto]) => ({ clave, texto })) })).filter((p) => p.partes.length);
}
/** La pestaña que contiene una parte; si no existe o no se puede ver, la primera. */
export const pestanaDe = (pestanas, clave) => pestanas.find((p) => p.partes.some((x) => x.clave === clave)) ?? pestanas[0];

export function crearFichaCliente(U) {
  const { h, agregar, vaciar, api, fecha, chip, puede, cargando, falla, encabezado, estado, cajon, aviso, chipEstado, dato, transicion, navegar, tarjetaContrato, tablaFacturas, tablaTickets, mod } = U;
  const { crm, pcl, eqn, docs, rem, cst, cob, mon, evo, portalAdm } = mod;
  const ERR = { cuit_invalido: 'Ese CUIT no es válido.', cuit_duplicado: 'Ya hay otro cliente con ese CUIT.', codigo_repetido: 'Otro cliente ya usa ese código.' };

  async function vistaCliente(destino, id, inicial) {
    const d = await api(`/api/clientes/${id}`).catch((e) => { if (e.estado === 404) return null; throw e; });
    if (!d) { destino.append(h('div', { class: 'tarjeta vacio' }, h('b', null, 'No encontramos ese cliente'), h('a', { href: '#/clientes' }, 'Volver a clientes'))); return; }
    const c = d.cliente; const editable = puede('clientes.editar');
    const pestanas = pestanasCliente({ puede, ocultos: estado.me.config?.modulos_ocultos, d });
    const barra = h('div', { class: 'pestanas pestanas-ficha', role: 'tablist', 'aria-label': 'Secciones del cliente' }); const panel = h('div', { role: 'tabpanel', class: 'ficha-panel' });

    const campo = (rotulo, clave, o = {}) => dato({ rotulo, valor: c[clave], editable, mensaje: (e) => ERR[e.datos?.error],
      guardar: async (v) => { Object.assign(c, await api(`/api/clientes/${id}`, { metodo: 'PATCH', cuerpo: { [clave]: v } })); }, ...o });
    const fila = (k, v) => h('div', null, h('dt', null, k), h('dd', null, v ?? '—'));
    const editarTodo = () => cajon('Editar datos del cliente', (x) => { const caja = h('div', null, cargando()); crm.formCliente(d, x, navegar).then((f) => vaciar(caja).append(f)); return caja; });
    const notas = () => h('div', { class: 'tarjeta' }, h('h2', null, 'Notas'), campo('Notas', 'notas', { tipo: 'parrafo', bloque: true, sinDato: 'Sin notas.' }));
    const claves = () => [campo('Teléfono', 'telefono', { max: 40, entrada: 'tel' }), campo('Mail', 'email_general', { max: 160, entrada: 'email' })];

    const vistas = {
      resumen: async () => h('div', null, await pcl.panel(id),
        h('div', { class: 'rejilla dos-iguales' },
          h('div', { class: 'tarjeta' }, h('h2', null, 'Datos'), h('dl', { class: 'datos una', style: 'margin:0' },
            fila('Responsable', d.responsable ? d.responsable.nombre : chip('Sin asignar', 'aviso')), fila('CUIT', c.cuit), claves(), fila('Domicilio fiscal', [c.domicilio_fiscal, c.localidad_fiscal].filter(Boolean).join(', ') || null)),
          h('a', { class: 'btn-texto', href: `#/clientes/${id}/datos`, style: 'display:inline-block;margin-top:10px' }, 'Ver todos los datos')),
          notas())),
      datos: () => h('div', null, h('div', { class: 'tarjeta' }, h('h2', null, 'Datos'), h('dl', { class: 'datos', style: 'margin:0' },
        campo('Razón social', 'razon_social', { requerido: true, max: 160, alCambiar: navegar }), campo('Nombre comercial', 'nombre_comercial', { max: 160, alCambiar: navegar }),
        campo('CUIT', 'cuit', { max: 13 }), campo('Condición IVA', 'condicion_iva', { tipo: 'opciones', opciones: IVA, requerido: true }),
        ...claves(), campo('Sitio web', 'sitio_web', { max: 160 }), campo('Empleados', 'cantidad_empleados', { tipo: 'numero', min: 0 }),
        campo('Domicilio fiscal', 'domicilio_fiscal', { max: 200 }), campo('Localidad', 'localidad_fiscal', { max: 100 }), campo('Provincia', 'provincia', { max: 60 }),
        campo('Tamaño', 'tamano', { tipo: 'opciones', opciones: ['Micro', 'Pequeña', 'Mediana', 'Grande'].map((x) => [x, x]) }),
        fila('Rubro', [c.rubro_nombre, c.subrubro_nombre].filter(Boolean).join(' › ') || null), campo('Origen', 'origen', { max: 60 }), campo('Código corto', 'codigo_corto', { max: 4 }),
        fila('Responsable', d.responsable ? d.responsable.nombre : chip('Sin asignar', 'aviso')), fila('Alta', fecha(c.fecha_alta)), fila('Estado', chipEstado(c.estado)),
        c.estado === 'inactivo' && fila('Baja', [c.fecha_baja ? fecha(c.fecha_baja) : null, c.motivo_baja].filter(Boolean).join(' · ') || null)),
      editable && h('button', { class: 'btn btn-chico', type: 'button', style: 'margin-top:14px', onclick: editarTodo }, 'Cambiar rubro, estado o todo junto')), notas()),
      contratos: () => h('div', null, puede('contratos.editar') && h('div', { class: 'acciones', style: 'margin-bottom:12px' }, h('a', { class: 'btn btn-principal', href: `#/contratos/nuevo/${id}` }, '+ Nuevo contrato')),
        d.contratos.length ? d.contratos.map((x) => h('div', null, tarjetaContrato(x), h('a', { class: 'apoyo', href: `#/contratos/${x.id}` }, 'Abrir el contrato'))) : h('div', { class: 'tarjeta vacio' }, h('b', null, 'Sin contratos'), 'Este cliente todavía no tiene contratos.')),
      facturas: async () => { const caja = h('div'); await tablaFacturas(caja, Number(id)); return caja; },
      equipos: () => eqn.pestanaEquipos(id),
      servicio: async () => { const caja = h('div'); await tablaTickets(caja, Number(id)); return caja; },
      monitoreo: async () => {
        // El estado de hoy primero; después, cómo se llegó hasta acá.
        const conHistoria = puede('contadores.ver') && !estado.me.config?.modulos_ocultos?.includes('contadores');
        const [hoy, historia] = await Promise.all([mon.panelCliente(Number(id)), conHistoria ? evo.panelCliente(Number(id)) : null]);
        return h('div', null, hoy, historia);
      },
      negocio: async () => { const caja = h('div'); await cob.negocioCliente(caja, id); return caja; },
      costos: () => cst.pestanaCostos(id),
      documentos: () => h('div', null, d.contratos && docs.panel({ clienteId: id }), puede('insumos.ver') && rem.panelCliente(id)),
      contactos: () => crm.pestanaContactos(d, navegar),
      sedes: () => crm.pestanaSedes(d, navegar),
      portal: () => portalAdm.panel(id),
      seguimiento: () => crm.pestanaSeguimiento(d),
      cartera: () => cartera(id),
    };

    let pedido = 0;
    async function mostrar(clave, primera = false) {
      const yo = pedido += 1; const p = pestanaDe(pestanas, clave); const parte = p.partes.find((x) => x.clave === clave) ?? p.partes[0];
      [...barra.children].forEach((b, i) => { const si = pestanas[i] === p; b.classList.toggle('activa', si); b.setAttribute('aria-selected', String(si)); });
      panel.setAttribute('aria-busy', 'true');
      let nodo;
      try { nodo = await vistas[parte.clave](); } catch (e) { if (e.message === 'sesion') return; nodo = falla('No se pudo cargar esta parte de la ficha.'); }
      if (yo !== pedido) return; // mientras cargaba se tocó otra pestaña
      const partes = p.partes.length > 1 && h('div', { class: 'seg-chico partes', role: 'group', 'aria-label': p.texto }, p.partes.map((x) => h('button', { type: 'button', 'aria-pressed': String(x === parte), onclick: () => ir(x.clave) }, x.texto)));
      const poner = () => { agregar(vaciar(panel), [partes, nodo]); panel.removeAttribute('aria-busy'); };
      if (primera) poner(); else transicion(poner, 'pestana');
      const activa = barra.querySelector('.activa'); if (activa && barra.isConnected) barra.scrollTo({ left: activa.offsetLeft - barra.offsetLeft - 40 });
    }
    // La parte queda en la dirección: volver, guardar o compartir el enlace no la pierde.
    const ir = (clave) => { history.replaceState(null, '', `#/clientes/${id}${clave === 'resumen' ? '' : `/${clave}`}`); return mostrar(clave); };
    pestanas.forEach((p) => barra.append(h('button', { type: 'button', role: 'tab', onclick: () => ir(p.partes[0].clave) }, p.texto)));

    destino.append(h('a', { href: '#/clientes', class: 'apoyo' }, '← Clientes'),
      encabezado(c.nombre_comercial || c.razon_social, c.nombre_comercial && c.nombre_comercial !== c.razon_social ? c.razon_social : null, h('div', { style: 'display:flex;gap:12px;align-items:center;flex-wrap:wrap' }, chipEstado(c.estado),
        pcl.botonExcel(id), puede('tickets.crear') && h('a', { class: 'btn', href: `#/tickets/nuevo/${id}` }, '+ Ticket'))), barra, panel);
    await mostrar(inicial ?? 'resumen', true);
  }

  async function cartera(id) {
    const [r, eq] = await Promise.all([api(`/api/cartera/${id}/historial`).catch(() => null), puede('cartera.asignar') ? api('/api/equipo-comercial').catch(() => ({ items: [] })) : { items: [] }]);
    const actual = r?.historial?.find((x) => !x.hasta);
    const asignar = puede('cartera.asignar') && (() => {
      const sel = h('select', { id: 'cart-resp', 'aria-label': 'Responsable' }, h('option', { value: '' }, 'Elegí una persona'), ...eq.items.filter((u) => u.id !== actual?.usuario_id).map((u) => h('option', { value: u.id }, u.nombre)));
      const motivo = h('input', { id: 'cart-mot', type: 'text', maxlength: '255', placeholder: 'Opcional', 'aria-label': 'Motivo' });
      const msg = h('div', { class: 'error oculto', role: 'alert' }); const ok = h('button', { class: 'btn btn-principal', type: 'button' }, actual ? 'Reasignar' : 'Asignar');
      ok.addEventListener('click', async () => {
        msg.classList.add('oculto'); if (!sel.value) { msg.textContent = 'Elegí a quién asignar la cuenta.'; msg.classList.remove('oculto'); return; }
        ok.disabled = true;
        try { await api('/api/cartera/asignar', { metodo: 'POST', cuerpo: { cliente_id: Number(id), usuario_id: Number(sel.value), motivo: motivo.value.trim() || undefined } }); aviso('Responsable actualizado'); navegar(); }
        catch (e) { if (e.message === 'sesion') return; msg.textContent = { destino_invalido: 'Esa persona no puede tener cuentas a cargo.', sin_permiso: 'No podés asignar a esa persona.', ya_asignada: 'Esa persona ya es la responsable.' }[e.datos?.error] ?? 'No se pudo asignar.'; msg.classList.remove('oculto'); ok.disabled = false; }
      });
      return h('div', { class: 'tarjeta' }, h('h2', null, actual ? 'Cambiar responsable' : 'Asignar responsable'),
        h('p', { class: 'apoyo' }, actual ? `Hoy la lleva ${actual.usuario}. El cambio queda en el historial.` : 'Esta cuenta no tiene responsable. Elegí quién la lleva.'),
        eq.items.length ? h('div', { class: 'dos-col' }, h('div', { class: 'campo' }, h('label', { for: 'cart-resp' }, 'Responsable'), sel), h('div', { class: 'campo' }, h('label', { for: 'cart-mot' }, 'Motivo'), motivo)) : h('p', { class: 'apoyo' }, 'Todavía no hay personas del área Comercial cargadas. Creá el usuario en Usuarios y asignale el área Comercial.'),
        msg, eq.items.length ? h('div', { class: 'acciones' }, ok) : null);
    })();
    return h('div', null, asignar, h('div', { class: 'tarjeta' }, h('h2', null, 'Historial de responsables'),
      r?.historial?.length ? r.historial.map((x) => h('div', { class: `linea ${x.hasta ? '' : 'vigente'}` }, h('b', null, x.usuario),
        h('div', { class: 'apoyo' }, `${fecha(x.desde)} → ${x.hasta ? fecha(x.hasta) : 'hoy'}`), x.motivo && h('div', { class: 'apoyo' }, x.motivo)))
        : h('p', { class: 'apoyo' }, 'Esta cuenta todavía no tuvo responsable asignado.')));
  }

  return { vistaCliente };
}
