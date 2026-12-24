// Lo que une a los equipos con el negocio del cliente: el costo del equipo y la pestaña "Equipos" del cliente con su evolutivo de contadores.
import { z } from 'zod';
import { auditar } from '../lib/audit.js';
import { clientesVisibles } from '../lib/contexto.js';
import { consumoPeriodo, periodoDeLectura } from '../lib/contadores.js';
import { costoUsdDe, planesDe, recalcularEquipo, residualDe, vidaUtilDe } from '../lib/amortizacion.js';
import { aUsd } from '../lib/costos.js';
import { aDia, hoy } from '../lib/fechas.js';
import { requerirPermiso, requerirSesion } from '../plugins/auth.js';

const error = (reply, code, e, extra = {}) => reply.code(code).send({ error: e, ...extra });
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
/** Las columnas de la venta de un equipo, con su valor en USD del día de la baja. Devuelve null si falta la cotización. */
export async function ventaDe(db, { importe, moneda }, fecha) {
  if (importe == null) return { venta_importe: null, venta_moneda: null, venta_usd: null };
  const conv = await aUsd(db, importe, moneda, fecha ?? hoy()); return conv && { venta_importe: importe, venta_moneda: moneda, venta_usd: conv.usd };
}
const mesDe = (iso) => String(iso).slice(0, 7);
const siguiente = (p) => { const [a, m] = p.split('-').map(Number); return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`; };
const anteriorN = (p, n) => { const [a, m] = p.split('-').map(Number); const t = a * 12 + (m - 1) - n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };

export default async function rutasEquiposNegocio(app, { db }) {
  const auth = requerirSesion(db);
  const verEquipos = [auth, requerirPermiso('equipos.ver')];
  const cargaCosto = [auth, requerirPermiso('equipos.ver'), requerirPermiso('costos.cargar')];

  /** Costo de adquisición del equipo (dato interno: solo lo ve quien tiene permiso de costos). Al guardarlo se fija el costo en USD y la vida útil, y se recalcula la amortización. */
  app.patch('/api/equipos/:id/costo', { preHandler: cargaCosto }, async (req, reply) => {
    const d = z.object({ costo_adquisicion: z.number().min(0).max(1e9).nullable(), costo_accesorios: z.number().min(0).max(1e9).nullable().optional(), moneda: z.enum(['USD', 'ARS']).default('USD'), fecha_adquisicion: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      vida_util_meses: z.number().int().min(1).max(120).optional() }).parse(req.body);
    const e = await db('equipos').where({ id: Number(req.params.id) }).whereNull('deleted_at').first(); if (!e) return error(reply, 404, 'no_encontrado');
    const fecha = d.fecha_adquisicion !== undefined ? d.fecha_adquisicion : aDia(e.fecha_adquisicion);
    let costoUsd = null;
    const accesorios = d.costo_accesorios !== undefined ? d.costo_accesorios : (e.costo_accesorios == null ? null : Number(e.costo_accesorios));
    if (d.costo_adquisicion != null && d.costo_adquisicion > 0) {
      const conv = await aUsd(db, d.costo_adquisicion + (accesorios ?? 0), d.moneda, fecha ?? hoy()); if (!conv) return error(reply, 400, 'sin_cotizacion');
      costoUsd = conv.usd;
    }
    const cambios = { costo_adquisicion: d.costo_adquisicion, costo_accesorios: accesorios, moneda: d.moneda, costo_usd: costoUsd, vida_util_meses: d.vida_util_meses ?? e.vida_util_meses ?? vidaUtilDe({}), ...(d.fecha_adquisicion !== undefined ? { fecha_adquisicion: d.fecha_adquisicion } : {}) };
    await db.transaction(async (trx) => {
      await trx('equipos').where({ id: e.id }).update({ ...cambios, updated_by: req.ctx.id, updated_at: trx.fn.now() });
      await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'editar', 'equipos', e.id, { costo_adquisicion: e.costo_adquisicion, costo_accesorios: e.costo_accesorios, moneda: e.moneda, vida_util_meses: e.vida_util_meses }, cambios);
    });
    await recalcularEquipo(db, e.id);
    return { ok: true, costo_usd: costoUsd };
  });

  const conCosto = async (req, reply) => {
    const e = await db('equipos').where({ id: Number(req.params.id) }).whereNull('deleted_at').first(); if (!e) { error(reply, 404, 'no_encontrado'); return null; }
    if (!(await costoUsdDe(db, e))) { error(reply, 409, 'equipo_sin_costo'); return null; }
    return e;
  };

  /** Un accesorio que se suma después de la compra: se amortiza desde su mes por lo que queda de vida útil. */
  app.post('/api/equipos/:id/accesorios', { preHandler: cargaCosto }, async (req, reply) => {
    const d = z.object({ fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), concepto: z.string().trim().min(2).max(200), importe: z.number().positive().max(1e9), moneda: z.enum(['USD', 'ARS']).default('USD') }).parse(req.body);
    const e = await conCosto(req, reply); if (!e) return reply;
    if (d.fecha > hoy()) return error(reply, 400, 'fecha_futura');
    const conv = await aUsd(db, d.importe, d.moneda, d.fecha); if (!conv) return error(reply, 400, 'sin_cotizacion');
    const id = await db.transaction(async (trx) => {
      const [nuevo] = await trx('equipo_accesorios').insert({ equipo_id: e.id, ...d, importe_usd: conv.usd, created_by: req.ctx.id, updated_by: req.ctx.id });
      await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'editar', 'equipos', e.id, null, { accesorio: nuevo, ...d, importe_usd: conv.usd }); return nuevo;
    });
    await recalcularEquipo(db, e.id);
    return reply.code(201).send({ id });
  });

  /** Quitar un accesorio. Si venía de la lista de costos, ese costo vuelve a contar como antes. */
  app.delete('/api/equipos/:id/accesorios/:accesorioId', { preHandler: cargaCosto }, async (req, reply) => {
    const a = await db('equipo_accesorios').where({ id: Number(req.params.accesorioId), equipo_id: Number(req.params.id) }).whereNull('deleted_at').first(); if (!a) return error(reply, 404, 'no_encontrado');
    await db.transaction(async (trx) => {
      await trx('equipo_accesorios').where({ id: a.id }).update({ deleted_at: trx.fn.now(), updated_by: req.ctx.id });
      if (a.costo_id) await trx('costos').where({ id: a.costo_id }).update({ deleted_at: null, updated_by: req.ctx.id });
      await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'editar', 'equipos', a.equipo_id, { accesorio: a.id, concepto: a.concepto, importe_usd: a.importe_usd }, { accesorio: null, vuelve_costo: a.costo_id });
    });
    await recalcularEquipo(db, a.equipo_id);
    return { ok: true, vuelve_a_costos: !!a.costo_id };
  });

  /** Precio de venta de un equipo dado de baja (null lo quita). La diferencia con su costo residual es la ganancia o la pérdida. */
  app.patch('/api/equipos/:id/venta', { preHandler: cargaCosto }, async (req, reply) => {
    const d = z.object({ importe: z.number().min(0).max(1e9).nullable(), moneda: z.enum(['USD', 'ARS']).default('USD') }).parse(req.body);
    const e = await db('equipos').where({ id: Number(req.params.id) }).whereNull('deleted_at').first(); if (!e) return error(reply, 404, 'no_encontrado');
    if (e.estado !== 'baja') return error(reply, 409, 'no_esta_de_baja');
    const venta = await ventaDe(db, d, aDia(e.fecha_baja)); if (!venta) return error(reply, 400, 'sin_cotizacion');
    await db.transaction(async (trx) => {
      await trx('equipos').where({ id: e.id }).update({ ...venta, updated_by: req.ctx.id, updated_at: trx.fn.now() });
      await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'editar', 'equipos', e.id, { venta_importe: e.venta_importe, venta_moneda: e.venta_moneda }, venta);
    });
    await recalcularEquipo(db, e.id);
    return { ok: true, venta_usd: venta.venta_usd };
  });

  /** Costo del equipo, su amortización mes a mes (quién la cargó) y su costo residual. */
  app.get('/api/equipos/:id/costo', { preHandler: [auth, requerirPermiso('equipos.ver'), requerirPermiso('costos.ver')] }, async (req, reply) => {
    const e = await db('equipos').where({ id: Number(req.params.id) }).whereNull('deleted_at').first(); if (!e) return error(reply, 404, 'no_encontrado');
    const asigs = await db('asignaciones_equipo as a').join('contratos as c', 'c.id', 'a.contrato_id').join('clientes as cl', 'cl.id', 'c.cliente_id').where('a.equipo_id', e.id).orderBy('a.desde')
      .select('a.desde', 'a.hasta', 'c.nombre as contrato', 'cl.id as cliente_id', 'cl.razon_social', 'cl.nombre_comercial');
    const nombre = (x) => x.nombre_comercial || x.razon_social; const asig = asigs.find((a) => !a.hasta); const nombres = new Map(asigs.map((a) => [a.cliente_id, nombre(a)]));
    const [plan] = await planesDe(db, { ids: [e.id] }); const vida = vidaUtilDe(e); const filas = plan?.filas ?? [];
    const accesorios = (plan ? plan.accesorios : []).length ? await db('equipo_accesorios').where({ equipo_id: e.id }).whereNull('deleted_at').orderBy('fecha').orderBy('id') : [];
    const cargado = r2(filas.reduce((t, f) => t + f.importe, 0)); const meses = new Set(filas.map((f) => f.mes)); const actual = hoy().slice(0, 7);
    // Referencia: el costo residual del equipo cada vez que salió de un cliente (con ese valor entra al siguiente).
    const residualAl = (mes) => r2(plan.compras.reduce((t, c) => t + (c.mes <= mes && c.motivo !== 'venta' ? c.importe : 0), 0) - filas.reduce((t, f) => t + (f.mes <= mes ? f.importe : 0), 0));
    const porCliente = new Map();
    for (const f of filas) { const k = f.cliente_id ?? 0; const x = porCliente.get(k) ?? { cliente_id: f.cliente_id, cliente: f.cliente_id ? nombres.get(k) : 'Flota (sin cliente)', usd: 0, meses: 0 }; x.usd += f.importe; porCliente.set(k, x); }
    // Un mes compartido cuenta para quien más días lo tuvo, así los meses suman la vida útil.
    for (const mes of meses) { const del = filas.filter((f) => f.mes === mes); const mayor = del.reduce((m, f) => (Math.abs(f.importe) > Math.abs(m.importe) ? f : m)); porCliente.get(mayor.cliente_id ?? 0).meses += 1; }
    const importe = (x) => (x == null ? null : Number(x));
    return {
      costo_adquisicion: importe(e.costo_adquisicion), costo_accesorios: importe(e.costo_accesorios), moneda: e.moneda, fecha_adquisicion: aDia(e.fecha_adquisicion), costo_usd: plan?.costo ?? null, vida_util_meses: vida, inicio: plan?.inicio ?? null, estado: e.estado, fecha_baja: aDia(e.fecha_baja),
      accesorios: accesorios.map((a) => ({ id: a.id, fecha: aDia(a.fecha), concepto: a.concepto, importe: Number(a.importe), moneda: a.moneda, importe_usd: Number(a.importe_usd), de_costos: !!a.costo_id })),
      cuota: plan && e.estado !== 'baja' ? r2(filas.filter((f) => f.mes === actual).reduce((t, f) => t + f.importe, 0)) : 0,
      meses_amortizados: Math.min(vida, meses.size), amortizado: cargado, valor_en_libros: plan ? residualDe(plan) : null,
      retiros: plan ? asigs.filter((a) => a.hasta).map((a) => ({ cliente: nombre(a), fecha: aDia(a.hasta), valor_en_libros: residualAl(aDia(a.hasta).slice(0, 7)) })) : [],
      perdida_baja: plan?.perdida && plan.perdida.venta == null ? plan.perdida.importe : null,
      venta: e.venta_usd == null ? null : { importe: Number(e.venta_importe), moneda: e.venta_moneda, usd: Number(e.venta_usd), resultado: r2(-(plan?.perdida?.importe ?? 0)) },
      cliente_actual: asig ? { id: asig.cliente_id, nombre: nombre(asig), contrato: asig.contrato, desde: aDia(asig.desde) } : null,
      reparto: [...porCliente.values()].map((x) => ({ ...x, usd: r2(x.usd) })),
      meses: filas.map((f) => ({ mes: f.mes, usd: f.importe, cliente_id: f.cliente_id })),
    };
  });

  /**
   * Equipos de un cliente (hoy y los que pasaron) con el consumo mensual de cada uno, para agrupar por local, por contrato o en total.
   * El consumo de cada mes sale igual que en la liquidación: última lectura del mes menos la anterior dentro de la misma asignación.
   */
  app.get('/api/clientes/:id/equipos', { preHandler: verEquipos }, async (req, reply) => {
    const id = Number(req.params.id); const v = await clientesVisibles(db, req.ctx);
    if (v !== null && !v.includes(id)) return error(reply, 404, 'no_encontrado');
    if (!(await db('clientes').where({ id }).whereNull('deleted_at').first())) return error(reply, 404, 'no_encontrado');
    const filas = await db('asignaciones_equipo as a').join('contratos as c', 'c.id', 'a.contrato_id').join('equipos as e', 'e.id', 'a.equipo_id').join('modelos_equipo as m', 'm.id', 'e.modelo_id').leftJoin('sedes as s', 's.id', 'a.sede_id')
      .where('c.cliente_id', id).whereNull('c.deleted_at').orderBy('a.desde', 'desc')
      .select('a.id as asignacion_id', 'a.equipo_id', 'a.desde', 'a.hasta', 'a.contador_inicial_negro', 'a.contador_inicial_color', 'e.numero_serie', 'e.estado', 'm.marca', 'm.modelo', 'm.tipo',
        'c.id as contrato_id', 'c.nombre as contrato', 's.id as sede_id', 's.nombre as sede', 's.localidad');
    const ids = [...new Set(filas.map((f) => f.equipo_id))];
    const lects = ids.length ? await db('lecturas_contador').whereIn('equipo_id', ids).orderBy('fecha').orderBy('id') : [];
    const por = new Map(); for (const l of lects) { if (!por.has(l.equipo_id)) por.set(l.equipo_id, []); por.get(l.equipo_id).push({ ...l, fecha: aDia(l.fecha), per: periodoDeLectura(l) }); }
    const mesHoy = hoy().slice(0, 7); const piso = anteriorN(mesHoy, 23); // hasta 24 meses
    const equipos = filas.map((f) => {
      const ls = por.get(f.equipo_id) ?? []; const asig = { desde: aDia(f.desde), contador_inicial_negro: f.contador_inicial_negro, contador_inicial_color: f.contador_inicial_color, tipo: f.tipo };
      const fin = f.hasta ? mesDe(aDia(f.hasta)) : mesHoy; let p = mesDe(aDia(f.desde)); if (p < piso) p = piso;
      const serie = [];
      for (; p <= fin; p = siguiente(p)) { const k = consumoPeriodo(ls, p, asig); serie.push({ periodo: p, negro: k ? k.negro : null, color: k ? k.color : null }); }
      const ult = ls.filter((l) => l.fecha >= asig.desde && (!f.hasta || l.fecha <= aDia(f.hasta))).at(-1);
      return { asignacion_id: f.asignacion_id, equipo_id: f.equipo_id, numero_serie: f.numero_serie, marca: f.marca, modelo: f.modelo, tipo: f.tipo, estado: f.estado, vigente: !f.hasta, desde: asig.desde, hasta: aDia(f.hasta),
        contrato_id: f.contrato_id, contrato: f.contrato, sede_id: f.sede_id, sede: f.sede ?? 'Sin local', localidad: f.localidad ?? null, ultima_lectura: ult ? { fecha: ult.fecha, negro: ult.contador_negro, color: ult.contador_color } : null, serie };
    });
    return { equipos };
  });
}
