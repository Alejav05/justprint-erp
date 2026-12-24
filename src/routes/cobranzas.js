import { z } from 'zod';
import { auditar } from '../lib/audit.js';
import { clientesVisibles, puede } from '../lib/contexto.js';
import { planesDe, residualDe } from '../lib/amortizacion.js';
import { aDia, hoy } from '../lib/fechas.js';
import { gracia, plazoDe, plazoDefecto, semaforo, sumarDias } from '../lib/cobranzas.js';
import { redondear } from '../lib/liquidacion.js';
import { requerirPermiso, requerirSesion } from '../plugins/auth.js';

const error = (reply, code, e, extra = {}) => reply.code(code).send({ error: e, ...extra });
const fechaSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const json = (v) => { if (v == null) return []; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return []; } };
const ESTADOS_ABIERTOS = ['emitida', 'cobrada_parcial'];

export default async function rutasCobranzas(app, { db }) {
  const auth = requerirSesion(db);
  const ver = [auth, requerirPermiso('importes.ver')];

  const gestiona = (ctx) => puede(ctx, 'cobranzas.gestionar');
  const soloEscaladas = (ctx) => !gestiona(ctx); // sin el permiso de cobranzas, solo se ven las que le pasaron al comercial

  const saldos = async (ids) => {
    const m = new Map(); if (!ids.length) return m;
    for (const a of await db('cobro_aplicaciones').whereIn('factura_id', ids).groupBy('factura_id').select('factura_id').sum({ s: 'importe' })) m.set(a.factura_id, Number(a.s));
    return m;
  };
  const comerciales = async () => { const m = new Map(); for (const f of await db('cartera_asignaciones').join('usuarios', 'usuarios.id', 'cartera_asignaciones.usuario_id').whereNull('cartera_asignaciones.hasta').select('cartera_asignaciones.cliente_id', 'usuarios.id', 'usuarios.nombre')) m.set(f.cliente_id, { id: f.id, nombre: f.nombre }); return m; };

  /** Facturas abiertas con su semáforo, ya filtradas por lo que cada persona puede ver. */
  async function abiertas(ctx, { cliente_id } = {}) {
    const v = await clientesVisibles(db, ctx);
    const q = db('facturas').join('clientes as cl', 'cl.id', 'facturas.cliente_id').leftJoin('contratos as ct', 'ct.id', 'facturas.contrato_id')
      .whereNull('facturas.deleted_at').whereIn('facturas.estado', ESTADOS_ABIERTOS)
      .select('facturas.*', 'cl.razon_social', 'cl.nombre_comercial', 'ct.nombre as contrato_nombre', 'ct.plazo_pago_dias as contrato_plazo');
    if (v) q.whereIn('facturas.cliente_id', v.length ? v : [0]);
    if (cliente_id) q.where('facturas.cliente_id', cliente_id);
    if (soloEscaladas(ctx)) q.where('facturas.estado_gestion', 'escalada');
    const filas = await q;
    const ap = await saldos(filas.map((f) => f.id)); const com = await comerciales(); const h = hoy();
    const ultimas = new Map();
    if (filas.length) for (const g of await db('gestiones_cobranza').whereIn('factura_id', filas.map((f) => f.id)).whereNot('tipo', 'escalada').orderBy('id')) ultimas.set(g.factura_id, g);
    return filas.filter((f) => f.entidad_facturante_id).map((f) => {
      const total = Number(f.total); const saldo = redondear(total - (ap.get(f.id) ?? 0));
      const usd = total > 0 ? redondear((saldo / total) * Number(f.neto_usd ?? 0)) : 0;
      const s = semaforo(f, h, { plazo_pago_dias: f.contrato_plazo });
      const u = ultimas.get(f.id);
      return { id: f.id, cliente_id: f.cliente_id, cliente: f.nombre_comercial || f.razon_social, periodo: f.periodo, numero: f.numero, moneda: f.moneda, total, saldo, saldo_usd: usd,
        emision: aDia(f.fecha_emision), estimada: Boolean(f.fecha_emision_estimada), plazo: plazoDe(f, { plazo_pago_dias: f.contrato_plazo }), vence: s.vence, dias_vencida: s.dias_vencida, color: s.color,
        estado_gestion: f.estado_gestion, proxima_gestion: aDia(f.proxima_gestion), escalada_en: aDia(f.escalada_en), contrato: f.contrato_nombre,
        comercial: com.get(f.cliente_id) ?? null, escalada_a: f.escalada_a, ultima: u ? { fecha: aDia(u.fecha), tipo: u.tipo, resultado: u.resultado } : null };
    });
  }

  /** Tablero de cobranzas: lo pendiente de cobro con su semáforo. Los plazos son los del contrato de cada cliente. */
  app.get('/api/cobranzas/semaforo', { preHandler: ver }, async (req) => {
    const items = await abiertas(req.ctx);
    const orden = { rojo: 0, amarillo: 1, verde: 2 };
    items.sort((a, b) => orden[a.color] - orden[b.color] || b.dias_vencida - a.dias_vencida || b.saldo_usd - a.saldo_usd);
    const resumen = { total_usd: 0, facturas: items.length, escaladas: items.filter((i) => i.estado_gestion === 'escalada').length, hoy: items.filter((i) => i.proxima_gestion && i.proxima_gestion <= hoy()).length };
    for (const c of ['verde', 'amarillo', 'rojo']) { const l = items.filter((i) => i.color === c); resumen[c] = { n: l.length, usd: redondear(l.reduce((s, i) => s + i.saldo_usd, 0)) }; }
    resumen.total_usd = redondear(resumen.verde.usd + resumen.amarillo.usd + resumen.rojo.usd);
    const internas = await db('facturas').whereNull('deleted_at').whereIn('estado', ESTADOS_ABIERTOS).whereNull('entidad_facturante_id').count({ n: '*' }).first();
    return { gracia: gracia(), plazo_defecto: plazoDefecto(), solo_escaladas: soloEscaladas(req.ctx), resumen, items, sin_comprobante: Number(internas.n) };
  });

  async function cargar(req, reply) {
    const id = Number(req.params.id);
    const f = (await abiertas(req.ctx)).find((x) => x.id === id);
    if (f) return f;
    // Cobrada o fuera de alcance: para el detalle se informa el motivo.
    error(reply, 404, 'no_encontrado'); return null;
  }

  app.get('/api/cobranzas/facturas/:id', { preHandler: ver }, async (req, reply) => {
    const f = await cargar(req, reply); if (!f) return;
    const gestiones = await db('gestiones_cobranza as g').join('usuarios as u', 'u.id', 'g.usuario_id').where('g.factura_id', f.id).orderBy('g.id', 'desc')
      .select('g.id', 'g.fecha', 'g.tipo', 'g.resultado', 'g.notas', 'g.proxima_gestion', 'u.nombre as usuario');
    const contactos = (await db('contactos').where({ cliente_id: f.cliente_id }).whereNull('deleted_at').orderBy('id').limit(8)).map((c) => ({
      id: c.id, nombre: c.nombre, cargo: c.cargo, roles: json(c.roles), telefonos: json(c.telefonos), emails: json(c.emails), canal: c.canal_preferido, horario: c.horario_preferido }));
    const aplicado = await db('cobro_aplicaciones as a').join('cobros as c', 'c.id', 'a.cobro_id').where('a.factura_id', f.id).select('c.fecha_cobro', 'c.medio', 'a.importe');
    return { ...f, gestiones: gestiones.map((g) => ({ ...g, fecha: aDia(g.fecha), proxima_gestion: aDia(g.proxima_gestion) })), contactos, cobros: aplicado.map((c) => ({ ...c, fecha_cobro: aDia(c.fecha_cobro), importe: Number(c.importe) })) };
  });

  const gestionSchema = z.object({
    tipo: z.enum(['llamada', 'mail', 'whatsapp', 'visita', 'promesa', 'nota']),
    resultado: z.string().trim().max(80).optional(), notas: z.string().trim().max(2000).optional(),
    proxima_gestion: fechaSchema.nullable().optional(), fecha: fechaSchema.optional(),
  });

  /** Cobranzas registra cada reclamo. El comercial puede registrar el suyo solo en las facturas que le escalaron. */
  app.post('/api/cobranzas/facturas/:id/gestiones', { preHandler: ver }, async (req, reply) => {
    const d = gestionSchema.parse(req.body);
    const f = await cargar(req, reply); if (!f) return;
    if (!gestiona(req.ctx) && !(puede(req.ctx, 'cobranzas.escaladas') && f.estado_gestion === 'escalada')) return error(reply, 403, 'sin_permiso');
    const fecha = d.fecha ?? hoy(); if (fecha > hoy()) return error(reply, 400, 'fecha_futura');
    if (d.proxima_gestion && d.proxima_gestion < hoy()) return error(reply, 400, 'proxima_en_el_pasado');
    if (d.tipo === 'promesa' && !d.proxima_gestion) return error(reply, 400, 'promesa_sin_fecha');
    const nuevo = f.estado_gestion === 'escalada' ? 'escalada' : d.tipo === 'promesa' ? 'promesa' : 'en_gestion';
    await db.transaction(async (trx) => {
      const [id] = await trx('gestiones_cobranza').insert({ factura_id: f.id, cliente_id: f.cliente_id, usuario_id: req.ctx.id, fecha, tipo: d.tipo, resultado: d.resultado ?? null, notas: d.notas ?? null, proxima_gestion: d.proxima_gestion ?? null });
      await trx('facturas').where({ id: f.id }).update({ estado_gestion: nuevo, proxima_gestion: d.proxima_gestion ?? null, updated_at: trx.fn.now() });
      await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'crear', 'gestiones_cobranza', id, null, { factura_id: f.id, tipo: d.tipo });
    });
    return reply.code(201).send({ ok: true });
  });

  /** Sin respuesta del cliente, la factura pasa al comercial a cargo de la cuenta (o al que se elija). */
  app.post('/api/cobranzas/facturas/:id/escalar', { preHandler: [auth, requerirPermiso('cobranzas.gestionar')] }, async (req, reply) => {
    const d = z.object({ comercial_id: z.number().int().positive().optional(), notas: z.string().trim().max(2000).optional() }).parse(req.body ?? {});
    const f = await cargar(req, reply); if (!f) return;
    if (f.estado_gestion === 'escalada') return error(reply, 409, 'ya_escalada');
    const destino = d.comercial_id ?? f.comercial?.id; if (!destino) return error(reply, 409, 'sin_comercial');
    const u = await db('usuarios').where({ id: destino, activo: true }).whereNull('deleted_at').first(); if (!u) return error(reply, 404, 'comercial_no_encontrado');
    await db.transaction(async (trx) => {
      const [id] = await trx('gestiones_cobranza').insert({ factura_id: f.id, cliente_id: f.cliente_id, usuario_id: req.ctx.id, fecha: hoy(), tipo: 'escalada', resultado: `Pasada a ${u.nombre}`, notas: d.notas ?? null });
      await trx('facturas').where({ id: f.id }).update({ estado_gestion: 'escalada', escalada_a: destino, escalada_en: hoy(), proxima_gestion: null, updated_at: trx.fn.now() });
      await trx('notificaciones').insert({ usuario_id: destino, titulo: `Cobranzas te pasó una factura: ${f.cliente}`, cuerpo: `${f.cliente} no respondió a cobranzas. Factura de ${f.periodo}${f.numero ? ` (${f.numero})` : ''}, ${f.dias_vencida > 0 ? `vencida hace ${f.dias_vencida} días` : 'dentro de plazo'}. Contactá al cliente.`,
        mensaje: `Cobranzas te pasó una factura de ${f.cliente}`.slice(0, 255), destino: `#/cobranzas`, ref_tipo: 'factura', ref_id: f.id });
      await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'crear', 'gestiones_cobranza', id, null, { factura_id: f.id, tipo: 'escalada', a: destino });
    });
    return { ok: true };
  });

  /** El comercial devolvió el caso (o cobranzas lo toma de vuelta). */
  app.post('/api/cobranzas/facturas/:id/retomar', { preHandler: ver }, async (req, reply) => {
    const d = z.object({ notas: z.string().trim().max(2000).optional() }).parse(req.body ?? {});
    const f = await cargar(req, reply); if (!f) return;
    if (f.estado_gestion !== 'escalada') return error(reply, 409, 'no_escalada');
    if (!gestiona(req.ctx) && f.escalada_a !== req.ctx.id) return error(reply, 403, 'sin_permiso');
    await db.transaction(async (trx) => {
      await trx('gestiones_cobranza').insert({ factura_id: f.id, cliente_id: f.cliente_id, usuario_id: req.ctx.id, fecha: hoy(), tipo: 'retomada', resultado: 'Vuelve a cobranzas', notas: d.notas ?? null });
      await trx('facturas').where({ id: f.id }).update({ estado_gestion: 'en_gestion', escalada_a: null, escalada_en: null, updated_at: trx.fn.now() });
    });
    return { ok: true };
  });

  /** Corrige la fecha de emisión (p. ej. la real de ARCA) y recalcula el vencimiento con el plazo de la factura. */
  app.patch('/api/facturas/:id/emision', { preHandler: [auth, requerirPermiso('facturas.emitir')] }, async (req, reply) => {
    const d = z.object({ fecha_emision: fechaSchema }).parse(req.body);
    if (d.fecha_emision > hoy()) return error(reply, 400, 'fecha_futura');
    const v = await clientesVisibles(db, req.ctx);
    const f = await db('facturas').where({ id: Number(req.params.id) }).whereNull('deleted_at').first();
    if (!f || (v !== null && !v.includes(f.cliente_id))) return error(reply, 404, 'no_encontrado');
    if (f.estado === 'borrador' || f.estado === 'anulada') return error(reply, 409, 'no_emitida');
    const plazo = f.plazo_pago_dias ?? (f.contrato_id ? (await db('contratos').where({ id: f.contrato_id }).first())?.plazo_pago_dias : null) ?? plazoDefecto();
    const venc = sumarDias(d.fecha_emision, plazo);
    await db.transaction(async (trx) => {
      await trx('facturas').where({ id: f.id }).update({ fecha_emision: d.fecha_emision, fecha_emision_estimada: false, plazo_pago_dias: plazo, vencimiento: venc, updated_by: req.ctx.id, updated_at: trx.fn.now() });
      await auditar(trx, { usuarioId: req.ctx.id, ip: req.ip }, 'editar', 'facturas', f.id, { fecha_emision: aDia(f.fecha_emision) }, { fecha_emision: d.fecha_emision });
    });
    return { ok: true, vencimiento: venc };
  });

  /**
   * El negocio de un cliente, en dos carriles: rentabilidad (ingresos = facturas, egresos = costos; no depende de si se cobró)
   * y, aparte, lo que falta cobrar. `punto_equilibrio` es el primer mes en que lo facturado acumulado supera a los costos acumulados.
   */
  app.get('/api/clientes/:id/negocio', { preHandler: [auth, requerirPermiso('importes.ver'), requerirPermiso('costos.ver')] }, async (req, reply) => {
    const id = Number(req.params.id); const v = await clientesVisibles(db, req.ctx);
    if (v !== null && !v.includes(id)) return error(reply, 404, 'no_encontrado');
    const cl = await db('clientes').where({ id }).whereNull('deleted_at').first(); if (!cl) return error(reply, 404, 'no_encontrado');
    const mes = (iso) => String(iso).slice(0, 7);
    const fact = await db('facturas').where({ cliente_id: id }).whereNull('deleted_at').whereIn('estado', ['emitida', 'cobrada_parcial', 'cobrada']);
    const costos = await db('costos').where({ cliente_id: id }).whereNull('deleted_at').whereNot('origen', 'amortizacion'); // las cuotas salen del mismo cálculo que el Negocio, así las dos vistas cierran
    const m = new Map(); const celda = (k) => { if (!m.has(k)) m.set(k, { mes: k, ingresos: 0, egresos: 0, amort: 0, inversion: 0, devolucion: 0, ajuste: 0, sin_comprobante: 0, insumos: 0, mano: 0, otros: 0, equipo_legado: 0 }); return m.get(k); };
    for (const f of fact) {
      const usd = Number(f.neto_usd ?? 0);
      const c = celda(f.periodo); // el mes del servicio, aunque se emita después
       c.ingresos += usd; if (!f.entidad_facturante_id) c.sin_comprobante += usd; // sin comprobante también es ingreso del negocio
    }
    for (const k of costos) { const c = celda(mes(aDia(k.fecha))); const u = Number(k.importe_usd ?? 0); c.egresos += u;
      if (k.tipo === 'insumo') c.insumos += u; else if (k.tipo === 'mano_de_obra') c.mano += u; else if (['amortizacion', 'equipo'].includes(k.tipo)) c.equipo_legado += u; else c.otros += u; }
    const equiposNeg = [];
    // Costo operativo (insumos, mano de obra, otros) del equipo en este cliente y por página impresa, para comparar equipos entre sí.
    const costoOperativo = async (eid, asigs) => {
      const op = costos.filter((k) => k.equipo_id === eid && !['amortizacion', 'equipo'].includes(k.tipo)).reduce((t, k) => t + Number(k.importe_usd ?? 0), 0);
      const ls = await db('lecturas_contador').where({ equipo_id: eid }).orderBy('fecha').orderBy('id'); let paginas = 0;
      for (const a of asigs.filter((x) => x.equipo_id === eid)) {
        const ini = ls.filter((l) => aDia(l.fecha) >= aDia(a.desde) && (!a.hasta || aDia(l.fecha) <= aDia(a.hasta))); const ult = ini.at(-1); if (!ult) continue;
        const asg = await db('asignaciones_equipo').where({ id: a.id }).first();
        paginas += Math.max(0, ult.contador_negro - (asg.contador_inicial_negro ?? 0)) + Math.max(0, (ult.contador_color ?? 0) - (asg.contador_inicial_color ?? 0));
      }
      return { costo_operativo: redondear(op), paginas, costo_pagina: paginas > 0 ? Math.round((op / paginas) * 10000) / 10000 : null };
    };
    const asigsCli = await db('asignaciones_equipo as a').join('contratos as c', 'c.id', 'a.contrato_id').join('equipos as e', 'e.id', 'a.equipo_id').join('modelos_equipo as mo', 'mo.id', 'e.modelo_id')
      .where('c.cliente_id', id).whereNull('c.deleted_at').whereNull('e.deleted_at').select('a.id', 'a.equipo_id', 'a.contrato_id', 'a.reemplaza_equipo_id', 'a.desde', 'a.hasta', 'e.numero_serie', 'e.estado', 'mo.marca', 'mo.modelo');
    // Contable: la cuota de cada mes. Negocio: el equipo entra con su costo residual (entero si es nuevo) y, si se va, ese residual vuelve.
    const planes = new Map((await planesDe(db, { ids: [...new Set((await db('asignaciones_equipo as a').join('contratos as c', 'c.id', 'a.contrato_id').where('c.cliente_id', id).select('a.equipo_id')).map((a) => a.equipo_id))] })).map((p) => [p.e.id, p]));
    const movs = new Map();
    for (const [eid, p] of planes) {
      for (const f of p.filas) if (f.cliente_id === id) { const c = celda(f.mes); c.amort += f.importe; c.egresos += f.importe; }
      for (const x of p.negocio) if (x.cliente_id === id) { if (!movs.has(x.mes)) movs.set(x.mes, []); movs.get(x.mes).push({ ...x, equipo_id: eid }); }
    }
    for (const [mes_, l] of movs) {
      // Un reemplazo por falla no es una inversión del cliente: el que sale y el que entra se compensan (la diferencia la absorbe la flota).
      const cambios = new Set(asigsCli.filter((a) => a.reemplaza_equipo_id && mes(aDia(a.desde)) === mes_).flatMap((a) => [a.equipo_id, a.reemplaza_equipo_id])); const hayCambio = l.some((x) => cambios.has(x.equipo_id) && x.motivo === 'sale');
      for (const x of l) { const c = celda(mes_); if (hayCambio && cambios.has(x.equipo_id)) c.ajuste += x.importe; else if (['entra', 'accesorio'].includes(x.motivo)) c.inversion += x.importe; else if (x.motivo === 'sale') c.devolucion -= x.importe; else c.ajuste += x.importe; }
    }
    for (const eid of [...new Set(asigsCli.map((a) => a.equipo_id))]) {
      const suyas = asigsCli.filter((a) => a.equipo_id === eid); const base = suyas[0]; const vigente = suyas.some((x) => !x.hasta); const plan = planes.get(eid);
      const comun = { equipo_id: eid, equipo: `${base.marca} ${base.modelo}`, numero_serie: base.numero_serie, vigente, ...(await costoOperativo(eid, asigsCli)) };
      if (!plan) { equiposNeg.push({ ...comun, costo_usd: null }); continue; }
      const total = plan.filas.reduce((t, f) => t + f.importe, 0); const mios = plan.filas.filter((f) => f.cliente_id === id); const cargado = mios.reduce((t, f) => t + f.importe, 0);
      const compradoAl = (p) => plan.compras.reduce((t, c) => t + (c.mes <= p && c.motivo !== 'venta' ? c.importe : 0), 0); const residualAl = (p) => redondear(compradoAl(p) - plan.filas.reduce((t, f) => t + (f.mes <= p ? f.importe : 0), 0));
      const primera = suyas.map((a) => aDia(a.desde)).sort()[0]; const ultSalida = suyas.map((x) => aDia(x.hasta)).filter(Boolean).sort().at(-1); const previo = plan.filas.reduce((t, f) => t + (f.mes < mes(primera) ? f.importe : 0), 0);
      equiposNeg.push({ ...comun, costo_usd: plan.costo, vida_util_meses: plan.vida, costo_al_entrar: redondear(compradoAl(mes(primera)) - previo), cuota: vigente ? redondear(mios.filter((f) => f.mes === hoy().slice(0, 7)).reduce((t, f) => t + f.importe, 0)) : 0,
        amortizado_total: redondear(total), amortizado_en_este_cliente: redondear(cargado), valor_en_libros: residualDe(plan), residual: residualDe(plan, id), retirado: ultSalida && !vigente ? { fecha: ultSalida, valor_en_libros: residualAl(mes(ultSalida)) } : null });
    }
    const claves = [...m.keys()].sort(); const serie = []; let punto_equilibrio = null; let punto_recupero = null; let invertidoTotal = 0;
    if (claves.length) {
      let [y, mm] = claves[0].split('-').map(Number); const fin = hoy().slice(0, 7); let ai = 0; let ae = 0; let eq = null; let ar = 0; let invertido = 0; let rec = null;
      for (;;) {
        const k = `${y}-${String(mm).padStart(2, '0')}`; const c = m.get(k) ?? { mes: k, ingresos: 0, egresos: 0, amort: 0, inversion: 0, devolucion: 0, ajuste: 0, sin_comprobante: 0 };
        ai += c.ingresos; ae += c.egresos; if (eq === null && ae > 0 && ai > ae) eq = k;
        const costoNegocio = c.egresos - c.amort + c.inversion - c.devolucion + c.ajuste; ar += c.ingresos - costoNegocio; invertido += c.inversion; if (rec === null && invertido > 0 && ar >= 0) rec = k;
        serie.push({ mes: k, ingresos: redondear(c.ingresos), egresos: redondear(c.egresos), resultado: redondear(c.ingresos - c.egresos), acum_ingresos: redondear(ai), acum_egresos: redondear(ae), acum_resultado: redondear(ai - ae), sin_comprobante: redondear(c.sin_comprobante),
          amortizacion: redondear(c.amort), inversion: redondear(c.inversion), devolucion: redondear(c.devolucion), recupero: redondear(c.ingresos - costoNegocio), acum_recupero: redondear(ar), residual: redondear(ai - ae - ar) });
        if (k >= fin && k >= claves.at(-1)) break; mm += 1; if (mm > 12) { mm = 1; y += 1; }
      }
      punto_equilibrio = eq; punto_recupero = rec; invertidoTotal = invertido;
    }
    const pend = await abiertas(req.ctx, { cliente_id: id });
    const tot = serie.at(-1) ?? { acum_ingresos: 0, acum_egresos: 0, acum_resultado: 0 };
    const sinEgresos = costos.length === 0 && !movs.size;
    const ult = serie.at(-1); const recupero = { invertido: redondear(invertidoTotal), acumulado: ult ? ult.acum_recupero : 0, porcentaje: invertidoTotal > 0 && ult ? Math.max(0, Math.min(100, Math.round(((invertidoTotal + ult.acum_recupero) / invertidoTotal) * 100))) : null, mes_recupero: punto_recupero };
    // La foto del negocio: lo que entra y lo que sale, en las dos vistas: `completa` es Negocio (el equipo entero) y `amortizada` es Contable (su cuota). La diferencia es el costo residual.
    const suma = (c) => [...m.values()].reduce((t, x) => t + x[c], 0);
    const gastos = (equipo) => { const ins = suma('insumos'); const mano = suma('mano'); const otros = suma('otros'); const total = equipo + ins + mano + otros; return { equipo: redondear(equipo), insumos: redondear(ins), mano_de_obra: redondear(mano), otros: redondear(otros), total: redondear(total), rentabilidad: redondear(tot.acum_ingresos - total) }; };
    const foto = { ingresos: tot.acum_ingresos, completa: gastos(suma('equipo_legado') + suma('inversion') - suma('devolucion') + suma('ajuste')), amortizada: gastos(suma('equipo_legado') + suma('amort')),
      arranque_insumos: claves.length > 1 ? redondear(m.get(claves[0]).insumos) : 0 };
    // Ritmo: promedio de los últimos 3 meses sin contar el de arranque (kit de toners, instalación). Hacen falta al menos 2 meses.
    // Se factura a mes vencido: el mes en curso y el anterior no cuentan mientras no tengan su factura.
    const [anio, nMes] = hoy().split('-').map(Number); const previo = nMes === 1 ? `${anio - 1}-12` : `${anio}-${String(nMes - 1).padStart(2, '0')}`;
    const cerrados = serie.slice(1); while (cerrados.length && cerrados.at(-1).mes >= previo && !cerrados.at(-1).ingresos) cerrados.pop();
    const ventana = cerrados.slice(-3); let ritmo = null;
    if (ventana.length >= 2) {
      const prom = (f) => ventana.reduce((t, x) => t + f(x), 0) / ventana.length; const celdaDe = (x) => m.get(x.mes) ?? { insumos: 0, mano: 0, otros: 0, amort: 0 };
      const aporteOp = prom((x) => x.ingresos - celdaDe(x).insumos - celdaDe(x).mano - celdaDe(x).otros); const ing = prom((x) => x.ingresos); const aporteAm = aporteOp - prom((x) => celdaDe(x).amort);
      const falta = Math.max(0, -(ult?.acum_recupero ?? 0)); const meses = falta === 0 ? 0 : (aporteOp > 0 ? Math.ceil(falta / aporteOp) : null);
      ritmo = { meses_base: ventana.length, aporte_operativo: redondear(aporteOp), aporte_mensual: redondear(aporteAm), margen: ing > 0 ? Math.round((aporteAm / ing) * 1000) / 10 : null, meses_para_recuperar: invertidoTotal > 0 ? meses : null, mes_desde_inicio: invertidoTotal > 0 && meses != null ? serie.length + meses : null };
    }
    return { moneda: 'USD', neto: true, serie, punto_equilibrio, recupero, foto, residual: redondear([...planes.values()].reduce((t, p) => t + residualDe(p, id), 0)), ritmo, equipos: equiposNeg,
      totales: { ingresos: tot.acum_ingresos, egresos: tot.acum_egresos, resultado: tot.acum_resultado, margen: tot.acum_ingresos > 0 ? Math.round((tot.acum_resultado / tot.acum_ingresos) * 1000) / 10 : null },
      sin_costos: sinEgresos, ingresos_sin_comprobante: redondear(serie.reduce((t, x) => t + x.sin_comprobante, 0)),
      por_cobrar: { usd: redondear(pend.reduce((s, i) => s + i.saldo_usd, 0)), facturas: pend.length, rojas: pend.filter((i) => i.color === 'rojo').length, amarillas: pend.filter((i) => i.color === 'amarillo').length, detalle: pend } };
  });
}
