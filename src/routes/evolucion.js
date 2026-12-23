// Evolución de los clientes: cuánto imprimen, cuántos equipos nuestros tienen y qué impresoras de otros hay en su red.
import { aDia, hoy } from '../lib/fechas.js';
import { clientesVisibles, puedeVerCliente } from '../lib/contexto.js';
import { lecturasAjenas, parqueAjeno } from '../lib/agentes.js';
import { lineaDeParque, paginasDeEquipo, parquePorMes, tendencia, yaNoEsta } from '../lib/historia.js';
import { requerirPermiso, requerirSesion } from '../plugins/auth.js';
import { consumoPorPeriodo, datosContadores, ultimosPeriodos } from './cliente_panel.js';

/** La última toma que mandó cada cliente, para saber si una impresora de otro dejó de verse o si todavía no hubo tomas. */
const ultimasTomas = async (db, ids) => new Map((ids.length ? await db('lecturas_agente as l').join('agentes_contadores as a', 'a.id', 'l.agente_id').whereNull('a.deleted_at').whereIn('a.cliente_id', ids)
  .groupBy('a.cliente_id').select('a.cliente_id').max({ f: 'l.fecha' }) : []).map((x) => [x.cliente_id, aDia(x.f)]));

function resumir(asigs, porEquipo, otras, toma, periodos) {
  const serie = consumoPorPeriodo(asigs, porEquipo, periodos); const parque = parquePorMes(periodos, asigs, otras, toma);
  const presentes = otras.filter((x) => !yaNoEsta(x, toma)); const t = tendencia(serie);
  const deOtros = presentes.some((x) => x.paginas_por_mes != null) ? presentes.reduce((s, x) => s + (x.paginas_por_mes ?? 0), 0) : null;
  return { serie, parque, paginas_por_mes: t.por_mes, cambio: t.cambio, equipos: new Set(asigs.filter((a) => !a.hasta).map((a) => a.equipo_id)).size, equipos_antes: parque[0].nuestras,
    otras: presentes.length, otras_por_mes: deOtros, ultima_toma: toma ?? null,
    // De todo lo que imprime el cliente, cuánto sale por equipos nuestros. Solo si se conocen los dos lados.
    parte: t.por_mes != null && deOtros != null && t.por_mes + deOtros > 0 ? Math.round((t.por_mes / (t.por_mes + deOtros)) * 100) : null };
}

/** Todos los clientes que esa persona puede ver (`visibles`: null = todos), con su año de uso, y el total por mes. */
export async function evolucionDeClientes(db, visibles) {
  const periodos = ultimosPeriodos(hoy(), 12);
  const { asigs, porEquipo } = await datosContadores(db, visibles);
  const otras = parqueAjeno(await lecturasAjenas(db, visibles));
  const ids = [...new Set([...asigs.filter((a) => !a.hasta || aDia(a.hasta) >= `${periodos[0]}-01`).map((a) => a.cliente_id), ...otras.map((x) => x.cliente_id)])];
  const [clientes, tomas] = await Promise.all([ids.length ? db('clientes').whereIn('id', ids).whereNull('deleted_at').select('id', 'razon_social', 'nombre_comercial') : [], ultimasTomas(db, ids)]);
  const agrupar = (l) => l.reduce((m, x) => { if (!m.has(x.cliente_id)) m.set(x.cliente_id, []); m.get(x.cliente_id).push(x); return m; }, new Map());
  const mios = agrupar(asigs); const ajenas = agrupar(otras);
  const total = new Map(periodos.map((p) => [p, { serie: { periodo: p, negro: 0, color: 0 }, parque: { periodo: p, nuestras: 0, otras: 0 } }]));
  const lista = clientes.map((c) => {
    const { parque, serie, ...r } = resumir(mios.get(c.id) ?? [], porEquipo, ajenas.get(c.id) ?? [], tomas.get(c.id), periodos);
    for (const x of serie) { const t = total.get(x.periodo).serie; t.negro += x.negro; t.color += x.color; } for (const x of parque) { const t = total.get(x.periodo).parque; t.nuestras += x.nuestras; t.otras += x.otras; }
    return { id: c.id, nombre: c.nombre_comercial || c.razon_social, ...r, serie: serie.map((s) => ({ periodo: s.periodo, paginas: s.negro + s.color })) };
  }).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return { periodos, clientes: lista, total: { serie: [...total.values()].map((x) => x.serie), parque: [...total.values()].map((x) => x.parque) } };
}

export default async function rutasEvolucion(app, { db }) {
  const ver = [requerirSesion(db), requerirPermiso('contadores.ver')];

  app.get('/api/evolucion', { preHandler: ver }, async (req) => {
    const { total, ...r } = await evolucionDeClientes(db, await clientesVisibles(db, req.ctx)); return r;
  });

  app.get('/api/clientes/:id/evolucion', { preHandler: ver }, async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || !(await puedeVerCliente(db, req.ctx, id)) || !(await db('clientes').where({ id }).whereNull('deleted_at').first())) return reply.code(404).send({ error: 'no_encontrado' });
    const periodos = ultimosPeriodos(hoy(), 12);
    const { asigs, porEquipo } = await datosContadores(db, id);
    const otras = parqueAjeno(await lecturasAjenas(db, [id])); const toma = (await ultimasTomas(db, [id])).get(id);
    const equipos = new Map();
    for (const a of asigs) { if (!equipos.has(a.equipo_id)) equipos.set(a.equipo_id, []); equipos.get(a.equipo_id).push(a); }
    return {
      periodos, color: asigs.some((a) => a.tipo === 'color'), ...resumir(asigs, porEquipo, otras, toma, periodos),
      nuestros: [...equipos.values()].map((l) => {
        const a = l.reduce((x, y) => (aDia(y.desde) > aDia(x.desde) ? y : x));
        return { id: a.equipo_id, marca: a.marca, modelo: a.modelo, serie: a.numero_serie, sede: a.sede, desde: aDia(a.desde), hasta: aDia(a.hasta), instalado: l.some((x) => !x.hasta),
          paginas: paginasDeEquipo(l, porEquipo.get(a.equipo_id) ?? [], periodos).map((p) => ({ periodo: p.periodo, paginas: p.negro + p.color })) };
      }).sort((a, b) => Number(b.instalado) - Number(a.instalado) || (a.desde < b.desde ? 1 : -1)),
      de_otros: otras.map((x) => ({ ...x, presente: !yaNoEsta(x, toma) })),
      linea: lineaDeParque(asigs, otras, toma).slice(0, 80),
    };
  });
}
