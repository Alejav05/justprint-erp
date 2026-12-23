// Ajuste por IPC de los contratos en pesos: qué toca, desde cuándo y con qué índices.
import { aDia, hoy } from './fechas.js';
import { acumuladoCompuesto, aplicarAjuste, mesesAntes, proximoAjusteMes } from './ipc.js';
import { redondear } from './liquidacion.js';

/** Calcula el ajuste de un contrato para el mes de servicio `desde` (por defecto, el que toca según su acuerdo). */
export async function calcularAjuste(db, contrato, desdeMes = null) {
  const cond = await db('contrato_condiciones').where({ contrato_id: contrato.id }).whereNull('vigente_hasta').orderBy('vigente_desde', 'desc').first();
  if (!cond) return { codigo: 409, error: 'sin_condiciones' };
  const ultimo = await db('contrato_condiciones').where({ contrato_id: contrato.id, motivo: 'ajuste_ipc' }).max({ d: 'vigente_desde' }).first();
  const ultimoAjuste = ultimo?.d ? aDia(ultimo.d).slice(0, 7) : null;
  const n = contrato.ajuste_ipc_meses || 3;
  const e = desdeMes ?? proximoAjusteMes({ meses: contrato.ajuste_ipc_meses, base: contrato.ajuste_ipc_base, ultimoAjuste });
  if (!e) return { codigo: 409, error: 'sin_acuerdo' };
  const vigenteDesde = `${e}-01`;
  const meses = mesesAntes(e, n);
  const base = { contrato_id: contrato.id, contrato: contrato.nombre, moneda: contrato.moneda, cada: n, desde: e, vigente_desde: vigenteDesde, meses, actual: { monto_mensual: Number(cond.monto_mensual), excedente_negro: Number(cond.excedente_negro), excedente_color: Number(cond.excedente_color) } };
  if (aDia(cond.vigente_desde) >= vigenteDesde) return { codigo: 409, error: 'ya_ajustado', desde: aDia(cond.vigente_desde) };
  const facturado = await db('facturas').where({ contrato_id: contrato.id }).where('periodo', '>=', e).whereNull('deleted_at').whereNot('estado', 'anulada').first();
  if (facturado) return { codigo: 409, error: 'periodo_facturado', periodo: facturado.periodo };
  const filas = await db('indices_ipc').whereIn('periodo', meses);
  const faltan = meses.filter((m) => !filas.some((f) => f.periodo === m));
  if (faltan.length) return { ok: false, codigo: 400, error: 'faltan_ipc', faltan, ...base };
  const ipc = meses.map((m) => { const f = filas.find((x) => x.periodo === m); return { periodo: m, variacion: Number(f.variacion), fuente: f.fuente, revisado: Boolean(f.revisado) }; });
  const pct = acumuladoCompuesto(ipc.map((x) => x.variacion));
  return { ok: true, ...base, ipc, pct: redondear(pct, 3), nuevo: aplicarAjuste(cond, pct), cond, sin_revisar: ipc.filter((x) => !x.revisado).map((x) => x.periodo) };
}

/** Cada contrato con acuerdo de ajuste, qué le toca y en qué estado está. */
export async function estadoAjustes(db, clienteIds = null) {
  let q = db('contratos as c').join('clientes', 'clientes.id', 'c.cliente_id').where({ 'c.estado': 'vigente', 'c.moneda': 'ARS' }).whereNull('c.deleted_at').whereNotNull('c.ajuste_ipc_meses')
    .select('c.*', 'clientes.razon_social', 'clientes.nombre_comercial');
  if (clienteIds !== null) q = q.whereIn('c.cliente_id', clienteIds);
  const items = [];
  for (const c of await q.orderBy('clientes.razon_social')) {
    const r = await calcularAjuste(db, c);
    const cliente = c.nombre_comercial || c.razon_social;
    const mesHoy = hoy().slice(0, 7);
    const dias = r.desde ? Math.round((Date.parse(`${r.desde}-01`) - Date.parse(hoy())) / 86400000) : null;
    const comun = { contrato_id: c.id, cliente, contrato: c.nombre, cada: c.ajuste_ipc_meses, desde: r.desde ?? null, dias, aviso: dias != null && dias <= 15 };
    if (r.error && r.error !== 'faltan_ipc') { items.push({ ...comun, estado: r.error }); continue; }
    const estado = r.error === 'faltan_ipc' ? (r.desde > mesHoy ? 'futuro' : 'faltan_ipc') : (r.desde > mesHoy ? 'futuro' : (r.sin_revisar.length ? 'revisar' : 'listo'));
    items.push({ ...comun, estado, meses: r.meses, faltan: r.faltan ?? [], ipc: r.ipc ?? null, pct: r.pct ?? null, actual: r.actual, nuevo: r.nuevo ?? null, vigente_desde: r.vigente_desde });
  }
  for (const it of items) it.aviso = it.aviso && ['futuro', 'faltan_ipc', 'revisar', 'listo'].includes(it.estado);
  return items;
}
