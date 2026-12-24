// Amortización de equipos. El costo del equipo se reparte en partes iguales durante su vida útil (36 meses por defecto) y cada mes se carga
// a quien tiene el equipo ese mes; los días en depósito o taller van a la flota (costos sin cliente). Pasada la vida útil no se carga nada más.
// Con la misma cuenta se arma la vista Negocio: el equipo entero cuando entra y su costo residual de vuelta cuando se va.
// Todo lo que sale de acá es derivado: se borra y se recalcula completo cada vez (idempotente), así nunca queda a medias.
import { valor } from './ajustes_sistema.js';
import { aUsd } from './costos.js';
import { aDia, hoy } from './fechas.js';

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const mesDe = (iso) => String(iso).slice(0, 7);
const sig = (p) => { const [a, m] = p.split('-').map(Number); return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`; };
const indiceMes = (p) => { const [a, m] = p.split('-').map(Number); return a * 12 + (m - 1); };
const diasDelMes = (p) => { const [a, m] = p.split('-').map(Number); return new Date(Date.UTC(a, m, 0)).getUTCDate(); };
export const sumarMeses = (p, n) => { const t = indiceMes(p) + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
const dosDig = (n) => String(n).padStart(2, '0');

export const vidaUtilDe = (e) => Number(e.vida_util_meses) > 0 ? Number(e.vida_util_meses) : Number(valor('equipos.vida_util_meses')) || 36;

/** Lo que se carga en el mes número `i` (0 = el primero): acumulado redondeado, para que la suma de todos dé exactamente el costo. */
export const cuotaMes = (costo, vida, i) => (i < 0 || i >= vida ? 0 : r2(r2((costo * (i + 1)) / vida) - r2((costo * i) / vida)));
/** Acumulado amortizado hasta el mes `i` inclusive. */
export const acumuladoHasta = (costo, vida, i) => (i < 0 ? 0 : i >= vida - 1 ? r2(costo) : r2((costo * (i + 1)) / vida));

/** Cuándo empieza a amortizar: la compra o la primera instalación, lo que ocurra primero (si no hay ninguna, el alta del equipo). */
export function inicioDe(e, asigs) {
  const primera = asigs.length ? asigs.map((a) => aDia(a.desde)).sort()[0] : null;
  const compra = aDia(e.fecha_adquisicion);
  return [compra, primera].filter(Boolean).sort()[0] ?? aDia(e.created_at) ?? hoy();
}

/** Costo en USD del equipo. Si se cargó en pesos y todavía no está convertido, se convierte y se guarda. Devuelve null si no tiene costo (o no hay cotización). */
export async function costoUsdDe(db, e) {
  if (e.costo_usd != null) return Number(e.costo_usd);
  if (e.costo_adquisicion == null || Number(e.costo_adquisicion) <= 0) return null;
  const conv = await aUsd(db, Number(e.costo_adquisicion) + Number(e.costo_accesorios ?? 0), e.moneda, aDia(e.fecha_adquisicion) ?? hoy());
  if (!conv) return null;
  await db('equipos').where({ id: e.id }).update({ costo_usd: conv.usd });
  return conv.usd;
}

/** Quién tiene el equipo el día `s`: un { cliente_id, contrato_id } o null (flota). La asignación vale desde `desde` hasta `hasta`, ambos días inclusive; si dos se pisan, gana la más nueva. */
const quienTiene = (asigs, s) => {
  const a = asigs.filter((x) => aDia(x.desde) <= s && (!x.hasta || s <= aDia(x.hasta))).sort((x, y) => (aDia(y.desde) < aDia(x.desde) ? -1 : 1))[0];
  return a ? { cliente_id: a.cliente_id, contrato_id: a.contrato_id, cont: a.cuota_continuada_usd != null && a.continua_hasta ? { cuota: Number(a.cuota_continuada_usd), hasta: a.continua_hasta } : null } : null;
};

/** Suma en USD de los accesorios comprados después (cada uno con su fecha). */
export const totalAccesorios = (accesorios) => r2(accesorios.reduce((t, a) => t + Number(a.importe_usd), 0));

/**
 * Las capas que se amortizan: el equipo con lo que vino de entrada, y cada accesorio posterior desde el mes en que se sumó y por lo que queda de vida útil
 * (así no cambia ningún mes anterior; si la vida útil ya terminó, entra entero en su mes).
 */
function capasDe(costo, vida, m0, accesorios) {
  return [{ usd: costo, i0: 0, meses: vida }, ...accesorios.map((a) => { const i0 = Math.max(0, indiceMes(mesDe(aDia(a.fecha))) - m0); return { usd: Number(a.importe_usd), i0, meses: Math.max(1, vida - i0), accesorio: a }; })];
}

/**
 * Cronograma del equipo, sin escribir nada. Las dos vistas salen de la misma cuenta:
 * - `filas` (Contable): la cuota de cada mes, para quien lo tuvo, { mes, n, de, cliente_id, contrato_id, importe }; y `perdida`, lo que faltaba amortizar en la baja menos la venta.
 * - `negocio`: lo que cada uno pone o recupera el mes en que el equipo entra, suma un accesorio o se va, { mes, fecha, cliente_id, contrato_id, motivo, importe }.
 * - `compras`: lo mismo visto desde la empresa (compra, accesorios y venta), sin los pases entre clientes.
 * - `saldos`: el costo residual al final, por titular (0 = flota).
 * Cada mes y para cada titular, negocio = contable + lo que subió su residual. Por eso Negocio acumulado + costo residual = Contable acumulado.
 */
export function cronograma(e, asigs, costo, { hasta = hoy(), accesorios = [] } = {}) {
  const vida = vidaUtilDe(e); const inicio = inicioDe(e, asigs); const mes0 = mesDe(inicio); const m0 = indiceMes(mes0);
  const baja = e.estado === 'baja' ? (aDia(e.fecha_baja) ?? aDia(e.updated_at) ?? hasta) : null;
  const fin = [mesDe(hasta), baja ? mesDe(baja) : null].filter(Boolean).sort()[0]; const iFin = indiceMes(fin) - m0;
  // Un accesorio con fecha posterior a la baja cuenta en el mes de la baja; uno con fecha futura todavía no cuenta.
  const capas = capasDe(costo, vida, m0, accesorios.filter((a) => mesDe(aDia(a.fecha)) <= mesDe(hasta))); if (baja) for (const c of capas) c.i0 = Math.max(0, Math.min(c.i0, iFin));
  const comprado = (i) => r2(capas.reduce((t, c) => t + (c.i0 <= i ? c.usd : 0), 0));
  const filas = []; const negocio = []; const compras = []; let cargado = 0; let antes = new Map();
  const mover = (p, contable, saldos) => {
    for (const k of new Set([...contable.keys(), ...antes.keys(), ...saldos.keys()])) {
      const c = contable.get(k); const v0 = antes.get(k)?.usd ?? 0; const v1 = saldos.get(k)?.usd ?? 0; const importe = r2((c?.usd ?? 0) + v1 - v0); if (importe === 0) continue;
      const sumo = capas.some((x) => x.accesorio && x.i0 === indiceMes(p) - m0);
      const motivo = v0 === 0 && v1 !== 0 ? 'entra' : v0 !== 0 && v1 === 0 ? 'sale' : v1 !== 0 && sumo ? 'accesorio' : v1 !== 0 ? 'ajuste' : 'dias';
      negocio.push({ mes: p, fecha: p === mes0 ? inicio : `${p}-01`, cliente_id: k || null, contrato_id: (saldos.get(k) ?? c ?? antes.get(k))?.contrato_id ?? null, motivo, importe });
    }
    antes = saldos;
  };
  for (let p = mes0; p <= fin; p = sig(p)) {
    const i = indiceMes(p) - m0; const total = r2(capas.reduce((t, c) => t + cuotaMes(c.usd, c.meses, i - c.i0), 0)); const contable = new Map();
    for (const c of capas) if (c.i0 === i) compras.push({ mes: p, fecha: c.accesorio ? aDia(c.accesorio.fecha) : inicio, motivo: c.accesorio ? 'accesorio' : 'compra', detalle: c.accesorio?.concepto ?? null, importe: c.usd });
    const suma = (t, importe) => { const k = t?.cliente_id ?? 0; const x = contable.get(k) ?? { usd: 0, contrato_id: t?.contrato_id ?? null }; x.usd = r2(x.usd + importe); contable.set(k, x); };
    if (total > 0) {
      // Los días del primer mes anteriores al inicio no existen para el equipo: la cuota se reparte solo entre los días desde el inicio.
      const N = diasDelMes(p); const dias = new Map(); let validos = 0;
      for (let d = 1; d <= N; d += 1) {
        const fechaDia = `${p}-${dosDig(d)}`; if (fechaDia < inicio) continue; validos += 1;
        const t = quienTiene(asigs, fechaDia); const sigue = !!(t?.cont && p <= t.cont.hasta); const k = t ? `${t.cliente_id}:${t.contrato_id}:${sigue ? 1 : 0}` : 'flota';
        if (!dias.has(k)) dias.set(k, { t, n: 0, sigue }); dias.get(k).n += 1;
      }
      const partes = [...dias.values()]; const mayor = partes.reduce((m, x) => (x.n > m.n ? x : m), partes[0]);
      let resto = total;
      for (const x of partes) if (x !== mayor) { x.importe = r2((total * x.n) / validos); resto = r2(resto - x.importe); }
      mayor.importe = resto;
      // Reemplazo por falla: el cliente sigue pagando la cuota del plan original y la flota absorbe la diferencia (puede ser a favor).
      let flota = partes.find((x) => !x.t);
      for (const x of partes.filter((y) => y.sigue)) {
        const suyo = r2((x.t.cont.cuota * x.n) / validos); const dif = r2(x.importe - suyo); x.importe = suyo;
        if (dif !== 0) { if (!flota) { flota = { t: null, n: 0, importe: 0 }; partes.push(flota); } flota.importe = r2(flota.importe + dif); }
      }
      for (const x of partes) if (x.importe !== 0) { filas.push({ mes: p, n: Math.min(i + 1, vida), de: vida, cliente_id: x.t?.cliente_id ?? null, contrato_id: x.t?.contrato_id ?? null, importe: x.importe }); suma(x.t, x.importe); }
      cargado = r2(cargado + total);
    }
    if (baja && p === fin) break; // la baja cierra el mes más abajo, con lo que faltaba amortizar
    // Quién se queda con el costo residual al terminar el mes. En un reemplazo por falla el cliente conserva solo lo que le quedaba pagar de su plan; el resto es de la flota.
    const saldos = new Map(); const residual = r2(comprado(i) - cargado); const ultimo = `${p}-${dosDig(diasDelMes(p))}`;
    // Si se fue justo el último día y nadie lo recibe al día siguiente, ya volvió a la flota.
    const salio = asigs.some((a) => a.hasta && aDia(a.hasta) === ultimo) && !quienTiene(asigs, `${sig(p)}-01`); const t = salio ? null : quienTiene(asigs, ultimo);
    const plan = t?.cont && p <= t.cont.hasta ? r2(t.cont.cuota * Math.max(0, Math.min(indiceMes(t.cont.hasta), m0 + vida - 1) - indiceMes(p))) : residual;
    if (t && plan !== 0) saldos.set(t.cliente_id, { usd: plan, contrato_id: t.contrato_id });
    const deFlota = r2(residual - (t ? plan : 0)); if (deFlota !== 0) saldos.set(0, { usd: deFlota, contrato_id: null });
    mover(p, contable, saldos);
  }
  let perdida = null;
  if (baja && mesDe(baja) <= mesDe(hasta)) {
    const venta = e.venta_usd == null ? null : Number(e.venta_usd); const total = r2(capas.reduce((t, c) => t + c.usd, 0));
    if (iFin < 0) compras.push(...capas.map((c) => ({ mes: fin, fecha: baja, motivo: c.accesorio ? 'accesorio' : 'compra', detalle: c.accesorio?.concepto ?? null, importe: c.usd })));
    if (venta) compras.push({ mes: fin, fecha: baja, motivo: 'venta', detalle: null, importe: -venta });
    const falta = r2(total - cargado - (venta ?? 0)); if (venta != null ? falta !== 0 : falta > 0.005) perdida = { fecha: baja, importe: falta, venta };
    const contable = new Map();
    for (const f of filas) if (f.mes === fin) { const k = f.cliente_id ?? 0; const x = contable.get(k) ?? { usd: 0, contrato_id: f.contrato_id }; x.usd = r2(x.usd + f.importe); contable.set(k, x); }
    if (perdida) { const x = contable.get(0) ?? { usd: 0, contrato_id: null }; x.usd = r2(x.usd + perdida.importe); contable.set(0, x); }
    mover(fin, contable, new Map());
  }
  return { filas, perdida, vida, inicio, negocio, compras, saldos: [...antes].map(([k, x]) => ({ cliente_id: k || null, usd: x.usd })) };
}

/** Residual de un equipo: el total, o la parte de un cliente (en un reemplazo por falla, solo lo que le queda pagar). */
export const residualDe = (plan, clienteId) => r2(plan.saldos.reduce((t, s) => t + (clienteId === undefined || s.cliente_id === clienteId ? s.usd : 0), 0));

/** Los movimientos de un equipo en la vista Negocio, listos para mostrar. Con `pases`, lo de cada cliente y la flota; sin ellos, solo lo que la empresa compró o vendió. */
export function movimientosDe(plan, { pases = false } = {}) {
  const { e } = plan; const eq = `${e.marca} ${e.modelo} · ${e.numero_serie}`; const mes0 = mesDe(plan.inicio);
  const texto = (m) => {
    if (m.motivo === 'compra' || (m.motivo === 'entra' && m.mes === mes0)) return `Compra: ${eq}`;
    if (m.motivo === 'entra') return `Entra con su costo residual: ${eq}`;
    if (m.motivo === 'venta' || (m.motivo === 'sale' && !m.cliente_id && e.venta_usd != null && m.mes === mesDe(aDia(e.fecha_baja) ?? ''))) return `Venta: ${eq}`;
    if (m.motivo === 'sale') return `Sale con su costo residual: ${eq}`;
    if (m.motivo === 'accesorio') return `Accesorio${m.detalle ? ` (${m.detalle})` : ''}: ${eq}`;
    return `Días de uso del mes: ${eq}`;
  };
  return (pases ? plan.negocio : plan.compras).map((m) => ({ mes: m.mes, fecha: m.fecha, motivo: m.motivo === 'entra' && m.mes === mes0 ? 'compra' : m.motivo, cliente_id: m.cliente_id ?? null, contrato_id: m.contrato_id ?? null, equipo_id: e.id, numero_serie: e.numero_serie, concepto: texto(m).slice(0, 200), importe_usd: m.importe }));
}

/** El cronograma de cada equipo con costo, calculado en el momento y sin escribir nada. `ids` limita a algunos equipos. */
export async function planesDe(db, { ids = null, hasta = hoy() } = {}) {
  if (ids && !ids.length) return [];
  const en = (q, col) => { if (ids) q.whereIn(col, ids); return q; };
  const equipos = await en(db('equipos as e').join('modelos_equipo as m', 'm.id', 'e.modelo_id').whereNull('e.deleted_at'), 'e.id').select('e.*', 'm.marca', 'm.modelo');
  const asigs = await en(db('asignaciones_equipo as a').join('contratos as c', 'c.id', 'a.contrato_id'), 'a.equipo_id').select('a.equipo_id', 'a.desde', 'a.hasta', 'a.contrato_id', 'a.cuota_continuada_usd', 'a.continua_hasta', 'c.cliente_id');
  const accs = await en(db('equipo_accesorios').whereNull('deleted_at'), 'equipo_id').orderBy('fecha').orderBy('id').select('equipo_id', 'fecha', 'concepto', 'importe_usd');
  const por = (l) => { const m = new Map(); for (const x of l) { if (!m.has(x.equipo_id)) m.set(x.equipo_id, []); m.get(x.equipo_id).push(x); } return m; }; const asigsDe = por(asigs); const accsDe = por(accs);
  const planes = [];
  for (const e of equipos) {
    const costo = await costoUsdDe(db, e); if (!costo || costo <= 0) continue; const accesorios = accsDe.get(e.id) ?? [];
    planes.push({ e, costo: r2(costo + totalAccesorios(accesorios)), accesorios, ...cronograma(e, asigsDe.get(e.id) ?? [], costo, { hasta, accesorios }) });
  }
  return planes;
}

const concepto = (e, txt) => `${txt} ${e.marca} ${e.modelo} · ${e.numero_serie}`.slice(0, 200);

/** Recalcula todo lo que el equipo carga a clientes y a la flota. Seguro de repetir. */
export async function recalcularEquipo(db, equipoId, { hasta = hoy() } = {}) {
  const e = await db('equipos as e').join('modelos_equipo as m', 'm.id', 'e.modelo_id').where('e.id', equipoId).select('e.*', 'm.marca', 'm.modelo').first();
  if (!e) return { filas: 0 };
  const costo = e.deleted_at ? null : await costoUsdDe(db, e);
  return db.transaction(async (trx) => {
    await trx('costos').where({ equipo_id: e.id, origen: 'amortizacion' }).del();
    if (!costo || costo <= 0) return { filas: 0, sin_costo: true };
    const asigs = await trx('asignaciones_equipo as a').join('contratos as c', 'c.id', 'a.contrato_id').where('a.equipo_id', e.id).select('a.desde', 'a.hasta', 'a.contrato_id', 'a.cuota_continuada_usd', 'a.continua_hasta', 'c.cliente_id');
    const accesorios = await trx('equipo_accesorios').where({ equipo_id: e.id }).whereNull('deleted_at').orderBy('fecha').select('fecha', 'importe_usd');
    const { filas, perdida } = cronograma(e, asigs, costo, { hasta, accesorios });
    for (const f of filas) {
      await trx('costos').insert({ fecha: `${f.mes}-01`, concepto: concepto(e, `Amortización ${f.n}/${f.de}`), tipo: 'amortizacion', importe: f.importe, moneda: 'USD', cotizacion: null, importe_usd: f.importe,
        cliente_id: f.cliente_id, contrato_id: f.contrato_id, equipo_id: e.id, origen: 'amortizacion' });
    }
    if (perdida) await trx('costos').insert({ fecha: perdida.fecha, concepto: concepto(e, perdida.venta == null ? 'Pérdida por baja' : 'Venta'), tipo: perdida.venta == null ? 'perdida' : 'venta', importe: perdida.importe, moneda: 'USD', cotizacion: null, importe_usd: perdida.importe,
      cliente_id: null, contrato_id: null, equipo_id: e.id, origen: 'amortizacion' });
    return { filas: filas.length + (perdida ? 1 : 0) };
  });
}

/** Recalcula todos los equipos (al arrancar, todos los días y cuando cambia algo general). Un equipo con error no frena a los demás. */
export async function recalcularTodos(db, { hasta = hoy(), log = () => {} } = {}) {
  const ids = await db('equipos').select('id'); let ok = 0;
  for (const { id } of ids) { try { await recalcularEquipo(db, id, { hasta }); ok += 1; } catch (err) { log(`amortización del equipo ${id}: ${err.message}`); } }
  return { equipos: ok };
}

/**
 * Lo que el cliente sigue pagando cuando su equipo se reemplaza: la cuota del plan del equipo que se va, hasta el último mes de ese plan.
 * Si el equipo ya venía de un reemplazo vigente, hereda esa continuidad. Devuelve null si no hay nada que continuar (sin costo o plan terminado).
 */
export async function continuidadDe(db, e, abierta, ahora = hoy()) {
  const mesAhora = mesDe(ahora);
  if (abierta?.cuota_continuada_usd != null && abierta.continua_hasta && abierta.continua_hasta >= mesAhora) return { cuota: Number(abierta.cuota_continuada_usd), hasta: abierta.continua_hasta };
  const costo = await costoUsdDe(db, e); if (!costo) return null;
  const asigs = await db('asignaciones_equipo').where({ equipo_id: e.id }).select('desde');
  const mes0 = mesDe(inicioDe(e, asigs)); const vida = vidaUtilDe(e); const hasta = sumarMeses(mes0, vida - 1);
  if (hasta < mesAhora) return null;
  const accesorios = await db('equipo_accesorios').where({ equipo_id: e.id }).whereNull('deleted_at').select('fecha', 'importe_usd');
  return { cuota: r2(capasDe(costo, vida, indiceMes(mes0), accesorios).reduce((t, c) => t + (c.i0 < vida ? c.usd / c.meses : 0), 0)), hasta };
}
