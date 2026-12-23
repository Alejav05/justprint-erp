// Configuración del sistema: valores, módulos visibles y permisos por rol. Solo para quien tiene sistema.configurar.
export function crearConfiguracion(U) {
  const { h, agregar, vaciar, api, chip, cargando, encabezado, estado, dato } = U;
  const GRUPOS = { clientes: 'Clientes y contactos', contratos: 'Contratos', finanzas: 'Finanzas y cobranzas', servicio: 'Servicio técnico', equipos: 'Equipos', insumos: 'Insumos', analitica: 'Tableros y reportes', sistema: 'Sistema' };
  const ROL = { direccion: 'Dirección', head_comercial: 'Head comercial', comercial: 'Comercial', head_atencion: 'Head atención', atencion: 'Atención', head_tecnico: 'Head técnico', tecnico: 'Técnico', facturacion: 'Facturación' };
  const rolNombre = (n) => ROL[n] ?? n.replaceAll('_', ' ');
  const ERR = { valor_invalido: 'Ese valor no es válido. Revisá el mínimo y el máximo.', rol_fijo: 'Dirección siempre tiene todo y no se edita.', permiso_desconocido: 'Ese permiso no existe.' };

  function aviso(t) {
    document.querySelector('.aviso-flotante')?.remove();
    const el = h('div', { class: 'aviso-flotante', role: 'status' }, t); document.body.append(el); setTimeout(() => el.remove(), 2600);
  }
  const msg = (e) => ERR[e.datos?.error] ?? 'No se pudo guardar. Probá de nuevo.';

  async function vistaConfiguracion(destino, tab = 'valores') {
    const pestanas = [['valores', 'Valores'], ['modulos', 'Módulos'], ['roles', 'Roles y permisos'], ['importar', 'Importar planilla']];
    const cuerpo = h('div');
    agregar(destino, [encabezado('Configuración', null),
    h('div', { class: 'pestanas' }, pestanas.map(([k, t]) => h('button', { type: 'button', class: k === tab ? 'activa' : '', onclick: () => { location.hash = `#/configuracion/${k}`; } }, t))), cuerpo]);
    if (tab === 'importar') return importar(cuerpo);
    const [cfg, perm] = await Promise.all([api('/api/admin/config'), tab === 'roles' ? api('/api/admin/permisos') : null]);
    if (tab === 'modulos') return modulos(cuerpo, cfg);
    if (tab === 'roles') return roles(cuerpo, perm);
    return valores(cuerpo, cfg);
  }

  function valores(dest, cfg) {
    const grupos = new Map();
    for (const i of cfg.items.filter((x) => x.tipo !== 'lista')) grupos.set(i.grupo, [...(grupos.get(i.grupo) ?? []), i]);
    dest.append(h('div', { class: 'rejilla dos-iguales sueltas' }, [...grupos].map(([g, items]) => h('div', { class: 'tarjeta' }, h('h2', null, g), items.map((i) => h('div', { class: 'ajuste-linea' },
      h('dl', { class: 'datos una', style: 'margin:0' }, dato({ rotulo: i.titulo, valor: i.valor, tipo: i.tipo === 'entero' ? 'numero' : 'texto', min: i.min, max: i.tipo === 'texto' && i.max ? String(i.max) : i.max, requerido: i.tipo === 'entero', mostrar: (v) => (v == null || v === '' ? null : i.unidad ? `${v} ${i.unidad}` : String(v)), mensaje: msg,
        guardar: async (v) => { await api(`/api/admin/config/${i.clave}`, { metodo: 'PUT', cuerpo: { valor: v ?? '' } }); if (i.clave === 'ipc.meses_ajuste') estado.me.config.ipc_meses = v; } })),
      h('p', { class: 'apoyo' }, i.ayuda)))))), h('p', { class: 'apoyo' }, 'Tocá un valor para cambiarlo. Los permisos están en Roles y permisos; los avisos, en Alertas.'));
  }

  function modulos(dest, cfg) {
    const it = cfg.items.find((x) => x.clave === 'modulos.ocultos'); let ocultos = [...it.valor];
    dest.append(h('div', { class: 'tarjeta' }, h('h2', null, 'Módulos visibles'), h('p', { class: 'apoyo', style: 'margin-top:-6px' }, 'Ocultar un módulo lo quita para todos, incluida Dirección. Los datos no se borran.'),
      h('div', { class: 'interruptores' }, cfg.modulos.map((m) => {
        const c = h('input', { type: 'checkbox', id: `m-${m.clave}`, checked: !ocultos.includes(m.clave) });
        c.addEventListener('change', async () => {
          const antes = [...ocultos]; ocultos = c.checked ? ocultos.filter((x) => x !== m.clave) : [...ocultos, m.clave];
          try { await api('/api/admin/config/modulos.ocultos', { metodo: 'PUT', cuerpo: { valor: ocultos } }); estado.me.config.modulos_ocultos = ocultos; aviso(c.checked ? `${m.nombre} visible` : `${m.nombre} oculto`); }
          catch { ocultos = antes; c.checked = !c.checked; aviso('No se pudo guardar'); }
        });
        return h('label', { class: 'interruptor', for: `m-${m.clave}` }, c, h('span', null, m.nombre));
      })),
      h('p', { class: 'apoyo' }, 'Configuración, Usuarios, Alertas y Auditoría no se pueden ocultar. El menú se actualiza al recargar la página.')));
  }

  function roles(dest, d) {
    const porModulo = new Map(); for (const p of d.permisos) porModulo.set(p.modulo, [...(porModulo.get(p.modulo) ?? []), p]);
    const guardar = async (rol, c, clave, alGuardar) => {
      const set = new Set(rol.permisos); if (c.checked) set.add(clave); else set.delete(clave);
      try { await api(`/api/admin/roles/${rol.id}/permisos`, { metodo: 'PUT', cuerpo: { permisos: [...set] } }); rol.permisos = [...set]; alGuardar(); aviso(`Guardado para ${rolNombre(rol.nombre)}`); }
      catch (e) { c.checked = !c.checked; aviso(msg(e)); }
    };
    const cuantos = (ps, r) => (r.fijo ? 'fijo' : `${ps.filter((p) => r.permisos.includes(p.clave)).length} de ${ps.length}`);
    dest.append(h('div', { class: 'tarjeta' }, h('p', { class: 'apoyo', style: 'margin:0 0 12px' }, 'Marcá qué puede hacer cada rol. Se guarda al instante y queda en Auditoría. Dirección siempre tiene todo. Lo que cada persona ve de clientes y tickets se define en Usuarios.'),
      [...porModulo].map(([mod, ps], i) => { const cuentas = d.roles.map((r) => h('div', { class: 'apoyo' }, cuantos(ps, r))); return h('details', { class: 'plegable renglon', open: i === 0 || undefined }, h('summary', null, GRUPOS[mod] ?? mod, ' ', h('span', { class: 'apoyo' }, `${ps.length} ${ps.length === 1 ? 'permiso' : 'permisos'}`)),
        h('div', { class: 'matriz-caja' }, h('table', { class: 'matriz' }, h('thead', null, h('tr', null, h('th', null, 'Permiso'), d.roles.map((r, k) => h('th', { class: 'celda-check' }, rolNombre(r.nombre), cuentas[k])))),
          h('tbody', null, ps.map((p) => h('tr', null, h('td', { class: 'perm-desc' }, p.descripcion, h('div', { class: 'apoyo' }, p.clave)),
            d.roles.map((r, k) => { const c = h('input', { type: 'checkbox', checked: r.fijo || r.permisos.includes(p.clave), disabled: r.fijo, 'aria-label': `${r.nombre}: ${p.descripcion}` }); if (!r.fijo) c.addEventListener('change', () => guardar(r, c, p.clave, () => { cuentas[k].textContent = cuantos(ps, r); })); return h('td', { class: 'celda-check' }, c); }))))))); })));
  }

  /** Carga inicial desde la planilla vieja: ensayo primero, después carga. Solo sobre una base sin clientes. */
  function importar(dest) {
    const ERR_IMP = { archivo_invalido: 'El archivo no parece una planilla .xlsx.' };
    const archivo = h('input', { type: 'file', accept: '.xlsx', id: 'archivo-planilla' });
    const informe = h('pre', { class: 'informe-importacion', style: 'white-space:pre-wrap;margin:12px 0 0' });
    const botonCargar = h('button', { type: 'button', class: 'btn btn-principal', hidden: true }, 'Cargar de verdad');
    const botonProbar = h('button', { type: 'button', class: 'btn' }, 'Probar sin guardar');
    const enviar = async (aplicar) => {
      const f = archivo.files[0]; if (!f) { aviso('Elegí primero el archivo .xlsx.'); return; }
      botonProbar.disabled = true; botonCargar.disabled = true; botonCargar.hidden = true;
      informe.textContent = aplicar ? 'Cargando… puede tardar un minuto.' : 'Revisando la planilla…';
      try {
        const r = await fetch(`/api/admin/importar${aplicar ? '?aplicar=1' : ''}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream' }, body: await f.arrayBuffer() });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) { informe.textContent = d.mensaje ?? ERR_IMP[d.error] ?? 'No se pudo importar.'; return; }
        informe.textContent = d.informe;
        if (!d.aplicado) botonCargar.hidden = false;
        else aviso('Importación aplicada');
      } catch { informe.textContent = 'No se pudo conectar. Probá de nuevo.'; }
      finally { botonProbar.disabled = false; botonCargar.disabled = false; }
    };
    botonProbar.addEventListener('click', () => enviar(false));
    botonCargar.addEventListener('click', () => { if (confirm('Esto carga todos los datos de la planilla en el sistema. Solo se puede hacer una vez. ¿Cargar?')) enviar(true); });
    dest.append(h('div', { class: 'tarjeta' },
      h('p', { class: 'apoyo', style: 'margin:0 0 12px' }, 'Carga inicial de clientes, contratos, equipos, facturas, cobros, insumos y remitos desde la planilla de Google Sheets descargada como .xlsx. Primero se hace una prueba que no guarda nada y muestra qué se cargaría y qué dudas quedan. Solo funciona mientras el sistema no tenga clientes.'),
      h('div', { class: 'acciones' }, archivo, botonProbar, botonCargar), informe));
  }

  return { vistaConfiguracion };
}
