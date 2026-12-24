// Tablero de Dirección: un indicador por tema del negocio y, al tocarlo, su detalle. Todo sale de una sola respuesta, así el zoom es inmediato.
import { menuDe } from './menu.js';

/** Reparte `items` ({ valor }) en un rectángulo de `W` × `H` con piezas lo más cuadradas posible. Devuelve cada uno con x, y, w, h. */
export function mosaico(items, W, H) {
  const total = items.reduce((s, i) => s + i.valor, 0); if (!total) return [];
  const areas = items.map((i) => ({ ...i, area: (i.valor / total) * W * H })); const salida = []; let x = 0; let y = 0; let w = W; let h = H; let fila = [];
  const peor = (f, lado) => { const s = f.reduce((t, i) => t + i.area, 0); return Math.max(...f.map((i) => Math.max((lado * lado * i.area) / (s * s), (s * s) / (lado * lado * i.area)))); };
  const cerrar = () => {
    const s = fila.reduce((t, i) => t + i.area, 0); const parado = w >= h; const lado = parado ? h : w; const grosor = s / lado; let p = 0;
    for (const i of fila) { const largo = i.area / grosor; salida.push({ ...i, x: parado ? x : x + p, y: parado ? y + p : y, w: parado ? grosor : largo, h: parado ? largo : grosor }); p += largo; }
    if (parado) { x += grosor; w -= grosor; } else { y += grosor; h -= grosor; } fila = [];
  };
  for (const i of areas) { const lado = Math.min(w, h); if (fila.length && peor([...fila, i], lado) > peor(fila, lado)) cerrar(); fila.push(i); }
  if (fila.length) cerrar();
  return salida;
}

export function crearDireccion(U) {
  const { h, api, usd, fecha, chip, encabezado, estado, nombreMes, mesCorto, graficos, grafico, bloqueSla, navegar, vistas, kpiTarjeta } = U;
  const num = (n) => Number(n ?? 0).toLocaleString('es-AR'); const plural = (n, uno, varios) => `${num(n)} ${n === 1 ? uno : varios}`;
  const S1 = 'var(--serie-1)'; const S2 = 'var(--serie-2)'; const S3 = 'var(--serie-3)'; const DEUDA = { rojo: 'var(--r)', amarillo: 'var(--a)', verde: 'var(--v)' };
  const TEMAS = { facturacion: ['Facturado', 'facturacion', 'facturacion'], cobranzas: ['Por cobrar', 'cobranzas', 'cobranzas'], resultado: ['Resultado', 'costos', 'costos'], servicio: ['Servicio', 'tickets', 'tickets'],
    equipos: ['Equipos', 'equipos', 'equipos'], monitoreo: ['Monitoreo', 'evolucion', 'contadores'], ventas: ['Ventas', 'hunting', 'hunting'], clientes: ['Clientes', 'clientes', 'clientes'] }; // título, pantalla que abre, módulo
  const pantallas = () => menuDe(estado.me).flatMap((g) => g.pantallas); const oculto = (m) => estado.me.config?.modulos_ocultos?.includes(m);
  let previo = null; // la última respuesta, para que entrar y salir de un tema no espere a la red

  async function traer(fresco) {
    let alcance = 'facturan'; try { if (localStorage.getItem('jp_alcance') === 'todos') alcance = 'todos'; } catch { /* sin almacenamiento */ }
    if (!fresco && previo && previo.alcance === alcance && previo.yo === estado.me.id && Date.now() - previo.en < 60000) return previo.t;
    const t = await api(`/api/tableros/direccion?alcance=${alcance}`); previo = { t, alcance, yo: estado.me.id, en: Date.now() }; return t;
  }

  /* ---------- piezas ---------- */
  /** Una fila por nombre con su barra. `items`: { nombre, valor, texto, color, href, nota }. Los negativos van en rojo. */
  function renglones(items, vacio = 'Sin datos todavía.') {
    if (!items.length) return h('p', { class: 'apoyo' }, vacio);
    const max = Math.max(1, ...items.map((i) => Math.abs(i.valor)));
    return h('ul', { class: 'lista medidas' }, items.map((i) => h('li', null,
      h('div', null, i.href ? h('a', { href: i.href }, i.nombre) : h('span', null, i.nombre), h('b', null, i.texto ?? num(i.valor))), i.nota && h('div', { class: 'apoyo' }, i.nota),
      h('div', { class: 'barrita' }, h('span', { style: `width:${Math.round((Math.abs(i.valor) / max) * 100)}%;background:${i.valor < 0 ? 'var(--r)' : i.color ?? S1}` })))));
  }
  const plegar = (items, vacio, tope = 8) => (items.length <= tope ? renglones(items, vacio) : [renglones(items.slice(0, tope)), h('details', { class: 'plegable' }, h('summary', null, `Ver ${items.length - tope} más`), renglones(items.slice(tope)))]);
  /** Una barra partida, con el detalle de cada parte abajo. `partes`: [nombre, valor, color, texto]. */
  function segmentos(partes) {
    const total = partes.reduce((s, [, v]) => s + v, 0);
    return h('div', { class: 'segmentos' }, h('div', { class: 'tira' }, total ? partes.filter(([, v]) => v > 0).map(([n, v, c, t]) => h('i', { style: `flex:${v} 1 0;background:${c}`, title: `${n}: ${t ?? num(v)}` })) : null),
      h('div', { class: 'leyenda' }, partes.map(([n, v, c, t]) => h('span', null, h('i', { style: `background:${c}` }), n, h('b', null, t ?? num(v))))));
  }
  function aro(pct, texto) {
    const r = 34; const largo = 2 * Math.PI * r;
    return h('svg', { class: 'aro', viewBox: '0 0 84 84', role: 'img', 'aria-label': `${pct}%` }, h('circle', { cx: 42, cy: 42, r, fill: 'none', stroke: 'var(--borde)', 'stroke-width': 9 }),
      pct > 0 && h('circle', { cx: 42, cy: 42, r, fill: 'none', stroke: S2, 'stroke-width': 9, 'stroke-linecap': 'round', 'stroke-dasharray': `${(largo * Math.min(100, pct)) / 100} ${largo}`, transform: 'rotate(-90 42 42)' }),
      h('text', { x: 42, y: 47, 'text-anchor': 'middle', 'font-size': 16, 'font-weight': 700, fill: 'var(--tinta)' }, texto));
  }
  const chispa = (serie, nombre) => graficos.chispa(serie, { nombre, llenar: true });
  const tarjeta = (titulo, ...hijos) => h('div', { class: 'tarjeta' }, h('h2', null, titulo), hijos);
  const deudas = (c) => segmentos([['Muy vencido', c.tramos.rojo.usd, DEUDA.rojo, usd(c.tramos.rojo.usd)], ['Vencido', c.tramos.amarillo.usd, DEUDA.amarillo, usd(c.tramos.amarillo.usd)], ['En plazo', c.tramos.verde.usd, DEUDA.verde, usd(c.tramos.verde.usd)]]);
  const leyendaFact = (t) => graficos.leyenda([[S1, 'Facturado'], [S2, 'Cobrado'], ...(t.serie.some((s) => s.sin_comprobante) ? [['var(--serie-n)', 'Cuentas sin comprobante (aparte)']] : [])]);
  const vencimientos = (t) => (t.por_vencer.length ? h('ul', { class: 'lista' }, t.por_vencer.map((c) => {
    const dias = Math.round((Date.parse(c.vence) - Date.now()) / 86400000);
    return h('li', null, h('div', null, h('a', { href: `#/contratos/${c.id}` }, c.cliente), h('div', { class: 'apoyo' }, `${c.contrato} · ${usd(c.usd)} por mes`)), chip(dias < 0 ? `Venció ${fecha(c.vence)}` : fecha(c.vence), dias < 60 ? 'malo' : dias < 120 ? 'aviso' : 'mudo'));
  })) : h('p', { class: 'apoyo' }, 'Ninguno vence en los próximos seis meses.'));
  function mapa(t) {
    const movil = window.innerWidth < 600; const [W, H] = movil ? [100, 150] : [100, 38];
    if (!t.abonos.length) return h('p', { class: 'apoyo' }, 'Todavía no hay contratos con abono.');
    return h('div', { class: 'mosaico', style: `aspect-ratio:${W}/${H}` }, mosaico(t.abonos.map((a) => ({ ...a, valor: a.usd })), W, H).map((c, i) => h('a', { class: 'mapa-cliente', href: `#/clientes/${c.cliente_id}`, title: `${c.cliente}: ${usd(c.usd)} por mes`,
      style: `--orden:${i};left:${c.x}%;top:${(c.y / H) * 100}%;width:${c.w}%;height:${(c.h / H) * 100}%` }, h('span', null, h('b', { class: 'nombre-cliente' }, c.cliente), h('small', null, usd(c.usd))))));
  }

  const plazos = (t) => { const v = t.servicio.vencidos; return h('div', { class: 'chips' }, chip(v ? `${v} fuera de plazo` : 'Todo en plazo', v ? 'malo' : 'ok'), chip(plural(t.tickets.abiertos, 'abierto', 'abiertos')), t.servicio.sin_asignar > 0 && chip(`${t.servicio.sin_asignar} sin asignar`, 'aviso')); };

  /* ---------- lo que dice cada indicador ---------- */
  const ultimo = (t) => { const i = t.serie.findLastIndex((s) => s.facturado > 0); return i < 0 ? [t.serie.at(-1), null] : [t.serie[i], t.serie[i - 1] ?? null]; };
  const dolar = (t) => t.cotizacion && ` · dólar BNA ${t.cotizacion.valor.toLocaleString('es-AR', { minimumFractionDigits: 2 })} (${fecha(t.cotizacion.fecha)})`;
  const enVista = (t) => (vistas.vista() === 'negocio' ? t.resultado.negocio : t.resultado); // el Resultado sigue la vista de costos elegida
  const cifra = {
    facturacion: (t) => { const [m, a] = ultimo(t); return [usd(m.facturado), `en ${nombreMes(m.periodo)}${a?.facturado ? ` · ${mesCorto(a.periodo)}: ${usd(a.facturado)}` : ''}`]; },
    cobranzas: (t) => [usd(t.por_cobrar.usd), plural(t.por_cobrar.facturas, 'factura emitida', 'facturas emitidas')],
    resultado: (t) => { const r = enVista(t); return [usd(r.usd), `${vistas.vista() === 'negocio' ? 'Negocio' : 'Contable'}, en 12 meses${r.margen == null ? '' : ` · ${String(r.margen).replace('-', '−')}% de lo facturado`}`]; },
    servicio: (t) => (t.sla.actual.pct_sla == null ? [num(t.tickets.abiertos), t.tickets.abiertos === 1 ? 'ticket abierto' : 'tickets abiertos'] : [`${t.sla.actual.pct_sla}%`, 'resuelto en plazo este mes']),
    equipos: (t) => [num(t.equipos.instalado), 'instalados'],
    monitoreo: (t) => (t.impresion.parte == null ? ['—', 'falta medir impresoras de otros'] : [`${t.impresion.parte}%`, `de las páginas pasa por JustPrint, en ${plural(t.impresion.medidos, 'cliente medido', 'clientes medidos')}`]),
    ventas: (t) => [usd(t.ventas.usd), `en juego · ${plural(t.ventas.prospectos, 'prospecto', 'prospectos')}`],
    clientes: (t) => [usd(t.abono_mensual), `de abono por mes · ${plural(t.clientes.activo, 'cliente activo', 'clientes activos')} · ${plural(t.contratos_vigentes, 'contrato vigente', 'contratos vigentes')}${t.abono_no_facturable ? ` · + ${usd(t.abono_no_facturable)} de cuentas no facturables` : ''}`],
  };
  const paginas = (t) => t.impresion.serie.map((s) => ({ periodo: s.periodo, paginas: s.negro + s.color }));
  const lugares = (t) => segmentos([['Instalados', t.equipos.instalado, S2], ['Depósito', t.equipos.deposito, 'var(--serie-n)'], ['Taller', t.equipos.reparacion, S3]]);
  const hay = (t, k) => !oculto(TEMAS[k][2]) && (k === 'resultado' ? t.resultado : k === 'monitoreo' ? t.impresion : k === 'ventas' ? t.ventas : true);

  /** Un indicador del tablero. Entero es un enlace a su detalle; su caja viaja hasta la pantalla nueva. */
  function indicador(t, k, ancho, ...hijos) {
    if (!hay(t, k)) return null; const [valor, nota] = cifra[k](t);
    return h('section', { class: `tarjeta indicador ${ancho}`, 'data-zoom': k }, h('h2', null, h('a', { href: `#/inicio/${k}` }, TEMAS[k][0])), h('div', { class: 'cifra' }, valor), h('p', { class: 'apoyo' }, nota), hijos);
  }
  function cierre(t) {
    if (!t.cierre || oculto('facturacion')) return null; const { pasos, siguiente } = t.cierre; const NOMBRES = { contadores: ['contador por cargar', 'contadores por cargar'], ajustes: ['ajuste por aplicar', 'ajustes por aplicar'], borradores: ['factura por preparar', 'facturas por preparar'], emitir: ['factura por emitir', 'facturas por emitir'], enviar: ['factura por enviar', 'facturas por enviar'], cobrar: ['factura por cobrar', 'facturas por cobrar'] };
    const listos = Object.values(pasos).filter((p) => p.estado !== 'pendiente').length; const total = Object.keys(pasos).length;
    return h('section', { class: 'tarjeta indicador' }, h('h2', null, h('a', { href: `#/cierre/${t.cierre.periodo}` }, `Cierre de ${nombreMes(t.cierre.periodo)}`)),
      h('div', { class: 'con-aro' }, aro(Math.round((listos / total) * 100), `${listos}/${total}`), h('div', null, h('b', null, siguiente ? 'Falta' : 'Mes completo'),
        h('div', { class: 'apoyo' }, Object.entries(pasos).filter(([, p]) => p.estado === 'pendiente').slice(0, 2).map(([k, p]) => h('div', null, plural(p.total - p.hechos, ...NOMBRES[k])))))));
  }

  /* ---------- pantallas ---------- */
  async function tablero(destino) {
    const t = await traer(true); const alcance = t.alcance; const [mes] = ultimo(t);
    const selector = h('div', { class: 'seg', role: 'group', 'aria-label': 'Qué cuentas incluir', style: 'margin:0' }, [['facturan', 'Solo las que se facturan'], ['todos', 'Todas las cuentas']].map(([k, tx]) => h('button', { type: 'button', class: 'pill', 'aria-pressed': String(alcance === k),
      onclick: () => { try { localStorage.setItem('jp_alcance', k); } catch { /* sin almacenamiento */ } navegar(); } }, tx)));
    const filas = [
      indicador(t, 'facturacion', 's8', h('p', { class: 'apoyo' }, `Cobrado de eso: ${usd(mes.cobrado)}`), grafico(t.serie), leyendaFact(t)),
      h('div', { class: 'pila s4' }, cierre(t), indicador(t, 'cobranzas', '', deudas(t.cobranza))),
      h('div', { class: 'terna' }, indicador(t, 'resultado', '', t.resultado && chispa(enVista(t).serie.map((s) => ({ periodo: s.periodo, paginas: Math.round(s.ingresos - s.costos) })), 'Resultado en USD')),
        indicador(t, 'servicio', '', plazos(t)),
        indicador(t, 'ventas', '', t.ventas && h('div', { class: 'chips' }, t.ventas.etapas.filter((e) => e.n).map((e) => chip(`${e.etapa} ${e.n}`, 'info'))))),
      h('section', { class: 'tarjeta indicador s8', 'data-zoom': 'clientes' }, h('h2', null, h('a', { href: '#/inicio/clientes' }, 'Clientes por abono')), h('div', { class: 'cifra' }, cifra.clientes(t)[0]), h('p', { class: 'apoyo' }, cifra.clientes(t)[1]), mapa(t)),
      h('div', { class: 'pila s4' }, indicador(t, 'equipos', '', lugares(t)), indicador(t, 'monitoreo', '', t.impresion && chispa(paginas(t)))),
      h('section', { class: 'tarjeta s6' }, h('h2', null, 'Para atender'), t.alertas.length ? t.alertas.map((a) => h('div', { class: `alerta-item ${a.nivel}` }, a.texto, h('a', { href: a.destino }, 'Ver'))) : h('p', { class: 'apoyo' }, 'Todo en orden.')),
      h('section', { class: 'tarjeta s6' }, h('h2', null, 'Contratos que vencen primero'), vencimientos(t))];
    destino.append(encabezado('Dirección', `USD netos, sin IVA${alcance === 'todos' ? ' · incluye cuentas sin comprobante' : ''}${dolar(t) || ''}`, selector), h('div', { class: 'bento' }, filas.filter(Boolean)));
  }

  const cliente = (c) => `#/clientes/${c.cliente_id}`;
  const detalle = {
    facturacion: (t) => [[grafico(t.serie, true), leyendaFact(t)],
      tarjeta('Quién aporta más, 12 meses', plegar(t.top_clientes.map((c) => ({ nombre: c.cliente, valor: c.usd, texto: usd(c.usd), href: cliente(c) })), 'Todavía no hay facturación.')),
      tarjeta('Mes a mes', h('ul', { class: 'lista' }, [...t.serie].reverse().filter((s) => s.facturado || s.sin_comprobante).map((s) => h('li', null, h('span', null, nombreMes(s.periodo)), h('div', { class: 'num' }, h('b', null, usd(s.facturado)), h('div', { class: 'apoyo' }, s.sin_comprobante ? `Sin comprobante: ${usd(s.sin_comprobante)}` : `Cobrado: ${usd(s.cobrado)}`))))),
        t.borradores.facturas > 0 && h('p', { class: 'apoyo' }, `Además hay ${plural(t.borradores.facturas, 'borrador', 'borradores')} sin emitir por ${usd(t.borradores.usd)}.`))],
    cobranzas: (t) => [deudas(t.cobranza),
      tarjeta('Quién debe', plegar(t.cobranza.clientes.map((c) => ({ nombre: c.cliente, valor: c.usd, texto: usd(c.usd), color: DEUDA[c.color], href: `${cliente(c)}/facturas`, nota: `${plural(c.facturas, 'factura', 'facturas')}${c.dias > 0 ? ` · ${plural(c.dias, 'día', 'días')} de atraso` : ' · en plazo'}` })), 'Nadie debe nada.')),
      tarjeta('Lo que entró cada mes, USD', graficos.barras(t.cobranza.cobrado, [{ clave: 'cobrado', nombre: 'Cobrado (USD)', color: S2 }], { etiqueta: 'Cobrado por mes' }))],
    resultado: (t) => { const r = enVista(t); const negocio = vistas.vista() === 'negocio'; const c = t.resultado; const meses = r.serie.map((s) => ({ periodo: s.periodo, resultado: Math.round(s.ingresos - s.costos) })); const abajo = meses.filter((m) => m.resultado < 0);
      const clientes = [...r.clientes.map((x) => ({ nombre: x.cliente, valor: x.usd, texto: usd(x.usd), color: S2, href: `${cliente(x)}/negocio`, nota: `Ingresos ${usd(x.ingresos)} · costos ${usd(x.costos)}` })), ...(Math.round(r.generales) ? [{ nombre: 'Flota y generales (sin cliente)', valor: -r.generales, texto: usd(-r.generales), color: S2 }] : [])].sort((a, b) => b.valor - a.valor);
      return [[h('div', { class: 'rejilla kpis', style: 'margin:16px 0' }, kpiTarjeta('Ingresos', usd(r.ingresos), 'igual en las dos vistas'), kpiTarjeta('Costos', usd(r.costos), negocio ? 'con equipos enteros' : 'con cuotas'), kpiTarjeta('Costo residual hoy', usd(c.residual), plural(c.equipos_residual, 'equipo', 'equipos')), kpiTarjeta(negocio ? 'En la vista Contable' : 'En la vista Negocio', usd((negocio ? c : c.negocio).usd), 'resultado de los mismos meses')),
        h('h2', null, 'Resultado por mes, en USD'), graficos.barras(meses, [{ clave: 'resultado', nombre: 'Resultado', color: S2, negativo: 'var(--r)' }], { etiqueta: 'Resultado por mes', amplio: true }),
        h('p', { class: 'apoyo' }, abajo.length ? `Bajo cero en ${abajo.map((m) => nombreMes(m.periodo)).join(', ').replace(/, ([^,]*)$/, ' y $1')}: los costos superaron a los ingresos${negocio ? '. En esta vista suele pasar cuando se compra un equipo.' : '.'}` : 'Ningún mes quedó bajo cero.'),
        c.equipos_sin_costo > 0 && h('p', { class: 'apoyo' }, `${plural(c.equipos_sin_costo, 'equipo no tiene', 'equipos no tienen')} costo cargado: el resultado real es menor. `, h('a', { href: '#/flota' }, 'Revisar'))],
      tarjeta('Lo que deja cada cliente', plegar(clientes), h('p', { class: 'apoyo' }, 'Los costos de flota y generales restan en el total, pero no se le cargan a ningún cliente.')),
      h('div', null, tarjeta('Ingresos y costos por mes', graficos.barras(r.serie.map((s) => ({ periodo: s.periodo, ingresos: Math.round(s.ingresos), costos: Math.round(s.costos) })), [{ clave: 'ingresos', nombre: 'Ingresos', color: S1 }, { clave: 'costos', nombre: 'Costos', color: S3 }], { etiqueta: 'Ingresos y costos por mes' }), graficos.leyenda([[S1, `Ingresos ${usd(r.ingresos)}`], [S3, `Costos ${usd(r.costos)}`]])),
      tarjeta('En qué se gasta', renglones(r.tipos.map((x) => ({ nombre: x.tipo, valor: x.usd, texto: usd(x.usd), color: S3 })), 'Sin costos en 12 meses.')))]; },
    servicio: (t) => { const s = t.servicio; const medidos = s.serie.filter((m) => m.pct_sla != null); return [[plazos(t), graficos.barras(s.serie, [{ clave: 'abiertos', nombre: 'Abiertos', color: S1 }, { clave: 'resueltos', nombre: 'Resueltos', color: S2 }], { etiqueta: 'Tickets por mes', entero: true, amplio: true }), graficos.leyenda([[S1, 'Abiertos'], [S2, 'Resueltos']])],
      tarjeta('Abiertos por cliente', plegar(s.clientes.map((c) => ({ nombre: c.cliente, valor: c.n, color: c.vencidos ? 'var(--r)' : S1, href: `${cliente(c)}/servicio`, nota: c.vencidos ? `${c.vencidos} fuera de plazo` : null })), 'Sin tickets abiertos.')),
      tarjeta('Abiertos por técnico', renglones(s.tecnicos.map((c) => ({ nombre: c.tecnico, valor: c.n, nota: c.vencidos ? `${c.vencidos} fuera de plazo` : null, color: c.vencidos ? 'var(--r)' : S1 })), `Sin tickets abiertos. ${t.tickets.cerrados_30_dias} cerrados en 30 días.`),
        medidos.length > 0 && [h('h2', { class: 'segundo' }, 'Resuelto en plazo por mes'), renglones(medidos.slice(-6).reverse().map((m) => ({ nombre: nombreMes(m.periodo), valor: m.pct_sla, texto: `${m.pct_sla}%`, color: S2 })))]),
      bloqueSla(t.sla),
      tarjeta(`Los que llevan más tiempo abiertos (${t.tickets.lista.length} de ${t.tickets.abiertos})`, h('ul', { class: 'lista' }, t.tickets.lista.map((k) => h('li', null, h('div', null, h('a', { href: `#/tickets/${k.id}` }, `${k.numero} · ${k.cliente}`), h('div', { class: 'apoyo' }, k.asunto)), chip(k.prioridad, k.prioridad === 'urgente' ? 'malo' : k.prioridad === 'alta' ? 'aviso' : 'mudo')))))]; },
    equipos: (t) => [lugares(t), t.impresion && tarjeta('Páginas por mes', graficos.barras(t.impresion.serie, [{ clave: 'negro', nombre: 'Negro', color: S1 }, { clave: 'color', nombre: 'Color', color: S3 }], { etiqueta: 'Páginas por mes', apilado: true }), graficos.leyenda([[S1, 'Negro'], [S3, 'Color']])),
      tarjeta('Instalados por marca', renglones(t.equipos.marcas.map((m) => ({ nombre: m.marca, valor: m.n, color: S2 }))))],
    monitoreo: (t) => { const m = t.impresion; return [[segmentos([['JustPrint', m.nuestras, S1, `${num(m.nuestras)} páginas por mes`], ['Otras', m.otras, S3, `${num(m.otras)} páginas por mes`]]), h('h2', { class: 'segundo' }, 'Impresoras en los clientes'),
      graficos.barras(m.parque, [{ clave: 'nuestras', nombre: 'De JustPrint', color: S1 }, { clave: 'otras', nombre: 'De otros', color: S3 }], { etiqueta: 'Impresoras por mes', entero: true, apilado: true, amplio: true }), graficos.leyenda([[S1, 'De JustPrint'], [S3, 'De otros']])],
    tarjeta('Dónde se puede crecer', renglones(m.crecer.map((c) => ({ nombre: c.cliente, valor: c.otras, texto: `${num(c.otras)} páginas`, color: S3, href: `${cliente(c)}/monitoreo`, nota: `Por mes, en ${plural(c.impresoras, 'impresora de otro', 'impresoras de otros')}` })), 'Todavía no se detectaron páginas en impresoras de otros.')),
    tarjeta('Quién cambió su consumo', renglones(m.cambian.map((c) => ({ nombre: c.cliente, valor: c.cambio, texto: `${c.cambio > 0 ? '+' : ''}${c.cambio}%`, color: 'var(--v)', href: `${cliente(c)}/monitoreo` })), 'Ningún cliente cambió 15% o más.'))]; },
    ventas: (t) => [renglones(t.ventas.etapas.map((e) => ({ nombre: `${e.etapa} (${e.n})`, valor: e.usd, texto: usd(e.usd) }))),
      tarjeta('Próximos pasos', t.ventas.proximos.length ? h('ul', { class: 'lista' }, t.ventas.proximos.map((l) => h('li', null, h('div', null, h('b', null, l.empresa), h('div', { class: 'apoyo' }, [l.accion, l.responsable, usd(l.usd)].filter(Boolean).join(' · '))), chip(fecha(l.fecha), l.vencida ? 'malo' : 'mudo')))) : h('p', { class: 'apoyo' }, 'No hay acciones agendadas.')),
      tarjeta('Contratos que vencen primero', vencimientos(t))],
    clientes: (t) => [mapa(t), tarjeta('Más ingresos, 12 meses', plegar(t.top_clientes.map((c) => ({ nombre: c.cliente, valor: c.usd, texto: usd(c.usd), href: cliente(c) })), 'Todavía no hay facturación.')), tarjeta('Contratos que vencen primero', vencimientos(t))],
  };

  async function tema(destino, k) {
    const t = await traer(false); if (!hay(t, k)) { location.replace('#/inicio'); return; }
    const caja = h('div'); destino.append(caja); pintarTema(caja, k, t);
  }
  function pintarTema(caja, k, t) {
    const [titulo, ruta] = TEMAS[k]; const abre = pantallas().find((p) => p.ruta === ruta); const [principal, ...resto] = detalle[k](t); const [valor, nota] = cifra[k](t);
    caja.append(h('div', { class: 'volver' }, h('a', { href: '#/inicio' }, '‹ Tablero'), abre && h('a', { class: 'btn', href: `#/${ruta}` }, `Abrir ${abre.texto}`)),
      h('section', { class: 'tarjeta ampliado', 'data-zoom': k }, h('h1', null, titulo), k === 'resultado' && vistas.selector({ negocio: 'Ingresos menos lo que pusiste, con las compras de equipos enteras.', contable: 'Ingresos menos lo que se consumió, con los equipos en cuotas.' }, (v) => { caja.replaceChildren(); pintarTema(caja, k, t); caja.querySelector(`.vista [data-v=${v}]`)?.focus({ preventScroll: true }); }),
        h('div', { class: 'cifra' }, valor), h('p', { class: 'apoyo' }, nota), principal), h('div', { class: 'rejilla dos-iguales sueltas detalle' }, resto.filter(Boolean)));
  }

  return { vistaDireccion: (destino, k) => (Object.hasOwn(TEMAS, k ?? '') ? tema(destino, k) : tablero(destino)) };
}
