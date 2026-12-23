import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CREAR, GRUPOS, crearDe, esFicha, menuDe, ubicar } from '../public/menu.js';
import { accionesDeEquipo } from '../public/equipo.js';

const todos = [...new Set([...GRUPOS.flatMap((g) => g.pantallas), ...CREAR].flatMap((p) => [p.permiso, ...(p.alguno ?? [])]).filter(Boolean)), 'importes.ver'];
const persona = (permisos, extra = {}) => ({ permisos, areas: [], config: { modulos_ocultos: [] }, ...extra });
const rutas = (me) => menuDe(me).flatMap((g) => g.pantallas.map((p) => p.ruta));

test('el menú tiene 9 entradas y conserva todas las pantallas que había', () => {
  const me = persona(todos);
  assert.equal(menuDe(me).length, 9);
  for (const r of ['inicio', 'notificaciones', 'clientes', 'hunting', 'contratos', 'cotizador', 'tickets', 'conformidades', 'servicio', 'equipos', 'monitoreo', 'evolucion', 'contadores', 'insumos', 'remitos',
    'facturacion', 'cobranzas', 'ajustes-ipc', 'costos', 'flota', 'usuarios', 'alertas', 'auditoria', 'configuracion']) assert.ok(rutas(me).includes(r), r);
});

test('cada persona ve solo las pantallas de sus permisos, y las entradas vacías no aparecen', () => {
  assert.deepEqual(menuDe(persona([])).map((g) => g.clave), ['inicio']);
  assert.deepEqual(rutas(persona(['clientes.ver', 'cobranzas.escaladas'])), ['inicio', 'notificaciones', 'clientes', 'cobranzas']);
  assert.deepEqual(crearDe(persona(['tickets.crear'])).map((c) => c.ruta), ['tickets/nuevo']);
  assert.ok(!crearDe(persona(['contratos.editar'])).length); // el alta de contrato también pide ver importes
});

test('un módulo oculto se lleva todas sus pantallas y lo que se crea ahí', () => {
  const me = persona(todos, { config: { modulos_ocultos: ['contadores', 'insumos', 'facturacion', 'costos'] } });
  for (const r of ['contadores', 'contadores/agentes', 'contadores/otras', 'evolucion', 'insumos', 'remitos', 'facturacion', 'ajustes-ipc', 'costos', 'flota']) assert.ok(!rutas(me).includes(r), r);
  assert.ok(rutas(me).includes('monitoreo') && rutas(me).includes('cobranzas'));
  assert.deepEqual(crearDe(me).map((c) => c.modulo).filter((m) => ['insumos', 'facturacion'].includes(m)), []);
});

test('cada dirección marca su entrada del menú, también las compartidas', () => {
  assert.deepEqual(ubicar('contadores', '2026-12'), { grupo: 'equipos', pantalla: 'contadores' });
  assert.deepEqual(ubicar('contadores', 'agentes'), { grupo: 'monitoreo', pantalla: 'contadores/agentes' });
  assert.deepEqual(ubicar('remitos', '5'), { grupo: 'servicio', pantalla: 'remitos' });
  assert.equal(ubicar('no-existe'), null);
  assert.ok(esFicha('12') && esFicha('nuevo') && !esFicha('facturas') && !esFicha('2026-12') && !esFicha(undefined));
});

test('la ficha del equipo ofrece solo lo que se puede hacer según dónde está y quién mira', () => {
  const con = (...p) => ({ puede: (x) => p.includes(x) }); const todo = con('equipos.editar', 'tickets.atender', 'costos.ver');
  assert.deepEqual(accionesDeEquipo({ estado: 'instalado', puede_editar: true }, todo), ['lectura', 'reemplazar', 'retirar']);
  assert.deepEqual(accionesDeEquipo({ estado: 'deposito', puede_editar: true }, todo), ['lectura', 'instalar', 'baja']);
  assert.deepEqual(accionesDeEquipo({ estado: 'baja', puede_editar: true }, todo), []);
  assert.deepEqual(accionesDeEquipo({ estado: 'instalado', puede_editar: false }, con('tickets.atender')), ['lectura']);
  assert.deepEqual(accionesDeEquipo({ estado: 'instalado', puede_editar: false }, con()), []);
});
