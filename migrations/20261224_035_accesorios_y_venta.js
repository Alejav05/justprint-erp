// Costos en dos vistas: cada accesorio que se suma a un equipo guarda su fecha (amortiza desde ahí, sin cambiar los meses anteriores)
// y un equipo dado de baja puede tener precio de venta. No toca ningún dato cargado: equipos.costo_accesorios sigue siendo lo que vino con la compra.
import { importe, ref, trazabilidad } from '../src/db/helpers.js';

export async function up(knex) {
  await knex.schema.createTable('equipo_accesorios', (t) => {
    t.increments('id');
    ref(t, 'equipo_id', 'equipos');
    t.date('fecha').notNullable();
    t.string('concepto', 200).notNullable();
    importe(t, 'importe');
    t.string('moneda', 3).notNullable().defaultTo('USD');
    importe(t, 'importe_usd');
    ref(t, 'costo_id', 'costos', { nula: true }); // el costo del que salió, si vino de un remito o de la lista de costos
    trazabilidad(knex, t);
    t.index(['equipo_id', 'fecha']);
  });
  await knex.schema.alterTable('equipos', (t) => { importe(t, 'venta_importe', { nulo: true }); t.string('venta_moneda', 3).nullable(); importe(t, 'venta_usd', { nulo: true }); });
}

export async function down(knex) {
  await knex.schema.alterTable('equipos', (t) => { t.dropColumn('venta_importe'); t.dropColumn('venta_moneda'); t.dropColumn('venta_usd'); });
  await knex.schema.dropTableIfExists('equipo_accesorios');
}
