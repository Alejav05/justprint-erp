// La historia de un equipo y del parque de impresoras de un cliente, armada con lo que ya guardan los demás módulos.
import { aDia, json } from './fechas.js';
import { consumoPeriodo } from './contadores.js';
import { ERRORES } from './monitoreo.js';

const dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const nombreCliente = (x) => x.nombre_comercial || x.razon_social;
/** Lo más nuevo primero. En el mismo día se respeta el orden en que se armó la lista. */
const porFecha = (l) => l.filter((x) => x.fecha).sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0));

/** Páginas por mes de un equipo, sumando los clientes por los que pasó. Las lecturas posteriores al retiro no cuentan para el cliente anterior. */
export function paginasDeEquipo(asigs, lecturas, periodos) {
  return periodos.map((periodo) => {
    const s = { periodo, negro: 0, color: 0 };
    for (const a of asigs) {
      const desde = aDia(a.desde); const hasta = aDia(a.hasta);
      if (desde > `${periodo}-31` || (hasta && hasta < `${periodo}-01`)) continue;
      const k = consumoPeriodo(lecturas.filter((l) => l.fecha >= desde && (!hasta || l.fecha <= hasta)), periodo, { ...a, desde });
      if (k) { s.negro += k.negro; s.color += k.color; }
    }
    return s;
  });
}

/** Los errores que informó el equipo, juntando los días seguidos en un solo episodio. `estados`: del más viejo al más nuevo. */
export function episodiosDeError(estados) {
  const abiertos = new Map(); const lista = [];
  for (const e of estados) {
    for (const clave of e.errores) {
      const x = abiertos.get(clave);
      if (x && dias(x.hasta, e.fecha) <= 2) { x.hasta = e.fecha; x.dias += 1; } else { const n = { clave, texto: ERRORES[clave] ?? clave, desde: e.fecha, hasta: e.fecha, dias: 1 }; abiertos.set(clave, n); lista.push(n); }
    }
  }
  return lista;
}

/** Niveles de toner y tinta por día, una serie por insumo. */
export function nivelesDeToner(estados) {
  const series = new Map();
  for (const e of estados) for (const i of e.insumos) {
    if (!['toner', 'tinta'].includes(i.tipo) || i.nivel == null) continue;
    const k = i.color ?? i.nombre;
    if (!series.has(k)) series.set(k, { color: i.color ?? null, nombre: i.nombre, puntos: [] });
    series.get(k).puntos.push({ fecha: e.fecha, nivel: i.nivel });
  }
  return [...series.values()];
}

export const normalizarEstado = (x) => ({ ...x, fecha: aDia(x.fecha), errores: json(x.errores, []) ?? [], insumos: json(x.insumos, []) ?? [] });

const HABITUAL = /^(Instalación en cliente|Retiro del cliente)$/;
/**
 * Todo lo que le pasó a un equipo, en una sola lista. Cada movimiento de depósito se junta con la instalación o el retiro
 * del mismo día, para no contar dos veces lo mismo.
 */
export function lineaDeEquipo({ equipo, asignaciones = [], movimientos = [], tickets = [], insumos = [], errores = [] }) {
  const lugar = [];
  for (const a of asignaciones) {
    const donde = nombreCliente(a); const cliente = a.cliente_id ? `#/clientes/${a.cliente_id}` : null;
    if (a.hasta) lugar.push({ fecha: aDia(a.hasta), tipo: 'lugar', clase: 'retiro', titulo: `Retirado de ${donde}`, enlace: cliente, contador: a.contador_final_negro, detalle: [] });
    lugar.push({ fecha: aDia(a.desde), tipo: 'lugar', clase: 'instalacion', titulo: `Instalado en ${donde}`, enlace: cliente, contador: a.contador_inicial_negro, detalle: [a.sede, a.reemplaza_serie && `reemplazó a ${a.reemplaza_serie}`] });
  }
  const sueltos = [];
  for (const m of movimientos) {
    const fecha = aDia(m.fecha); const motivo = m.motivo ?? 'Movimiento';
    const clase = /^(Instalación|Reemplaza a)/.test(motivo) || (m.origen && !m.destino) ? 'instalacion' : /^(Retiro|Reemplazo)/.test(motivo) || (m.destino && !m.origen) ? 'retiro' : null;
    // El movimiento guarda la hora en UTC y la asignación el día en Argentina: puede haber uno de diferencia.
    const par = clase && lugar.find((x) => x.clase === clase && !x.pareado && Math.abs(dias(x.fecha, fecha)) <= 1);
    if (par) { par.pareado = true; par.usuario = m.usuario ?? null; if (m.destino) par.detalle.unshift(`a ${m.destino}`); if (!HABITUAL.test(motivo) && !/^Reemplaza a/.test(motivo)) par.detalle.push(motivo); } else sueltos.push({ fecha, tipo: 'lugar', titulo: motivo, detalle: [m.destino && `a ${m.destino}`], usuario: m.usuario ?? null });
  }
  return porFecha([
    ...sueltos,
    ...lugar.map(({ clase, pareado, contador, ...x }) => ({ ...x, detalle: [...x.detalle, contador != null && `contador ${Number(contador).toLocaleString('es-AR')}`] })),
    ...tickets.map((t) => ({ fecha: aDia(t.abierto_en), tipo: 'servicio', titulo: t.asunto, enlace: `#/tickets/${t.id}`, detalle: [t.numero], estado: t.estado })),
    ...insumos.map((i) => ({ fecha: aDia(i.fecha), tipo: 'insumo', titulo: `${i.cantidad} × ${i.descripcion}`, enlace: `#/${i.tipo_remito === 'servicio' ? 'conformidades' : 'remitos'}/${i.remito_id}`, detalle: [`Remito ${i.numero}`] })),
    ...errores.map((x) => ({ fecha: x.desde, tipo: 'error', titulo: x.texto, detalle: [x.dias > 1 && `${x.dias} días seguidos`] })),
    ...(equipo?.fecha_adquisicion ? [{ fecha: aDia(equipo.fecha_adquisicion), tipo: 'lugar', titulo: 'Comprado', detalle: [] }] : []),
  ]).map((x) => ({ ...x, detalle: x.detalle.filter(Boolean).join(' · ') || null }));
}

/** Días sin aparecer, contra la última toma del cliente, para considerar que una impresora de otro ya no está. */
export const DIAS_AUSENTE = 45;
export const yaNoEsta = (x, ultimaToma) => Boolean(ultimaToma) && dias(x.visto_ultimo, ultimaToma) > DIAS_AUSENTE;

/** Cuántas impresoras tuvo el cliente cada mes: las nuestras instaladas al cierre y las de otros que se vieron en su red. */
export function parquePorMes(periodos, asigs, otras, ultimaToma) {
  return periodos.map((periodo) => {
    const ini = `${periodo}-01`; const fin = `${periodo}-31`;
    return { periodo,
      nuestras: new Set(asigs.filter((a) => aDia(a.desde) <= fin && (!a.hasta || aDia(a.hasta) > fin)).map((a) => a.equipo_id)).size,
      otras: otras.filter((x) => x.visto_primero <= fin && (x.visto_ultimo >= ini || !yaNoEsta(x, ultimaToma))).length };
  });
}

/** Cuánto cambió el uso: promedio de los últimos 3 meses cerrados contra los 3 anteriores, en %. Null si faltan tomas para comparar. */
export function tendencia(serie) {
  const cerrados = serie.slice(0, -1); const prom = (l) => { const c = l.filter((s) => s.equipos > 0); return c.length >= 2 ? c.reduce((t, s) => t + s.negro + s.color, 0) / c.length : null; };
  const ahora = prom(cerrados.slice(-3)); const antes = prom(cerrados.slice(-6, -3));
  return { por_mes: ahora == null ? null : Math.round(ahora), cambio: ahora == null || !antes ? null : Math.round((ahora / antes - 1) * 100) };
}

/** Qué cambió en las impresoras de un cliente: las nuestras que entraron y salieron, y las de otros que aparecieron o dejaron de verse. */
export function lineaDeParque(asigs, otras, ultimaToma) {
  const nombre = (x) => [x.marca, x.modelo].filter(Boolean).join(' ') || 'Impresora sin identificar';
  return porFecha([
    ...asigs.flatMap((a) => {
      const base = { tipo: 'nuestra', enlace: `#/equipos/${a.equipo_id}`, detalle: [a.numero_serie, a.sede].filter(Boolean).join(' · ') };
      return [{ ...base, fecha: aDia(a.desde), titulo: `Instalamos ${nombre(a)}` }, ...(a.hasta ? [{ ...base, fecha: aDia(a.hasta), titulo: `Retiramos ${nombre(a)}` }] : [])];
    }),
    ...otras.flatMap((x) => {
      const base = { tipo: 'otra', detalle: x.numero_serie ?? x.ip ?? null };
      return [{ ...base, fecha: x.visto_primero, titulo: `Apareció ${nombre(x)}` }, ...(yaNoEsta(x, ultimaToma) ? [{ ...base, fecha: x.visto_ultimo, titulo: `Dejó de verse ${nombre(x)}` }] : [])];
    }),
  ]);
}
