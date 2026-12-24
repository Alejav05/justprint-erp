// Lo que mira Dirección: los indicadores del negocio y, para cada uno, el detalle por cliente y por mes. Cálculo puro sobre filas ya leídas.
import { semaforo } from './cobranzas.js';
import { aDia } from './fechas.js';

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const mesDe = (iso) => aDia(iso)?.slice(0, 7) ?? null;
const suma = (l, fn) => r2(l.reduce((s, x) => s + fn(x), 0));
const enUsd = (l) => l.map((x) => ({ ...x, usd: r2(x.usd) })).filter((x) => x.usd !== 0).sort((a, b) => b.usd - a.usd);

/** Cuando un contrato termina (inicio + duración), los que ya terminaron o lo hacen antes de `hasta`, del más próximo al más lejano. */
export const sumarMeses = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
export const porVencer = (contratos, hasta) => contratos.filter((c) => c.fecha_inicio && c.duracion_meses).map((c) => ({ ...c, vence: sumarMeses(aDia(c.fecha_inicio), c.duracion_meses) }))
  .filter((c) => c.vence <= hasta).sort((a, b) => a.vence.localeCompare(b.vence));

/**
 * Lo que dejó el negocio: ingresos por mes del servicio, el período de la factura (con y sin comprobante, como en Negocio de la ficha del cliente) menos costos.
 * Los costos sin cliente (la flota) restan en el total pero no se le cargan a nadie. Sirve igual para las dos vistas: cambia solo qué costos de equipos recibe.
 */
export function resultado({ periodos, facturas, costos, nombre, tipo }) {
  const meses = new Map(periodos.map((p) => [p, { periodo: p, ingresos: 0, costos: 0 }])); const clientes = new Map(); const tipos = new Map(); let generales = 0;
  const de = (id) => { if (!clientes.has(id)) clientes.set(id, { cliente_id: id, cliente: nombre(id), ingresos: 0, costos: 0 }); return clientes.get(id); };
  for (const f of facturas) {
    if (f.estado === 'borrador') continue;
    const m = meses.get(f.periodo); if (!m) continue;
    const usd = Number(f.neto_usd ?? 0); m.ingresos += usd; de(f.cliente_id).ingresos += usd;
  }
  for (const k of costos) {
    const m = meses.get(mesDe(k.fecha)); if (!m) continue;
    const usd = Number(k.importe_usd ?? 0); m.costos += usd; tipos.set(tipo(k.tipo), (tipos.get(tipo(k.tipo)) ?? 0) + usd);
    if (k.cliente_id) de(k.cliente_id).costos += usd; else generales += usd;
  }
  const serie = [...meses.values()].map((m) => ({ periodo: m.periodo, ingresos: r2(m.ingresos), costos: r2(m.costos) }));
  const ingresos = suma(serie, (m) => m.ingresos); const total = suma(serie, (m) => m.costos);
  return { serie, ingresos, costos: total, usd: r2(ingresos - total), margen: ingresos > 0 ? Math.round(((ingresos - total) / ingresos) * 100) : null, generales: r2(generales),
    clientes: [...clientes.values()].map((c) => ({ cliente_id: c.cliente_id, cliente: c.cliente, ingresos: r2(c.ingresos), costos: r2(c.costos), usd: r2(c.ingresos - c.costos) })).sort((a, b) => b.usd - a.usd),
    tipos: enUsd([...tipos].map(([t, usd]) => ({ tipo: t, usd }))) };
}

/** Lo que falta cobrar según el semáforo, quién lo debe y cuánto entró cada mes. `aplicaciones` son las partes de cada cobro, con su fecha y su factura. */
export function cobranza({ periodos, facturas, saldoUsd, aplicaciones, hoy, nombre }) {
  const tramos = { verde: { n: 0, usd: 0 }, amarillo: { n: 0, usd: 0 }, rojo: { n: 0, usd: 0 } }; const peor = { verde: 0, amarillo: 1, rojo: 2 }; const clientes = new Map();
  for (const f of facturas) {
    const s = semaforo(f, hoy, { plazo_pago_dias: f.plazo_contrato }); const usd = saldoUsd(f); tramos[s.color].n += 1; tramos[s.color].usd += usd;
    const c = clientes.get(f.cliente_id) ?? { cliente_id: f.cliente_id, cliente: nombre(f.cliente_id), usd: 0, facturas: 0, dias: 0, color: 'verde' };
    c.usd += usd; c.facturas += 1; c.dias = Math.max(c.dias, s.dias_vencida); if (peor[s.color] > peor[c.color]) c.color = s.color; clientes.set(f.cliente_id, c);
  }
  for (const t of Object.values(tramos)) t.usd = r2(t.usd);
  const meses = new Map(periodos.map((p) => [p, 0]));
  for (const a of aplicaciones) { const p = mesDe(a.fecha_cobro); if (meses.has(p) && Number(a.total) > 0) meses.set(p, meses.get(p) + (Number(a.importe) / Number(a.total)) * Number(a.neto_usd ?? 0)); }
  return { tramos, clientes: enUsd([...clientes.values()]), cobrado: [...meses].map(([periodo, usd]) => ({ periodo, cobrado: r2(usd) })) };
}

/** Tickets por mes, y los abiertos por cliente y por técnico. `mes` pasa una fecha guardada en UTC a su mes en Argentina. */
export function servicio({ periodos, tickets, abiertos, vencido, mes }) {
  const meses = new Map(periodos.map((p) => [p, { periodo: p, abiertos: 0, resueltos: 0, medidos: 0, en_plazo: 0 }]));
  for (const t of tickets) {
    const a = t.abierto_en && meses.get(mes(t.abierto_en)); if (a) a.abiertos += 1;
    const r = t.resuelto_en && meses.get(mes(t.resuelto_en)); if (!r) continue;
    r.resueltos += 1; if (t.sla_medible && t.sla_cumplido != null) { r.medidos += 1; if (Number(t.sla_cumplido)) r.en_plazo += 1; }
  }
  const agrupar = (clave, datos) => { const m = new Map(); for (const t of abiertos) { const k = clave(t); const g = m.get(k) ?? { ...datos(t), n: 0, vencidos: 0 }; g.n += 1; if (vencido(t)) g.vencidos += 1; m.set(k, g); } return [...m.values()].sort((a, b) => b.n - a.n); };
  return { vencidos: abiertos.filter(vencido).length, sin_asignar: abiertos.filter((t) => !t.asignado_a).length,
    serie: [...meses.values()].map(({ medidos, en_plazo, ...m }) => ({ ...m, pct_sla: medidos ? Math.round((en_plazo / medidos) * 100) : null })),
    clientes: agrupar((t) => t.cliente_id, (t) => ({ cliente_id: t.cliente_id, cliente: t.nombre_comercial || t.cliente })), tecnicos: agrupar((t) => t.asignado_a ?? 0, (t) => ({ tecnico: t.tecnico ?? 'Sin asignar' })) };
}

/** Cuánto de lo que imprimen los clientes pasa por JustPrint, y dónde se gana o se pierde. Solo compara clientes con los dos lados conocidos. */
export function impresion({ clientes, serie, parque }) {
  const ambos = clientes.filter((c) => c.paginas_por_mes != null && c.otras_por_mes != null); const nuestras = suma(ambos, (c) => c.paginas_por_mes); const otras = suma(ambos, (c) => c.otras_por_mes);
  const corto = (c) => ({ cliente_id: c.id, cliente: c.nombre, paginas: c.paginas_por_mes, otras: c.otras_por_mes, impresoras: c.otras, cambio: c.cambio });
  return { serie, parque, parte: nuestras + otras > 0 ? Math.round((nuestras / (nuestras + otras)) * 100) : null, nuestras, otras, medidos: ambos.length,
    crecer: clientes.filter((c) => c.otras_por_mes > 0).sort((a, b) => b.otras_por_mes - a.otras_por_mes).slice(0, 10).map(corto),
    cambian: clientes.filter((c) => c.cambio != null && Math.abs(c.cambio) >= 15).sort((a, b) => a.cambio - b.cambio).slice(0, 10).map(corto) };
}

/** Prospectos abiertos por etapa y los próximos pasos, los atrasados primero. */
export function ventas({ etapas, leads, hoy }) {
  const vivos = leads.filter((l) => !['ganado', 'perdido'].includes(l.etapa)); const valor = (l) => Number(l.valor_estimado_usd ?? 0);
  return { usd: suma(vivos, valor), prospectos: vivos.length,
    etapas: etapas.filter(([k]) => !['ganado', 'perdido'].includes(k)).map(([k, t]) => { const l = vivos.filter((x) => x.etapa === k); return { etapa: t, n: l.length, usd: suma(l, valor) }; }),
    proximos: vivos.filter((l) => l.proxima_accion_fecha).map((l) => ({ id: l.id, empresa: l.empresa, accion: l.proxima_accion || 'Seguimiento', fecha: aDia(l.proxima_accion_fecha), vencida: aDia(l.proxima_accion_fecha) < hoy, usd: valor(l), responsable: l.responsable ?? null }))
      .sort((a, b) => a.fecha.localeCompare(b.fecha)).slice(0, 8) };
}
