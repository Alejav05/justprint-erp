import { ultimaCotizacion } from '../lib/cotizacion.js';
import { stockDe } from './insumos.js';
import { aSql } from '../lib/sla.js';
import { hoy } from '../lib/fechas.js';
import { abonosUsd } from '../lib/abonos.js';
import { cierreDelMes } from '../lib/cierre.js';
import { liquidar } from '../lib/liquidacion.js';
import { estadoAjustes } from '../lib/ajuste_contrato.js';
import { aplicaEnvio } from '../lib/aviso_factura.js';
import { cobranza, impresion, porVencer as vencimientos, resultado, servicio, sumarMeses, ventas } from '../lib/direccion.js';
import { ETAPAS_LEAD } from '../lib/catalogo.js';
import { movimientosDe, planesDe, residualDe } from '../lib/amortizacion.js';
import { nombreTipo } from './costos.js';
import { evolucionDeClientes } from './evolucion.js';
import { kpiSla, estadoSla, mesBA } from '../lib/servicio.js';
import { cargarFeriados, deSql, horasHabiles } from '../lib/sla.js';
import { usuariosVisibles } from '../lib/contexto.js';
import { requerirPermiso, requerirSesion } from '../plugins/auth.js';

const redondear = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Últimos `n` períodos AAAA-MM terminando en el de `hasta`. */
function ultimosPeriodos(hasta, n) {
  let [a, m] = hasta.slice(0, 7).split('-').map(Number);
  const lista = [];
  for (let i = 0; i < n; i += 1) {
    lista.unshift(`${a}-${String(m).padStart(2, '0')}`);
    m -= 1;
    if (m === 0) { m = 12; a -= 1; }
  }
  return lista;
}

export default async function rutasTableros(app, { db }) {
  const pre = [requerirSesion(db), requerirPermiso('tableros.direccion')];

  /**
   * Tablero de Dirección. Todo en USD de referencia (neto, sin IVA). Facturado y cobrado van separados, y lo que se
   * cobra sin comprobante fiscal se muestra aparte: no cuenta como facturado.
   */
  app.get('/api/tableros/direccion', { preHandler: pre }, async (req) => {
    const h = hoy();
    // 'facturan' (por defecto): solo cuentas que se facturan y cobran. 'todos': suma también las cuentas sin comprobante.
    const todos = req.query?.alcance === 'todos';
    const periodos = ultimosPeriodos(h, 12);

    const porEstado = await db('clientes').whereNull('deleted_at').groupBy('estado').select('estado').count({ n: '*' });
    const clientes = Object.fromEntries(porEstado.map((f) => [f.estado, Number(f.n)]));

    const facturas = await db('facturas').whereNull('facturas.deleted_at').where('facturas.estado', '!=', 'anulada')
      .leftJoin('contratos as ct', 'ct.id', 'facturas.contrato_id')
      .select('facturas.id', 'facturas.cliente_id', 'facturas.contrato_id', 'facturas.periodo', 'facturas.estado', 'facturas.total', 'facturas.neto_usd', 'facturas.entidad_facturante_id', 'facturas.fecha_emision', 'facturas.vencimiento', 'facturas.plazo_pago_dias', 'ct.plazo_pago_dias as plazo_contrato');
    const aplicado = new Map();
    for (const a of await db('cobro_aplicaciones').select('factura_id').sum({ s: 'importe' }).groupBy('factura_id')) {
      aplicado.set(a.factura_id, Number(a.s));
    }
    const clase = (f) => (f.estado === 'borrador' ? 'borrador' : f.entidad_facturante_id || todos ? 'fiscal' : 'interno');
    const usdCobrado = (f) => (Number(f.total) > 0 ? (Math.min(aplicado.get(f.id) ?? 0, Number(f.total)) / Number(f.total)) * Number(f.neto_usd ?? 0) : 0);

    const serie = Object.fromEntries(periodos.map((p) => [p, { periodo: p, facturado: 0, cobrado: 0, sin_comprobante: 0 }]));
    let porCobrar = 0; let porCobrarN = 0; let borradores = 0; let borradoresN = 0;
    const porCliente = new Map(); const abiertasF = [];
    for (const f of facturas) {
      const c = clase(f);
      const usd = Number(f.neto_usd ?? 0);
      if (c === 'borrador') { borradores += usd; borradoresN += 1; continue; }
      if (serie[f.periodo]) {
        if (c === 'fiscal') { serie[f.periodo].facturado += usd; serie[f.periodo].cobrado += usdCobrado(f); } else serie[f.periodo].sin_comprobante += usd;
      }
      if (c === 'fiscal' && f.estado !== 'cobrada') { porCobrar += usd - usdCobrado(f); porCobrarN += 1; abiertasF.push(f); }
      if (c !== 'interno' && periodos.includes(f.periodo)) porCliente.set(f.cliente_id, (porCliente.get(f.cliente_id) ?? 0) + usd);
    }
    const nombres = Object.fromEntries((await db('clientes').select('id', 'razon_social', 'nombre_comercial')).map((c) => [c.id, c.nombre_comercial || c.razon_social]));
    const topClientes = [...porCliente.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([id, usd]) => ({ cliente_id: id, cliente: nombres[id], usd: redondear(usd) }));

    const abonos = await abonosUsd(db);
    // "Clientes por abono" mira solo clientes activos: uno dado de baja puede conservar su contrato vigente y no por eso suma.
    const activos = new Set((await db('clientes').whereNull('deleted_at').where({ estado: 'activo' }).select('id')).map((c) => c.id));
    const deActivos = Object.entries(abonos.porCliente).filter(([id]) => activos.has(Number(id)));
    const sumaActivos = (campo) => deActivos.reduce((s, [, a]) => s + a[campo], 0);

    const tickets = await db('tickets').whereNull('tickets.deleted_at').whereNotIn('tickets.estado', ['resuelto', 'cerrado'])
      .join('clientes', 'clientes.id', 'tickets.cliente_id')
      .leftJoin('usuarios as u', 'u.id', 'tickets.asignado_a')
      .select('tickets.*', 'clientes.razon_social as cliente', 'clientes.nombre_comercial', 'u.nombre as tecnico')
      .orderBy('tickets.abierto_en', 'asc');
    const cerrados30 = await db('tickets').whereNull('deleted_at').whereIn('estado', ['resuelto', 'cerrado'])
      .where('cerrado_en', '>=', new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 19).replace('T', ' ')).count({ n: '*' }).first();

    const equiposPorEstado = Object.fromEntries((await db('equipos').whereNull('deleted_at').groupBy('estado').select('estado').count({ n: '*' })).map((f) => [f.estado, Number(f.n)]));
    const stock = await stockDe(db);
    const catalogo = await db('insumos').whereNull('deleted_at').select('id', 'stock_minimo');
    const agotados = catalogo.filter((i) => (stock.get(i.id) ?? 0) <= 0).length;
    const bajos = catalogo.filter((i) => (stock.get(i.id) ?? 0) > 0 && (stock.get(i.id) ?? 0) < i.stock_minimo).length;

    // Los bloques que piden otro permiso salen solo si la persona lo tiene (un rol propio puede ver el tablero sin ver costos, por ejemplo).
    const tiene = (p) => req.ctx.permisos.has(p); const nombre = (id) => nombres[id] ?? 'Sin nombre'; const desdeSerie = `${periodos[0]}-01`;
    const [mesPrevio] = ultimosPeriodos(h, 2); const feriados = await cargarFeriados(db); const ahora = Date.now();
    const [cierre, costos, sinCosto, aplicaciones, historicos, evolucion, leads, contratos] = await Promise.all([
      tiene('facturas.emitir') ? cierreDelMes(db, mesPrevio, { hoy: h, liquidar, estadoAjustes, aplicaEnvio }) : null,
      tiene('costos.ver') ? db('costos').whereNull('deleted_at').where('fecha', '>=', desdeSerie).select('fecha', 'tipo', 'importe_usd', 'cliente_id', 'origen') : null,
      tiene('costos.ver') ? db('equipos').whereNull('deleted_at').whereNot('estado', 'baja').whereNull('costo_usd').where((w) => w.whereNull('costo_adquisicion').orWhere('costo_adquisicion', '<=', 0)).count({ n: '*' }).first() : null,
      db('cobro_aplicaciones as a').join('cobros as c', 'c.id', 'a.cobro_id').join('facturas as f', 'f.id', 'a.factura_id').whereNull('c.deleted_at').where('c.fecha_cobro', '>=', desdeSerie).modify((q) => { if (!todos) q.whereNotNull('f.entidad_facturante_id'); })
        .select('c.fecha_cobro', 'a.importe', 'f.total', 'f.neto_usd'),
      db('tickets').whereNull('deleted_at').where((w) => w.where('abierto_en', '>=', aSql(Date.parse(`${desdeSerie}T03:00:00Z`))).orWhere('resuelto_en', '>=', aSql(Date.parse(`${desdeSerie}T03:00:00Z`)))).select('abierto_en', 'resuelto_en', 'sla_medible', 'sla_cumplido'),
      tiene('contadores.ver') ? evolucionDeClientes(db, null) : null,
      tiene('leads.ver') ? db('leads').leftJoin('usuarios as u', 'u.id', 'leads.responsable_id').whereNull('leads.deleted_at').whereNotIn('leads.etapa', ['ganado', 'perdido']).select('leads.*', 'u.nombre as responsable') : null,
      db('contratos').whereNull('deleted_at').where('estado', 'vigente').select('id', 'cliente_id', 'nombre', 'fecha_inicio', 'duracion_meses')]);
    const planes = costos ? await planesDe(db) : []; const cuentas = { periodos, facturas, nombre, tipo: nombreTipo };
    const marcas = await db('equipos as e').join('modelos_equipo as m', 'm.id', 'e.modelo_id').whereNull('e.deleted_at').where('e.estado', 'instalado').groupBy('m.marca').select('m.marca').count({ n: '*' });
    const abonoDe = (id) => { const a = abonos.porCliente[id]; return a ? a.abono + (todos ? a.noFacturable : 0) : 0; };

    const enUsd = (n) => `USD ${n.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`; const alertas = [];
    if (borradoresN) alertas.push({ nivel: 'aviso', texto: `${borradoresN} factura${borradoresN > 1 ? 's' : ''} en borrador sin emitir (${enUsd(borradores)})`, destino: '#/facturacion' });
    if (porCobrarN) alertas.push({ nivel: 'aviso', texto: `${porCobrarN} factura${porCobrarN > 1 ? 's' : ''} emitida${porCobrarN > 1 ? 's' : ''} por cobrar (${enUsd(porCobrar)})`, destino: '#/cobranzas' });
    if (tickets.length) alertas.push({ nivel: tickets.some((t) => t.prioridad === 'urgente') ? 'malo' : 'info', texto: `${tickets.length} ticket${tickets.length > 1 ? 's' : ''} abierto${tickets.length > 1 ? 's' : ''}`, destino: '#/tickets' });
    if (bajos) alertas.push({ nivel: 'aviso', texto: `${bajos} insumo${bajos > 1 ? 's' : ''} por debajo del stock mínimo`, destino: '#/insumos' });
    if (agotados) alertas.push({ nivel: 'aviso', texto: `${agotados} insumo${agotados > 1 ? 's' : ''} sin stock`, destino: '#/insumos' });

    return {
      moneda: 'USD', neto: true, periodo_actual: h.slice(0, 7),
      clientes: { activo: clientes.activo ?? 0, prospecto: clientes.prospecto ?? 0, inactivo: clientes.inactivo ?? 0 },
      contratos_vigentes: sumaActivos('contratos'),
      alcance: todos ? 'todos' : 'facturan',
      abono_mensual: redondear(sumaActivos('abono') + (todos ? sumaActivos('noFacturable') : 0)), abono_no_facturable: todos ? 0 : redondear(sumaActivos('noFacturable')),
      por_cobrar: { usd: redondear(porCobrar), facturas: porCobrarN },
      borradores: { usd: redondear(borradores), facturas: borradoresN },
      serie: periodos.map((p) => ({ ...serie[p], facturado: redondear(serie[p].facturado), cobrado: redondear(serie[p].cobrado), sin_comprobante: redondear(serie[p].sin_comprobante) })),
      top_clientes: topClientes,
      tickets: { abiertos: tickets.length, cerrados_30_dias: Number(cerrados30.n), lista: tickets.slice(0, 5).map((t) => ({ id: t.id, numero: t.numero, asunto: t.asunto, estado: t.estado, prioridad: t.prioridad, abierto_en: t.abierto_en, cliente: t.cliente })) },
      sla: await kpiSla(db),
      cotizacion: await ultimaCotizacion(db),
      equipos: { instalado: equiposPorEstado.instalado ?? 0, deposito: equiposPorEstado.deposito ?? 0, reparacion: equiposPorEstado.reparacion ?? 0, marcas: marcas.map((m) => ({ marca: m.marca, n: Number(m.n) })).sort((a, b) => b.n - a.n) },
      abonos: deActivos.map(([id]) => ({ cliente_id: Number(id), cliente: nombre(id), usd: redondear(abonoDe(id)) })).filter((x) => x.usd > 0).sort((a, b) => b.usd - a.usd),
      por_vencer: vencimientos(contratos, sumarMeses(h, 6)).slice(0, 8).map((c) => ({ id: c.id, cliente: nombre(c.cliente_id), contrato: c.nombre, vence: c.vence, usd: redondear(abonoDe(c.cliente_id)) })),
      cierre: cierre && { periodo: cierre.periodo, siguiente: cierre.siguiente, contratos: cierre.resumen.contratos, pasos: Object.fromEntries(Object.entries(cierre.pasos).map(([k, p]) => [k, { hechos: p.hechos, total: p.total, faltan: p.items.length, estado: p.estado }])) },
      // Las dos vistas: Contable (la cuota de cada equipo) y Negocio (el equipo entero cuando entra).
      resultado: costos && { ...resultado({ ...cuentas, costos }), negocio: resultado({ ...cuentas, costos: [...costos.filter((k) => k.origen !== 'amortizacion'), ...planes.flatMap((p) => movimientosDe(p, { pases: true })).map((m) => ({ ...m, tipo: 'equipo' }))] }),
        residual: redondear(planes.reduce((t, p) => t + residualDe(p), 0)), equipos_residual: planes.filter((p) => residualDe(p) > 0).length, equipos_sin_costo: Number(sinCosto.n) },
      cobranza: cobranza({ periodos, facturas: abiertasF, saldoUsd: (f) => Number(f.neto_usd ?? 0) - usdCobrado(f), aplicaciones, hoy: h, nombre }),
      servicio: servicio({ periodos, tickets: historicos, abiertos: tickets, vencido: (t) => Boolean(estadoSla(t, feriados, ahora)?.vencido), mes: (x) => mesBA(deSql(x)) }),
      impresion: evolucion && impresion({ ...evolucion.total, clientes: evolucion.clientes }),
      ventas: leads && ventas({ etapas: ETAPAS_LEAD, leads, hoy: h }),
      alertas,
    };
  });

  /**
   * Tablero de Servicio. Dirección y la cabeza técnica ven al equipo; el técnico solo se ve a sí mismo.
   * Los tiempos son horas hábiles y los tickets migrados (sin tiempos reales) no cuentan.
   */
  app.get('/api/tableros/servicio', { preHandler: [requerirSesion(db), requerirPermiso('tableros.servicio')] }, async (req) => {
    const visibles = await usuariosVisibles(db, req.ctx);
    const feriados = await cargarFeriados(db);
    const ahora = Date.now();
    const q = db('tickets').whereNull('tickets.deleted_at');
    if (visibles) q.whereIn('tickets.asignado_a', visibles);
    const todos = await q.select('tickets.*');
    const abiertos = todos.filter((t) => ['abierto', 'asignado', 'en_curso', 'esperando_cliente'].includes(t.estado));
    const conSla = abiertos.map((t) => ({ t, sla: estadoSla(t, feriados, ahora) }));
    const vencidos = conSla.filter((x) => x.sla?.vencido).length;
    const sinAsignar = (visibles ? [] : abiertos.filter((t) => !t.asignado_a)).length;
    const edad = abiertos.map((t) => horasHabiles(deSql(t.abierto_en), ahora, feriados));
    const equipo = await db('usuarios').join('usuario_area', 'usuario_area.usuario_id', 'usuarios.id').join('areas', 'areas.id', 'usuario_area.area_id')
      .where({ 'areas.nombre': 'Técnica', 'usuarios.activo': true }).whereNull('usuarios.deleted_at').select('usuarios.id', 'usuarios.nombre');
    const tecnicos = [];
    for (const u of equipo.filter((x) => !visibles || visibles.includes(x.id))) {
      const k = await kpiSla(db, { tecnicos: [u.id], ahora });
      const propios = abiertos.filter((t) => t.asignado_a === u.id);
      tecnicos.push({
        id: u.id, nombre: u.nombre, abiertos: propios.length,
        vencidos: propios.filter((t) => estadoSla(t, feriados, ahora)?.vencido).length,
        resueltos_mes: k.actual.n, horas_medias: k.actual.horas_medias, pct_sla: k.actual.pct_sla, muestra_chica: k.actual.muestra_chica,
      });
    }
    const hace30 = aSql(ahora - 30 * 86400000);
    const reincidentes = await db('tickets').join('equipos', 'equipos.id', 'tickets.equipo_id').join('modelos_equipo', 'modelos_equipo.id', 'equipos.modelo_id')
      .whereNull('tickets.deleted_at').where('tickets.abierto_en', '>=', hace30).groupBy('equipos.id', 'equipos.numero_serie', 'modelos_equipo.modelo')
      .havingRaw('count(*) >= 2').select('equipos.id', 'equipos.numero_serie', 'modelos_equipo.modelo').count({ tickets: '*' });
    return {
      unidad: 'horas hábiles',
      sla: await kpiSla(db, { tecnicos: visibles, ahora }),
      abiertos: abiertos.length, vencidos, sin_asignar: sinAsignar,
      antiguedad_media_horas: edad.length ? Math.round((edad.reduce((a, b) => a + b, 0) / edad.length) * 10) / 10 : null,
      por_prioridad: Object.fromEntries(['urgente', 'alta', 'normal', 'baja'].map((p) => [p, abiertos.filter((t) => t.prioridad === p).length])),
      tecnicos: req.ctx.permisos.has('tickets.asignar') || !visibles || visibles.length > 1 ? tecnicos : tecnicos.filter((x) => x.id === req.ctx.id),
      reincidencia: reincidentes.map((r) => ({ ...r, tickets: Number(r.tickets) })),
    };
  });
}
