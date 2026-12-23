// El menú: 9 entradas y, dentro de cada una, sus pantallas. Sin DOM, para poder probarlo.
export const GRUPOS = [
  { clave: 'inicio', texto: 'Inicio', pantallas: [
    { ruta: 'inicio', texto: 'Inicio' },
    { ruta: 'mi-dia', texto: 'Mi día', permiso: 'tickets.atender', si: (me) => me.areas.some((a) => a.area === 'Técnica' && a.funcion === 'lider') },
    { ruta: 'notificaciones', texto: 'Notificaciones' }] },
  { clave: 'clientes', texto: 'Clientes', pantallas: [
    { ruta: 'clientes', texto: 'Clientes', permiso: 'clientes.ver' },
    { ruta: 'contratos', texto: 'Contratos', permiso: 'contratos.ver' }] },
  { clave: 'servicio', texto: 'Servicio', pantallas: [
    { ruta: 'tickets', texto: 'Tickets', permiso: 'tickets.ver' },
    { ruta: 'conformidades', texto: 'Conformidades', permiso: 'encuestas.ver' },
    { ruta: 'remitos', texto: 'Remitos', permiso: 'insumos.ver', modulo: 'insumos' },
    { ruta: 'insumos', texto: 'Insumos', permiso: 'insumos.ver' },
    { ruta: 'servicio', texto: 'Tablero', permiso: 'tableros.servicio' }] },
  { clave: 'equipos', texto: 'Equipos', pantallas: [
    { ruta: 'equipos', texto: 'Equipos', permiso: 'equipos.ver' },
    { ruta: 'contadores', texto: 'Contadores', permiso: 'contadores.ver' }] },
  { clave: 'monitoreo', texto: 'Monitoreo', pantallas: [
    { ruta: 'monitoreo', texto: 'Estado de hoy', permiso: 'monitoreo.ver' },
    { ruta: 'evolucion', texto: 'Evolución', permiso: 'contadores.ver', modulo: 'contadores' },
    { ruta: 'contadores/otras', texto: 'Impresoras de otros', permiso: 'contadores.ver' },
    { ruta: 'contadores/agentes', texto: 'Toma automática', permiso: 'contadores.ver' }] },
  { clave: 'facturacion', texto: 'Facturación', pantallas: [
    { ruta: 'cierre', texto: 'Cierre de mes', permiso: 'facturas.emitir', modulo: 'facturacion' },
    { ruta: 'facturacion', texto: 'Facturación', permiso: 'importes.ver' },
    { ruta: 'cobranzas', texto: 'Cobranzas', alguno: ['cobranzas.gestionar', 'cobranzas.escaladas'] },
    { ruta: 'ajustes-ipc', texto: 'Ajustes por IPC', permiso: 'importes.ver', modulo: 'facturacion' }] },
  { clave: 'ventas', texto: 'Ventas', pantallas: [
    { ruta: 'hunting', texto: 'Hunting', permiso: 'leads.ver' },
    { ruta: 'cotizador', texto: 'Cotizador', permiso: 'contratos.ver' }] },
  { clave: 'reportes', texto: 'Reportes', pantallas: [
    { ruta: 'costos', texto: 'Costos', permiso: 'costos.ver' },
    { ruta: 'flota', texto: 'Flota', permiso: 'costos.ver', modulo: 'costos' }] },
  { clave: 'configuracion', texto: 'Configuración', pantallas: [
    { ruta: 'configuracion', texto: 'Sistema', permiso: 'sistema.configurar' },
    { ruta: 'usuarios', texto: 'Usuarios', permiso: 'usuarios.administrar' },
    { ruta: 'alertas', texto: 'Alertas', permiso: 'alertas.configurar' },
    { ruta: 'auditoria', texto: 'Auditoría', permiso: 'auditoria.ver' }] },
];

/** Lo que se puede cargar desde el botón Crear. */
export const CREAR = [
  { ruta: 'tickets/nuevo', texto: 'Ticket', icono: 'tickets', permiso: 'tickets.crear', modulo: 'tickets' },
  { ruta: 'remitos/nuevo', texto: 'Remito', icono: 'remitos', permiso: 'remitos.crear', modulo: 'insumos' },
  { ruta: 'clientes/nuevo', texto: 'Cliente', icono: 'clientes', permiso: 'clientes.editar', modulo: 'clientes' },
  { ruta: 'contratos/nuevo', texto: 'Contrato', icono: 'contratos', permiso: 'contratos.editar', modulo: 'contratos', si: (me) => me.permisos.includes('importes.ver') },
  { ruta: 'equipos/nuevo', texto: 'Equipo', icono: 'equipos', permiso: 'equipos.editar', modulo: 'equipos' },
  { ruta: 'facturacion/nueva', texto: 'Venta directa', icono: 'facturacion', permiso: 'facturas.emitir', modulo: 'facturacion' },
  { ruta: 'insumos/nuevo', texto: 'Insumo', icono: 'insumos', permiso: 'insumos.mover', modulo: 'insumos' },
];

const permitida = (me) => (p) => {
  if (me.config?.modulos_ocultos?.includes(p.modulo ?? p.ruta.split('/')[0])) return false;
  if (p.alguno ? !p.alguno.some((c) => me.permisos.includes(c)) : p.permiso && !me.permisos.includes(p.permiso)) return false;
  return p.si ? p.si(me) : true;
};

/** Entradas del menú con las pantallas que esa persona puede abrir. Las que quedan vacías no aparecen. */
export const menuDe = (me) => GRUPOS.map((g) => ({ ...g, pantallas: g.pantallas.filter(permitida(me)) })).filter((g) => g.pantallas.length);
export const crearDe = (me) => CREAR.filter(permitida(me));

/** En qué entrada y pantalla cae una dirección. Las más específicas (contadores/agentes) ganan. */
export function ubicar(ruta, param) {
  let general = null;
  for (const g of GRUPOS) for (const p of g.pantallas) {
    if (p.ruta === `${ruta}/${param}`) return { grupo: g.clave, pantalla: p.ruta };
    if (p.ruta === ruta) general = { grupo: g.clave, pantalla: p.ruta };
  }
  return general;
}

/** Las fichas y los formularios no llevan las pestañas de la sección: ocupan toda la pantalla. */
export const esFicha = (param) => /^(\d+|nuevo|nueva|factura|qr|etiquetas|escanear|entrega|cliente)$/.test(param ?? '');
