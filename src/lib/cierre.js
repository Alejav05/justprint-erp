// Cierre de mes: los seis pasos que van de la toma de contadores a la cobranza y qué le falta a cada uno.
import { plazoDe, semaforo } from './cobranzas.js';
import { redondear } from './liquidacion.js';
import { aDia } from './fechas.js';

export const PASOS = ['contadores', 'ajustes', 'borradores', 'emitir', 'enviar', 'cobrar'];
const AJUSTE_PENDIENTE = ['listo', 'revisar', 'faltan_ipc'];
// La factura recorre estos en orden: ninguno puede darse por terminado si el anterior todavía tiene algo.
const CADENA = ['borradores', 'emitir', 'enviar', 'cobrar'];

/** Ajustes que rigen desde el período o antes y nadie aplicó. */
export const ajustesDelCierre = (ajustes, periodo) => ajustes.filter((a) => AJUSTE_PENDIENTE.includes(a.estado) && a.desde <= periodo);

const dolares = (f, parte = 1) => Number(f.neto_usd ?? 0) * parte;

/**
 * `filas` es la liquidación del período; `facturas`, las del período sin las anuladas, cada una con `cobrado`, `tiene_pdf`, `aplica_envio` y `enviada`.
 * Cada paso sale con lo hecho, el total, lo que falta (`items`) y su estado: listo, pendiente, espera (depende de un paso anterior) o nada.
 */
export function armarCierre({ periodo, filas, ajustes = [], ajustesHechos = 0, facturas = [], hoy }) {
  const sinFacturar = filas.filter((f) => !f.factura_id);
  const porAjustar = ajustesDelCierre(ajustes, periodo); const conAjuste = new Set(porAjustar.map((a) => a.contrato_id));
  const emitidas = facturas.filter((f) => f.estado !== 'borrador'); const paraEnviar = emitidas.filter((f) => f.aplica_envio);
  const equipos = filas.reduce((s, f) => s + (f.contadores?.total ?? 0), 0);
  const sinLectura = sinFacturar.filter((f) => f.faltan.length); const faltanLecturas = sinLectura.reduce((s, f) => s + f.faltan.length, 0);
  const de = (f) => ({ id: f.id, cliente_id: f.cliente_id, cliente: f.nombre_comercial || f.razon_social, contrato: f.contrato ?? null, numero: f.numero ?? null, moneda: f.moneda, total: Number(f.total), interno: !f.entidad_facturante_id });

  const pasos = {
    contadores: { total: equipos, hechos: equipos - faltanLecturas,
      items: sinLectura.map((f) => ({ contrato_id: f.contrato_id, cliente_id: f.cliente_id, cliente: f.cliente, contrato: f.contrato, faltan: f.faltan, equipos: f.contadores.total })) },
    ajustes: { total: porAjustar.length + ajustesHechos, hechos: ajustesHechos,
      items: porAjustar.map((a) => ({ contrato_id: a.contrato_id, cliente: a.cliente, contrato: a.contrato, desde: a.desde, pct: a.pct, estado: a.estado, faltan: a.faltan, actual: a.actual?.monto_mensual ?? null, nuevo: a.nuevo?.monto_mensual ?? null })) },
    borradores: { total: filas.length, hechos: filas.length - sinFacturar.length,
      items: sinFacturar.map((f) => ({ contrato_id: f.contrato_id, cliente_id: f.cliente_id, cliente: f.cliente, contrato: f.contrato, estado: f.estado, moneda: f.moneda, abono: f.abono ?? null, neto: f.estado === 'completo' ? f.neto : null,
        excedente: f.estado === 'completo' ? redondear(f.neto - f.abono) : null, interno: Boolean(f.interno), ajuste_pendiente: conAjuste.has(f.contrato_id) })) },
    emitir: { total: facturas.length, hechos: emitidas.length, items: facturas.filter((f) => f.estado === 'borrador').map(de) },
    enviar: { total: paraEnviar.length, hechos: paraEnviar.filter((f) => f.enviada).length, items: paraEnviar.filter((f) => !f.enviada).map((f) => ({ ...de(f), tiene_pdf: f.tiene_pdf })) },
    cobrar: { total: emitidas.length, hechos: emitidas.filter((f) => f.estado === 'cobrada').length,
      items: emitidas.filter((f) => f.estado !== 'cobrada').map((f) => { const s = semaforo(f, hoy, { plazo_pago_dias: plazoDe(f) }); return { ...de(f), saldo: redondear(Number(f.total) - f.cobrado), vence: s.vence, dias_vencida: s.dias_vencida, color: s.color }; })
        .sort((a, b) => b.dias_vencida - a.dias_vencida) },
  };

  for (const k of PASOS) {
    const p = pasos[k]; const previos = CADENA.slice(0, Math.max(0, CADENA.indexOf(k)));
    p.estado = p.items.length ? 'pendiente' : previos.some((x) => pasos[x].items.length) ? 'espera' : p.total ? 'listo' : 'nada';
  }

  const cobrado = (f) => (Number(f.total) > 0 ? Math.min(1, f.cobrado / Number(f.total)) : 0); const suma = (l, fn) => redondear(l.reduce((s, x) => s + fn(x), 0));
  const conComprobante = emitidas.filter((f) => f.entidad_facturante_id); const internas = emitidas.filter((f) => !f.entidad_facturante_id);
  return { periodo, pasos, siguiente: PASOS.find((k) => pasos[k].estado === 'pendiente') ?? null,
    resumen: { contratos: filas.length, facturado_usd: suma(conComprobante, (f) => dolares(f)), cobrado_usd: suma(conComprobante, (f) => dolares(f, cobrado(f))),
      borradores_usd: suma(facturas.filter((f) => f.estado === 'borrador' && f.entidad_facturante_id), (f) => dolares(f)),
      por_facturar_usd: suma(sinFacturar.filter((f) => f.estado === 'completo' && !f.interno), (f) => f.neto_usd ?? 0),
      sin_comprobante: { facturas: internas.length, usd: suma(internas, (f) => dolares(f)) } } };
}

/** Junta de la base lo que necesita `armarCierre`. */
export async function cierreDelMes(db, periodo, { clienteIds = null, hoy, liquidar, estadoAjustes, aplicaEnvio }) {
  const ids = clienteIds === null ? null : clienteIds.length ? clienteIds : [0];
  const q = db('facturas as f').join('clientes as cl', 'cl.id', 'f.cliente_id').leftJoin('contratos as ct', 'ct.id', 'f.contrato_id').where('f.periodo', periodo).whereNull('f.deleted_at').whereNot('f.estado', 'anulada')
    .orderBy('cl.razon_social').orderBy('f.id').select('f.*', 'cl.razon_social', 'cl.nombre_comercial', 'ct.nombre as contrato', 'ct.plazo_pago_dias as plazo_contrato');
  const hechos = db('contrato_condiciones as cc').join('contratos as c', 'c.id', 'cc.contrato_id').where({ 'cc.motivo': 'ajuste_ipc', 'cc.vigente_desde': `${periodo}-01`, 'c.estado': 'vigente' }).whereNull('c.deleted_at').countDistinct({ n: 'cc.contrato_id' });
  if (ids) { q.whereIn('f.cliente_id', ids); hechos.whereIn('c.cliente_id', ids); }
  const [liq, ajustes, facturas, [{ n }]] = await Promise.all([liquidar(db, periodo, { clienteIds }), estadoAjustes(db, clienteIds), q, hechos]);

  const fids = facturas.length ? facturas.map((f) => f.id) : [0];
  const [aplicado, pdfs, avisos] = await Promise.all([
    db('cobro_aplicaciones').whereIn('factura_id', fids).groupBy('factura_id').select('factura_id').sum({ s: 'importe' }),
    db('factura_comprobantes').whereIn('factura_id', fids).select('factura_id'),
    db('factura_avisos').whereIn('factura_id', fids).whereIn('estado', ['enviado', 'manual']).distinct('factura_id')]);
  const cobrado = new Map(aplicado.map((a) => [a.factura_id, Number(a.s)])); const conPdf = new Set(pdfs.map((x) => x.factura_id)); const enviadas = new Set(avisos.map((x) => x.factura_id));
  return { ...armarCierre({ periodo, hoy, filas: liq.filas, ajustes, ajustesHechos: Number(n),
    facturas: facturas.map((f) => ({ ...f, plazo_pago_dias: f.plazo_pago_dias ?? f.plazo_contrato, fecha_emision: aDia(f.fecha_emision), cobrado: cobrado.get(f.id) ?? 0, tiene_pdf: conPdf.has(f.id), aplica_envio: aplicaEnvio(f, conPdf.has(f.id)), enviada: enviadas.has(f.id) })) }),
  cotizacion: liq.cotizacion };
}
