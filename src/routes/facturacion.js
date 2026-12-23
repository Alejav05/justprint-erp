import { createHash } from 'node:crypto';
import { z } from 'zod';
import { auditar } from '../lib/audit.js';
import { clientesVisibles } from '../lib/contexto.js';
import { aDia, hoy, json } from '../lib/fechas.js';
import { IVA, liquidar, redondear } from '../lib/liquidacion.js';
import { ultimaCotizacion } from '../lib/cotizacion.js';
import { cierreDelMes } from '../lib/cierre.js';
import { estadoAjustes } from '../lib/ajuste_contrato.js';
import { plazoDefecto, sumarDias } from '../lib/cobranzas.js';
import { aplicaEnvio, armarMensaje, avisarFactura, destinatariosFactura } from '../lib/aviso_factura.js';
import { canales } from '../lib/canales.js';
import { anexoFactura, nombreAnexo } from '../lib/anexo_factura.js';
import { requerirPermiso, requerirSesion } from '../plugins/auth.js';

const MAX_PDF = 10 * 1024 * 1024;
const error = (reply, code, e, extra = {}) => reply.code(code).send({ error: e, ...extra });
const periodoSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

const itemSchema = z.object({
  tipo: z.enum(['abono', 'excedente', 'equipo', 'insumo', 'servicio', 'otro']).default('otro'),
  descripcion: z.string().trim().min(2).max(200),
  cantidad: z.number().positive().max(100000).default(1),
  precio_unitario: z.number().min(0).max(1e9),
  bonificacion: z.boolean().default(false), // descuento: se guarda en negativo y queda marcado
  insumo_id: z.number().int().positive().optional(), equipo_id: z.number().int().positive().optional(),
  ticket_id: z.number().int().positive().optional(), remito_id: z.number().int().positive().optional(),
});

const clase = (f) => (f.estado === 'borrador' ? 'borrador' : f.entidad_facturante_id ? 'fiscal' : 'interno');

export default async function rutasFacturacion(app, { db }) {
  const auth = requerirSesion(db);
  const ver = [auth, requerirPermiso('importes.ver')];
  const emitir = [auth, requerirPermiso('facturas.emitir')];
  // El PDF del comprobante llega como cuerpo binario; el parser vale solo para este plugin.
  app.addContentTypeParser(['application/pdf', 'application/octet-stream'], { parseAs: 'buffer', bodyLimit: MAX_PDF + 1024 }, (req, body, done) => done(null, body));
  const cobrar = [auth, requerirPermiso('cobros.registrar')];

  const visibles = (ctx) => clientesVisibles(db, ctx);
  const aplicadoPor = async (ids) => {
    const m = new Map(); if (!ids.length) return m;
    for (const a of await db('cobro_aplicaciones').whereIn('factura_id', ids).groupBy('factura_id').select('factura_id').sum({ s: 'importe' })) m.set(a.factura_id, Number(a.s));
    return m;
  };
  const entidadPorDefecto = async () => (await db('entidades_facturantes').where({ activa: true }).whereNull('deleted_at').orderBy('id').first())?.id ?? null;

  /** Recalcula neto, IVA, total y valor USD de un borrador a partir de sus ítems. */
  async function recalcular(trx, f) {
    const items = await trx('factura_items').where({ factura_id: f.id });
    const neto = redondear(items.reduce((s, i) => s + Number(i.subtotal), 0));
    const iva = redondear(items.reduce((s, i) => s + Number(i.subtotal) * Number(i.alicuota_iva) / 100, 0));
    const netoUsd = f.moneda === 'USD' ? neto : (Number(f.tipo_cambio) > 0 ? redondear(neto / Number(f.tipo_cambio)) : null);
    await trx('facturas').where({ id: f.id }).update({ neto, iva, total: redondear(neto + iva), neto_usd: netoUsd, updated_at: trx.fn.now() });
  }

  async function crearBorrador(trx, ctx, { cliente_id, contrato_id = null, periodo, moneda, tipo_cambio, interno, items, entidad }) {
    const alic = interno ? 0 : IVA;
    const plazo = contrato_id ? (await trx('contratos').where({ id: contrato_id }).first())?.plazo_pago_dias ?? null : null; // el plazo se acuerda en el contrato
    const [id] = await trx('facturas').insert({
      cliente_id, contrato_id, plazo_pago_dias: plazo, entidad_facturante_id: interno ? null : entidad, periodo, moneda, tipo_cambio: tipo_cambio ?? null,
      neto: 0, iva: 0, total: 0, estado: 'borrador', created_by: ctx.id,
    });
    for (const it of items) {
      await trx('factura_items').insert({ factura_id: id, tipo: it.tipo, descripcion: it.descripcion, cantidad: it.cantidad, precio_unitario: it.precio_unitario,
        alicuota_iva: alic, bonificacion: Boolean(it.bonificacion), subtotal: redondear(it.cantidad * it.precio_unitario) * (it.bonificacion ? -1 : 1), insumo_id: it.insumo_id ?? null, equipo_id: it.equipo_id ?? null, ticket_id: it.ticket_id ?? null, remito_id: it.remito_id ?? null });
    }
    await recalcular(trx, { id, moneda, tipo_cambio });
    return id;
  }

  // ---------- liquidación del mes ----------
  app.get('/api/facturacion/liquidacion', { preHandler: emitir }, async (req, reply) => {
    const periodo = periodoSchema.parse(req.query.periodo);
    const v = await visibles(req.ctx);
    const r = await liquidar(db, periodo, { clienteIds: v, sinContadores: req.query.sin_contadores === 'true' });
    return r;
  });

  app.post('/api/facturacion/generar', { preHandler: emitir }, async (req, reply) => {
    const d = z.object({ periodo: periodoSchema, contrato_ids: z.array(z.number().int().positive()).min(1).max(200), sin_contadores: z.boolean().default(false) }).parse(req.body);
    const cot = await ultimaCotizacion(db);
    if (!cot) return error(reply, 409, 'sin_cotizacion');
    const v = await visibles(req.ctx);
    const r = await liquidar(db, d.periodo, { contratoIds: d.contrato_ids, clienteIds: v, sinContadores: d.sin_contadores });
    const entidadDef = await entidadPorDefecto();
    const creadas = []; const saltadas = [];
    await db.transaction(async (trx) => {
      for (const f of r.filas) {
        if (f.factura_id) { saltadas.push({ contrato_id: f.contrato_id, motivo: 'ya_facturado' }); continue; }
        if (f.estado === 'incompleto') { saltadas.push({ contrato_id: f.contrato_id, motivo: 'faltan_lecturas', faltan: f.faltan }); continue; }
        if (f.estado === 'sin_condiciones') { saltadas.push({ contrato_id: f.contrato_id, motivo: 'sin_condiciones' }); continue; }
        const contrato = await trx('contratos').where({ id: f.contrato_id }).first();
        const id = await crearBorrador(trx, req.ctx, { cliente_id: f.cliente_id, contrato_id: f.contrato_id, periodo: d.periodo, moneda: f.moneda, tipo_cambio: cot.valor,
          interno: f.interno, items: f.items, entidad: contrato.entidad_facturante_id ?? entidadDef });
        await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'crear', 'facturas', id, null, { periodo: d.periodo, contrato_id: f.contrato_id });
        creadas.push(id);
      }
    });
    return reply.code(201).send({ creadas, saltadas });
  });

  /** Cierre de mes: qué falta en cada paso, de los contadores a la cobranza. */
  app.get('/api/facturacion/cierre', { preHandler: emitir }, async (req) => cierreDelMes(db, periodoSchema.parse(req.query.periodo), { clienteIds: await visibles(req.ctx), hoy: hoy(), liquidar, estadoAjustes, aplicaEnvio }));

  // ---------- facturas ----------
  app.get('/api/facturas', { preHandler: ver }, async (req) => {
    const f = z.object({ estado: z.enum(['borrador', 'emitida', 'cobrada_parcial', 'cobrada', 'anulada', 'por_cobrar']).optional(), periodo: periodoSchema.optional(), cliente: z.coerce.number().int().positive().optional(),
      envio: z.enum(['pendiente']).optional(), q: z.string().trim().max(80).optional(), pagina: z.coerce.number().int().min(1).default(1) }).parse(req.query);
    const v = await visibles(req.ctx);
    const q = db('facturas').join('clientes as cl', 'cl.id', 'facturas.cliente_id').whereNull('facturas.deleted_at');
    if (v) q.whereIn('facturas.cliente_id', v.length ? v : [0]);
    if (f.estado === 'por_cobrar') q.whereIn('facturas.estado', ['emitida', 'cobrada_parcial']); else if (f.estado) q.where('facturas.estado', f.estado);
    if (f.envio === 'pendiente') {
      q.whereIn('facturas.estado', ['emitida', 'cobrada_parcial', 'cobrada'])
        .where((w) => w.whereNotNull('facturas.entidad_facturante_id').orWhereExists(db('factura_comprobantes as pc').whereRaw('pc.factura_id = facturas.id')))
        .whereNotExists(db('factura_avisos as av').whereRaw('av.factura_id = facturas.id').whereIn('av.estado', ['enviado', 'manual']));
    }
    if (f.periodo) q.where('facturas.periodo', f.periodo);
    if (f.cliente) q.where('facturas.cliente_id', f.cliente);
    if (f.q) q.where((w) => w.where('cl.razon_social', 'like', `%${f.q}%`).orWhere('cl.nombre_comercial', 'like', `%${f.q}%`).orWhere('facturas.numero', 'like', `%${f.q}%`));
    const [{ total }] = await q.clone().count({ total: 'facturas.id' });
    const filas = await q.clone().orderBy('facturas.periodo', 'desc').orderBy('facturas.id', 'desc').limit(25).offset((f.pagina - 1) * 25)
      .select('facturas.*', 'cl.razon_social', 'cl.nombre_comercial');
    const ap = await aplicadoPor(filas.map((x) => x.id));
    const conPdf = new Set((await db('factura_comprobantes').whereIn('factura_id', filas.length ? filas.map((x) => x.id) : [0]).select('factura_id')).map((x) => x.factura_id));
    const enviadas = new Map((await db('factura_avisos').whereIn('factura_id', filas.length ? filas.map((x) => x.id) : [0]).whereIn('estado', ['enviado', 'manual']).orderBy('id').select('factura_id', 'estado')).map((a) => [a.factura_id, a.estado]));
    return { total: Number(total), pagina: f.pagina, items: filas.map((x) => ({ tiene_comprobante: conPdf.has(x.id), envio: aplicaEnvio(x, conPdf.has(x.id)) ? (enviadas.get(x.id) ?? 'pendiente') : null,
      id: x.id, cliente_id: x.cliente_id, cliente: x.nombre_comercial || x.razon_social, periodo: x.periodo, estado: x.estado, clase: clase(x), numero: x.numero, moneda: x.moneda,
      neto: Number(x.neto), iva: Number(x.iva), total: Number(x.total), neto_usd: x.neto_usd == null ? null : Number(x.neto_usd), cobrado: redondear(ap.get(x.id) ?? 0),
      saldo: redondear(Number(x.total) - (ap.get(x.id) ?? 0)), fecha_emision: aDia(x.fecha_emision), emision_estimada: Boolean(x.fecha_emision_estimada) })) };
  });

  async function cargarFactura(ctx, id) {
    const f = await db('facturas').where({ id }).whereNull('deleted_at').first();
    const v = f ? await visibles(ctx) : null;
    if (!f || (v !== null && !v.includes(f.cliente_id))) return null;
    return f;
  }

  app.get('/api/facturas/:id', { preHandler: ver }, async (req, reply) => {
    const f = await cargarFactura(req.ctx, Number(req.params.id));
    if (!f) return error(reply, 404, 'no_encontrado');
    const [cliente, items, cobros, entidad, contrato] = await Promise.all([
      db('clientes').where({ id: f.cliente_id }).select('id', 'razon_social', 'nombre_comercial', 'cuit').first(),
      db('factura_items').where({ factura_id: f.id }).orderBy('id'),
      db('cobro_aplicaciones as a').join('cobros as c', 'c.id', 'a.cobro_id').where('a.factura_id', f.id).orderBy('c.fecha_cobro').select('c.id', 'c.fecha_cobro', 'c.medio', 'c.referencia', 'c.importe as importe_cobro', 'a.importe'),
      f.entidad_facturante_id ? db('entidades_facturantes').where({ id: f.entidad_facturante_id }).select('razon_social', 'cuit').first() : null,
      f.contrato_id ? db('contratos').where({ id: f.contrato_id }).select('nombre').first() : null,
    ]);
    const cobrado = redondear(cobros.reduce((s, c) => s + Number(c.importe), 0));
    const pdf = await db('factura_comprobantes as p').leftJoin('usuarios as u', 'u.id', 'p.subido_por').where('p.factura_id', f.id).select('p.nombre_original', 'p.bytes', 'p.created_at', 'u.nombre as subido_por').first();
    const [avisos, destinatarios] = await Promise.all([
      db('factura_avisos as a').leftJoin('usuarios as u', 'u.id', 'a.enviado_por').where('a.factura_id', f.id).orderBy('a.id', 'desc').limit(8).select('a.id', 'a.estado', 'a.destinatarios', 'a.detalle', 'a.enviado_el', 'a.created_at', 'u.nombre as por'),
      destinatariosFactura(db, f.cliente_id)]);
    const ultimo = avisos.find((a) => a.estado === 'enviado' || a.estado === 'manual');
    const envio = { aplica: aplicaEnvio(f, Boolean(pdf)), estado: ultimo ? ultimo.estado : 'pendiente', el: ultimo ? aDia(ultimo.enviado_el ?? ultimo.created_at) : null, por: ultimo?.por ?? null, nota: ultimo?.estado === 'manual' ? ultimo.detalle : null, destinatarios: ultimo ? json(ultimo.destinatarios, []) : [] };
    return { envio, avisos: avisos.map((a) => ({ estado: a.estado, destinatarios: json(a.destinatarios, []), el: aDia(a.enviado_el ?? a.created_at), por: a.por })), destinatarios_aviso: destinatarios.map((d) => d.email), comprobante: pdf ? { nombre: pdf.nombre_original, bytes: pdf.bytes, subido_el: aDia(pdf.created_at), subido_por: pdf.subido_por } : null, ...f, fecha_emision: aDia(f.fecha_emision), vencimiento: aDia(f.vencimiento), clase: clase(f), cliente, entidad, contrato: contrato?.nombre ?? null,
      neto: Number(f.neto), iva: Number(f.iva), total: Number(f.total), neto_usd: f.neto_usd == null ? null : Number(f.neto_usd), tipo_cambio: f.tipo_cambio == null ? null : Number(f.tipo_cambio),
      items: items.map((i) => ({ ...i, cantidad: Number(i.cantidad), precio_unitario: Number(i.precio_unitario), subtotal: Number(i.subtotal), alicuota_iva: Number(i.alicuota_iva) })),
      cobros: cobros.map(({ importe_cobro, ...c }) => ({ ...c, fecha_cobro: aDia(c.fecha_cobro), importe: Number(c.importe), repartido: redondear(Number(importe_cobro)) !== redondear(Number(c.importe)) })), cobrado, saldo: redondear(Number(f.total) - cobrado) };
  });

  /** Venta directa o cargo suelto: una factura en borrador con los ítems que se quieran (abono, equipo, insumo, soporte...). */
  app.post('/api/facturas', { preHandler: emitir }, async (req, reply) => {
    const d = z.object({ cliente_id: z.number().int().positive(), contrato_id: z.number().int().positive().optional(), periodo: periodoSchema.optional(), moneda: z.enum(['USD', 'ARS']).default('USD'),
      interno: z.boolean().default(false), items: z.array(itemSchema).min(1).max(50) }).parse(req.body);
    const v = await visibles(req.ctx);
    if (v !== null && !v.includes(d.cliente_id)) return error(reply, 404, 'no_encontrado');
    if (!(await db('clientes').where({ id: d.cliente_id }).whereNull('deleted_at').first())) return error(reply, 404, 'no_encontrado');
    if (d.contrato_id && !(await db('contratos').where({ id: d.contrato_id, cliente_id: d.cliente_id }).first())) return error(reply, 400, 'contrato_invalido');
    const cot = await ultimaCotizacion(db);
    if (!cot) return error(reply, 409, 'sin_cotizacion');
    const entidad = await entidadPorDefecto();
    const id = await db.transaction(async (trx) => {
      const nuevo = await crearBorrador(trx, req.ctx, { cliente_id: d.cliente_id, contrato_id: d.contrato_id ?? null, periodo: d.periodo ?? hoy().slice(0, 7), moneda: d.moneda, tipo_cambio: cot.valor, interno: d.interno, items: d.items, entidad });
      await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'crear', 'facturas', nuevo, null, { cliente_id: d.cliente_id, venta_directa: true });
      return nuevo;
    });
    return reply.code(201).send({ id });
  });

  async function borradorEditable(req, reply) {
    const f = await cargarFactura(req.ctx, Number(req.params.id));
    if (!f) { error(reply, 404, 'no_encontrado'); return null; }
    if (f.estado !== 'borrador') { error(reply, 409, 'no_es_borrador'); return null; }
    return f;
  }

  app.post('/api/facturas/:id/items', { preHandler: emitir }, async (req, reply) => {
    const it = itemSchema.parse(req.body); const f = await borradorEditable(req, reply); if (!f) return;
    await db.transaction(async (trx) => {
      await trx('factura_items').insert({ factura_id: f.id, tipo: it.tipo, descripcion: it.descripcion, cantidad: it.cantidad, precio_unitario: it.precio_unitario, alicuota_iva: f.entidad_facturante_id ? IVA : 0,
        bonificacion: Boolean(it.bonificacion), subtotal: redondear(it.cantidad * it.precio_unitario) * (it.bonificacion ? -1 : 1), insumo_id: it.insumo_id ?? null, equipo_id: it.equipo_id ?? null, ticket_id: it.ticket_id ?? null, remito_id: it.remito_id ?? null });
      await recalcular(trx, f);
    });
    return reply.code(201).send({ ok: true });
  });

  app.delete('/api/facturas/:id/items/:itemId', { preHandler: emitir }, async (req, reply) => {
    const f = await borradorEditable(req, reply); if (!f) return;
    const n = await db('factura_items').where({ id: Number(req.params.itemId), factura_id: f.id }).count({ n: '*' }).first();
    if (!Number(n.n)) return error(reply, 404, 'no_encontrado');
    if (Number((await db('factura_items').where({ factura_id: f.id }).count({ n: '*' }).first()).n) <= 1) return error(reply, 409, 'ultimo_item');
    await db.transaction(async (trx) => { await trx('factura_items').where({ id: Number(req.params.itemId) }).del(); await recalcular(trx, f); });
    return { ok: true };
  });

  app.delete('/api/facturas/:id', { preHandler: emitir }, async (req, reply) => {
    const f = await borradorEditable(req, reply); if (!f) return;
    await db.transaction(async (trx) => {
      await trx('factura_items').where({ factura_id: f.id }).del();
      await trx('facturas').where({ id: f.id }).del();
      await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'eliminar', 'facturas', f.id, { periodo: f.periodo, contrato_id: f.contrato_id }, null);
    });
    return { ok: true };
  });

  /** Emitir: pasa de borrador a emitida con su número y fecha. (Con ARCA conectado, el CAE lo pone el proveedor.) */
  app.post('/api/facturas/:id/emitir', { preHandler: emitir }, async (req, reply) => {
    const d = z.object({ fecha_emision: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), numero: z.string().trim().max(20).optional(), tipo_comprobante: z.string().trim().max(5).optional(),
      vencimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(req.body ?? {});
    const f = await borradorEditable(req, reply); if (!f) return;
    if (!f.entidad_facturante_id && f.estado === 'borrador' && !(await db('factura_items').where({ factura_id: f.id }).first())) return error(reply, 409, 'sin_items');
    const fecha = d.fecha_emision ?? hoy();
    if (fecha > hoy()) return error(reply, 400, 'fecha_futura');
    // Desde la emisión corre el plazo del contrato (o el que se fijó a mano). Es una referencia: no hay conexión con ARCA.
    const plazo = f.plazo_pago_dias ?? (f.contrato_id ? (await db('contratos').where({ id: f.contrato_id }).first())?.plazo_pago_dias : null) ?? plazoDefecto();
    const vencimiento = d.vencimiento ?? sumarDias(fecha, plazo);
    await db.transaction(async (trx) => {
      await trx('facturas').where({ id: f.id }).update({ estado: 'emitida', fecha_emision: fecha, fecha_emision_estimada: false, numero: d.numero ?? null, tipo_comprobante: d.tipo_comprobante ?? null,
        plazo_pago_dias: plazo, vencimiento, updated_by: req.ctx.id, updated_at: trx.fn.now() });
      await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'editar', 'facturas', f.id, { estado: 'borrador' }, { estado: 'emitida', fecha_emision: fecha, numero: d.numero });
    });
    return { ok: true };
  });

  /** Asigna o cambia el emisor de una factura ya emitida. Con emisor la cuenta pasa a ser un comprobante y entra en Cobranzas. */
  app.patch('/api/facturas/:id/emisor', { preHandler: emitir }, async (req, reply) => {
    const d = z.object({ entidad_facturante_id: z.number().int().positive() }).parse(req.body);
    const f = await cargarFactura(req.ctx, Number(req.params.id));
    if (!f) return error(reply, 404, 'no_encontrado');
    if (f.estado === 'borrador' || f.estado === 'anulada') return error(reply, 409, 'estado_invalido');
    if (!(await db('entidades_facturantes').where({ id: d.entidad_facturante_id, activa: true }).whereNull('deleted_at').first())) return error(reply, 400, 'entidad_invalida');
    await db.transaction(async (trx) => {
      await trx('facturas').where({ id: f.id }).update({ entidad_facturante_id: d.entidad_facturante_id, updated_by: req.ctx.id, updated_at: trx.fn.now() });
      await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'editar', 'facturas', f.id, { entidad_facturante_id: f.entidad_facturante_id }, { entidad_facturante_id: d.entidad_facturante_id });
    });
    return { ok: true };
  });

  app.post('/api/facturas/:id/anular', { preHandler: emitir }, async (req, reply) => {
    const d = z.object({ motivo: z.string().trim().min(3).max(255) }).parse(req.body);
    const f = await cargarFactura(req.ctx, Number(req.params.id));
    if (!f) return error(reply, 404, 'no_encontrado');
    if (f.estado === 'anulada' || f.estado === 'borrador') return error(reply, 409, 'no_se_puede_anular');
    if ((await aplicadoPor([f.id])).get(f.id)) return error(reply, 409, 'tiene_cobros');
    await db.transaction(async (trx) => {
      await trx('facturas').where({ id: f.id }).update({ estado: 'anulada', updated_by: req.ctx.id, updated_at: trx.fn.now() });
      await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'editar', 'facturas', f.id, { estado: f.estado }, { estado: 'anulada', motivo: d.motivo });
    });
    return { ok: true };
  });


  // ---------- comprobante (PDF) de la factura ----------
  /** Arma y manda el aviso al cliente con el PDF guardado de la factura. */
  const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  /** Adjuntos opcionales del aviso: el anexo Excel con el respaldo de la factura (si tiene contrato del que sacarlo). */
  async function adjuntosExtra(f, anexo) {
    if (!anexo) return [];
    try { const b = await anexoFactura(db, f); return b ? [{ filename: nombreAnexo(f), content: b, contentType: XLSX }] : []; } catch { return []; }
  }
  async function avisar(req, f, { anexo = false } = {}) {
    const c = await db('factura_comprobantes_contenido').where({ factura_id: f.id }).first();
    const meta = await db('factura_comprobantes').where({ factura_id: f.id }).first();
    const nombrePdf = meta?.nombre_original || `Factura_${String(f.numero ?? f.periodo).replace(/[^\w.-]/g, '_')}.pdf`;
    return avisarFactura(db, { factura: f, pdf: Buffer.from(c.contenido), nombrePdf, usuarioId: req.ctx.id, extras: await adjuntosExtra(f, anexo) });
  }

  /** Vista previa exacta del mail (sin enviar nada). */
  app.get('/api/facturas/:id/aviso', { preHandler: emitir }, async (req, reply) => {
    const f = await cargarFactura(req.ctx, Number(req.params.id));
    if (!f) return error(reply, 404, 'no_encontrado');
    const meta = await db('factura_comprobantes').where({ factura_id: f.id }).first();
    const m = armarMensaje({ factura: f });
    const dest = await destinatariosFactura(db, f.cliente_id);
    const anexo = f.contrato_id ? await adjuntosExtra(f, true) : [];
    return { asunto: m.subject, html: m.html, para: dest.map((d) => d.email), adjunto: meta ? (meta.nombre_original || 'Factura.pdf') : null, anexo: anexo[0]?.filename ?? null, mail_configurado: canales.mail.configurado() };
  });

  /** Manda el aviso a un mail a elección (con "[PRUEBA]" en el asunto) para ver cómo llega, sin avisarle al cliente ni dejar registro de aviso. */
  app.post('/api/facturas/:id/aviso/prueba', { preHandler: emitir }, async (req, reply) => {
    const d = z.object({ email: z.string().trim().toLowerCase().email().max(160), anexo: z.boolean().default(true) }).parse(req.body);
    const f = await cargarFactura(req.ctx, Number(req.params.id));
    if (!f) return error(reply, 404, 'no_encontrado');
    if (f.estado === 'borrador' || f.estado === 'anulada') return error(reply, 409, 'estado_invalido');
    const c = await db('factura_comprobantes_contenido').where({ factura_id: f.id }).first();
    if (!c) return error(reply, 409, 'sin_comprobante');
    if (!canales.mail.configurado()) return error(reply, 409, 'mail_sin_configurar');
    const meta = await db('factura_comprobantes').where({ factura_id: f.id }).first();
    const m = armarMensaje({ factura: f });
    try {
      await canales.mail.enviar({ to: d.email, subject: `[PRUEBA] ${m.subject}`, text: m.text, html: m.html, cuenta: 'facturacion',
        attachments: [{ filename: meta?.nombre_original || 'Factura.pdf', content: Buffer.from(c.contenido), contentType: 'application/pdf' }, ...(await adjuntosExtra(f, d.anexo))] });
    } catch (e) { return error(reply, 502, 'no_se_pudo_enviar', { detalle: String(e.code ?? e.message ?? '').slice(0, 160) }); }
    await auditar(db, { usuarioId: req.ctx.id, ip: req.ip }, 'editar', 'factura_avisos', f.id, null, { prueba: true, a: d.email });
    return { ok: true, a: d.email };
  });

  app.get('/api/facturas/:id/anexo', { preHandler: ver }, async (req, reply) => {
    const f = await cargarFactura(req.ctx, Number(req.params.id));
    if (!f || f.estado === 'borrador') return error(reply, 404, 'no_encontrado');
    const b = await anexoFactura(db, f);
    if (!b) return error(reply, 409, 'sin_detalle');
    return reply.header('Content-Type', XLSX).header('Content-Disposition', `attachment; filename="${nombreAnexo(f)}"`).header('Cache-Control', 'private, no-store').send(b);
  });

  /** Deja asentado que la factura se le mandó al cliente a mano (por fuera del ERP). */
  app.post('/api/facturas/:id/envio-manual', { preHandler: emitir }, async (req, reply) => {
    const d = z.object({ fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), nota: z.string().trim().max(200).optional() }).parse(req.body ?? {});
    const f = await cargarFactura(req.ctx, Number(req.params.id));
    if (!f) return error(reply, 404, 'no_encontrado');
    if (f.estado === 'borrador' || f.estado === 'anulada') return error(reply, 409, 'estado_invalido');
    const fecha = d.fecha ?? hoy();
    if (fecha > hoy()) return error(reply, 400, 'fecha_futura');
    await db.transaction(async (trx) => {
      await trx('factura_avisos').insert({ factura_id: f.id, destinatarios: JSON.stringify([]), estado: 'manual', detalle: d.nota || null, enviado_el: fecha, enviado_por: req.ctx.id });
      await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'editar', 'factura_avisos', f.id, null, { envio_manual: fecha, nota: d.nota ?? null });
    });
    return reply.code(201).send({ ok: true });
  });

  /** Quita el último registro de envío manual (por si se asentó por error). */
  app.delete('/api/facturas/:id/envio-manual', { preHandler: emitir }, async (req, reply) => {
    const f = await cargarFactura(req.ctx, Number(req.params.id));
    if (!f) return error(reply, 404, 'no_encontrado');
    const a = await db('factura_avisos').where({ factura_id: f.id, estado: 'manual' }).orderBy('id', 'desc').first();
    if (!a) return error(reply, 404, 'no_encontrado');
    await db.transaction(async (trx) => {
      await trx('factura_avisos').where({ id: a.id }).delete();
      await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'editar', 'factura_avisos', f.id, { envio_manual: aDia(a.enviado_el ?? a.created_at) }, null);
    });
    return { ok: true };
  });

  app.post('/api/facturas/:id/avisar', { preHandler: emitir }, async (req, reply) => {
    const f = await cargarFactura(req.ctx, Number(req.params.id));
    if (!f) return error(reply, 404, 'no_encontrado');
    if (f.estado === 'anulada' || f.estado === 'borrador' || !(await db('factura_comprobantes').where({ factura_id: f.id }).first())) return error(reply, 409, 'sin_comprobante');
    const { anexo } = z.object({ anexo: z.boolean().default(true) }).parse(req.body ?? {});
    const r = await avisar(req, f, { anexo });
    await auditar(db, { usuarioId: req.ctx.id, ip: req.ip }, 'editar', 'factura_avisos', f.id, null, { estado: r.estado, destinatarios: r.destinatarios });
    return r;
  });

  app.post('/api/facturas/:id/comprobante', { preHandler: emitir, bodyLimit: MAX_PDF + 1024 }, async (req, reply) => {
    const f = await cargarFactura(req.ctx, Number(req.params.id));
    if (!f) return error(reply, 404, 'no_encontrado');
    if (f.estado === 'anulada') return error(reply, 409, 'factura_anulada');
    const pdf = req.body;
    if (!Buffer.isBuffer(pdf) || pdf.length < 8) return error(reply, 400, 'archivo_invalido');
    if (pdf.length > MAX_PDF) return error(reply, 413, 'archivo_muy_grande');
    if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') return error(reply, 400, 'no_es_pdf');
    let nombre = null;
    try { nombre = req.headers['x-nombre-archivo'] ? decodeURIComponent(String(req.headers['x-nombre-archivo'])).slice(0, 255) : null; } catch { nombre = null; }
    const sha = createHash('sha256').update(pdf).digest('hex');
    const reemplaza = !!(await db('factura_comprobantes').where({ factura_id: f.id }).first());
    await db.transaction(async (trx) => {
      await trx('factura_comprobantes_contenido').where({ factura_id: f.id }).delete();
      await trx('factura_comprobantes').where({ factura_id: f.id }).delete();
      await trx('factura_comprobantes').insert({ factura_id: f.id, nombre_original: nombre, bytes: pdf.length, sha256: sha, subido_por: req.ctx.id });
      await trx('factura_comprobantes_contenido').insert({ factura_id: f.id, contenido: pdf });
      await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, reemplaza ? 'editar' : 'crear', 'factura_comprobantes', f.id, null, { bytes: pdf.length, nombre, reemplaza });
    });
    const aviso = req.headers['x-avisar'] === '1' ? await avisar(req, f, { anexo: req.headers['x-anexo'] === '1' }).catch(() => ({ estado: 'error', destinatarios: [] })) : null;
    return reply.code(201).send({ ok: true, reemplaza, aviso });
  });

  app.get('/api/facturas/:id/comprobante', { preHandler: ver }, async (req, reply) => {
    const f = await cargarFactura(req.ctx, Number(req.params.id));
    const c = f ? await db('factura_comprobantes_contenido').where({ factura_id: f.id }).first() : null;
    if (!f || !c) return error(reply, 404, 'no_encontrado');
    const nombre = `Factura_${(f.numero ?? f.periodo).replace(/[^\w.-]/g, '_')}.pdf`;
    return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', `${req.query.descargar === '1' ? 'attachment' : 'inline'}; filename="${nombre}"`)
      .header('Cache-Control', 'private, no-store').header('X-Content-Type-Options', 'nosniff').send(Buffer.from(c.contenido));
  });

  app.delete('/api/facturas/:id/comprobante', { preHandler: emitir }, async (req, reply) => {
    const f = await cargarFactura(req.ctx, Number(req.params.id));
    if (!f || !(await db('factura_comprobantes').where({ factura_id: f.id }).first())) return error(reply, 404, 'no_encontrado');
    await db.transaction(async (trx) => {
      await trx('factura_comprobantes_contenido').where({ factura_id: f.id }).delete();
      await trx('factura_comprobantes').where({ factura_id: f.id }).delete();
      await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'eliminar', 'factura_comprobantes', f.id, { factura_id: f.id }, null);
    });
    return { ok: true };
  });

  // ---------- cobros ----------
  /** Un cobro se aplica a una o más facturas del mismo cliente y moneda. Lo que sobra queda como saldo a favor sin aplicar. */
  app.post('/api/cobros', { preHandler: cobrar }, async (req, reply) => {
    const d = z.object({ cliente_id: z.number().int().positive(), fecha_cobro: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(hoy()), medio: z.enum(['transferencia', 'efectivo', 'cheque', 'mercadopago', 'otro']).default('transferencia'),
      importe: z.number().positive().max(1e10), moneda: z.enum(['USD', 'ARS']), referencia: z.string().trim().max(120).optional(),
      aplicaciones: z.array(z.object({ factura_id: z.number().int().positive(), importe: z.number().positive() })).min(1).max(50) }).parse(req.body);
    const v = await visibles(req.ctx);
    if (v !== null && !v.includes(d.cliente_id)) return error(reply, 404, 'no_encontrado');
    if (d.fecha_cobro > hoy()) return error(reply, 400, 'fecha_futura');
    const sumaAp = redondear(d.aplicaciones.reduce((s, a) => s + a.importe, 0));
    if (sumaAp > redondear(d.importe)) return error(reply, 400, 'aplicado_supera_cobro');
    try {
      const id = await db.transaction(async (trx) => {
        const [cobro] = await trx('cobros').insert({ cliente_id: d.cliente_id, fecha_cobro: d.fecha_cobro, medio: d.medio, importe: d.importe, moneda: d.moneda, referencia: d.referencia ?? null, created_by: req.ctx.id });
        for (const a of d.aplicaciones) {
          const f = await trx('facturas').where({ id: a.factura_id, cliente_id: d.cliente_id }).whereNull('deleted_at').first();
          if (!f) throw Object.assign(new Error('x'), { codigo: 'factura_invalida' });
          if (!['emitida', 'cobrada_parcial'].includes(f.estado)) throw Object.assign(new Error('x'), { codigo: 'factura_no_cobrable' });
          if (f.moneda !== d.moneda) throw Object.assign(new Error('x'), { codigo: 'moneda_distinta' });
          const ya = Number((await trx('cobro_aplicaciones').where({ factura_id: f.id }).sum({ s: 'importe' }).first()).s ?? 0);
          const saldo = redondear(Number(f.total) - ya);
          if (redondear(a.importe) > saldo) throw Object.assign(new Error('x'), { codigo: 'supera_saldo', saldo });
          await trx('cobro_aplicaciones').insert({ cobro_id: cobro, factura_id: f.id, importe: a.importe });
          await trx('facturas').where({ id: f.id }).update({ estado: redondear(saldo - a.importe) === 0 ? 'cobrada' : 'cobrada_parcial', updated_at: trx.fn.now() });
        }
        await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'crear', 'cobros', cobro, null, { cliente_id: d.cliente_id, importe: d.importe, moneda: d.moneda });
        return cobro;
      });
      return reply.code(201).send({ id, sin_aplicar: redondear(d.importe - sumaAp) });
    } catch (e) {
      if (e.codigo) return error(reply, 409, e.codigo, e.saldo != null ? { saldo: e.saldo } : {});
      throw e;
    }
  });

  /** Un cobro con lo que tiene aplicado, si es de un cliente que esa persona puede ver. */
  async function cargarCobro(ctx, id) {
    const c = await db('cobros').where({ id }).whereNull('deleted_at').first(); const v = c ? await visibles(ctx) : null;
    if (!c || (v !== null && !v.includes(c.cliente_id))) return null;
    return { ...c, importe: Number(c.importe), fecha_cobro: aDia(c.fecha_cobro), aplicaciones: (await db('cobro_aplicaciones').where({ cobro_id: id })).map((a) => ({ id: a.id, factura_id: a.factura_id, importe: Number(a.importe) })) };
  }
  const cobradoDe = async (trx, id) => Number((await trx('cobro_aplicaciones').where({ factura_id: id }).sum({ s: 'importe' }).first()).s ?? 0);
  /** Después de cambiar un cobro, la factura vuelve al estado que le corresponde por lo que tiene cobrado. */
  async function reacomodar(trx, facturaId) {
    const f = await trx('facturas').where({ id: facturaId }).first(); if (!['emitida', 'cobrada_parcial', 'cobrada'].includes(f.estado)) return;
    const cobrado = redondear(await cobradoDe(trx, facturaId));
    await trx('facturas').where({ id: facturaId }).update({ estado: cobrado <= 0 ? 'emitida' : cobrado >= redondear(Number(f.total)) ? 'cobrada' : 'cobrada_parcial', updated_at: trx.fn.now() });
  }
  const resumenCobro = (c) => ({ cliente_id: c.cliente_id, fecha_cobro: c.fecha_cobro, medio: c.medio, importe: c.importe, moneda: c.moneda, referencia: c.referencia, aplicaciones: c.aplicaciones.map((a) => ({ factura_id: a.factura_id, importe: a.importe })) });

  /** Corrige un cobro mal cargado. El importe solo cambia si es de una única factura: repartido entre varias, no se sabe a cuál tocar. */
  app.patch('/api/cobros/:id', { preHandler: cobrar }, async (req, reply) => {
    const d = z.object({ fecha_cobro: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), medio: z.enum(['transferencia', 'efectivo', 'cheque', 'mercadopago', 'otro']), importe: z.number().positive().max(1e10),
      referencia: z.string().trim().max(120).nullable() }).partial().refine((x) => Object.keys(x).length > 0).parse(req.body);
    const c = await cargarCobro(req.ctx, Number(req.params.id));
    if (!c) return error(reply, 404, 'no_encontrado');
    if (d.fecha_cobro && d.fecha_cobro > hoy()) return error(reply, 400, 'fecha_futura');
    const nuevo = d.importe == null ? c.importe : redondear(d.importe); const cambia = nuevo !== redondear(c.importe);
    const [unica] = c.aplicaciones;
    if (cambia && (c.aplicaciones.length !== 1 || redondear(unica.importe) !== redondear(c.importe))) return error(reply, 409, 'cobro_repartido');
    try {
      await db.transaction(async (trx) => {
        if (cambia) {
          const f = await trx('facturas').where({ id: unica.factura_id }).first();
          const libre = redondear(Number(f.total) - (await cobradoDe(trx, f.id)) + unica.importe);
          if (nuevo > libre) throw Object.assign(new Error('x'), { codigo: 'supera_saldo', saldo: libre });
          await trx('cobro_aplicaciones').where({ id: unica.id }).update({ importe: nuevo });
        }
        const cambios = { ...d, importe: nuevo, ...(d.referencia !== undefined ? { referencia: d.referencia || null } : {}) };
        await trx('cobros').where({ id: c.id }).update({ ...cambios, updated_by: req.ctx.id, updated_at: trx.fn.now() });
        if (cambia) await reacomodar(trx, unica.factura_id);
        const despues = { ...c, ...cambios, aplicaciones: cambia ? [{ ...unica, importe: nuevo }] : c.aplicaciones };
        await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'editar', 'cobros', c.id, resumenCobro(c), resumenCobro(despues));
      });
    } catch (e) { if (e.codigo) return error(reply, 409, e.codigo, { saldo: e.saldo }); throw e; }
    return { ok: true };
  });

  /** Borra un cobro: las facturas recuperan su saldo y el cobro completo queda en la auditoría. */
  app.delete('/api/cobros/:id', { preHandler: cobrar }, async (req, reply) => {
    const c = await cargarCobro(req.ctx, Number(req.params.id));
    if (!c) return error(reply, 404, 'no_encontrado');
    await db.transaction(async (trx) => {
      await trx('cobro_aplicaciones').where({ cobro_id: c.id }).del();
      await trx('cobros').where({ id: c.id }).update({ deleted_at: trx.fn.now(), updated_by: req.ctx.id });
      for (const id of new Set(c.aplicaciones.map((a) => a.factura_id))) await reacomodar(trx, id);
      await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'eliminar', 'cobros', c.id, resumenCobro(c), null);
    });
    return { ok: true, facturas: c.aplicaciones.map((a) => a.factura_id) };
  });

  // ---------- cobranzas ----------
  /** Lo emitido y no cobrado, por cliente, con antigüedad desde la emisión. En USD neto de referencia; lo interno va aparte. */
  app.get('/api/cobranzas', { preHandler: ver }, async (req) => {
    const v = await visibles(req.ctx);
    const q = db('facturas').join('clientes as cl', 'cl.id', 'facturas.cliente_id').whereNull('facturas.deleted_at').whereIn('facturas.estado', ['emitida', 'cobrada_parcial']);
    if (v) q.whereIn('facturas.cliente_id', v.length ? v : [0]);
    const filas = await q.select('facturas.*', 'cl.razon_social', 'cl.nombre_comercial');
    const ap = await aplicadoPor(filas.map((f) => f.id));
    const h = hoy();
    const dias = (f) => Math.max(0, Math.round((Date.parse(h) - Date.parse(aDia(f.fecha_emision) ?? h)) / 86400000));
    const por = new Map(); const internas = { facturas: 0, usd: 0 };
    for (const f of filas) {
      const total = Number(f.total); const saldo = total - (ap.get(f.id) ?? 0);
      const usd = total > 0 ? (saldo / total) * Number(f.neto_usd ?? 0) : 0;
      if (!f.entidad_facturante_id) { internas.facturas += 1; internas.usd += usd; continue; }
      const c = por.get(f.cliente_id) ?? { cliente_id: f.cliente_id, cliente: f.nombre_comercial || f.razon_social, facturas: 0, saldo_usd: 0, max_dias: 0, tramos: { '0-30': 0, '31-60': 0, '61-90': 0, '+90': 0 }, detalle: [] };
      const d = dias(f); const tramo = d <= 30 ? '0-30' : d <= 60 ? '31-60' : d <= 90 ? '61-90' : '+90';
      c.facturas += 1; c.saldo_usd += usd; c.max_dias = Math.max(c.max_dias, d); c.tramos[tramo] += usd;
      c.detalle.push({ id: f.id, periodo: f.periodo, numero: f.numero, moneda: f.moneda, saldo: redondear(saldo), saldo_usd: redondear(usd), dias: d, estimada: Boolean(f.fecha_emision_estimada) });
      por.set(f.cliente_id, c);
    }
    const clientes = [...por.values()].map((c) => ({ ...c, saldo_usd: redondear(c.saldo_usd), tramos: Object.fromEntries(Object.entries(c.tramos).map(([k, x]) => [k, redondear(x)])) })).sort((a, b) => b.saldo_usd - a.saldo_usd);
    return { moneda: 'USD', neto: true, total_usd: redondear(clientes.reduce((s, c) => s + c.saldo_usd, 0)), facturas: clientes.reduce((s, c) => s + c.facturas, 0),
      tramos: Object.fromEntries(['0-30', '31-60', '61-90', '+90'].map((t) => [t, redondear(clientes.reduce((s, c) => s + c.tramos[t], 0))])), clientes,
      sin_comprobante: { facturas: internas.facturas, usd: redondear(internas.usd) } };
  });
}
