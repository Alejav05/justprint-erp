// Diagnóstico automático: cuando a un equipo le faltan el toner o los contadores, el agente manda una vez los datos
// crudos que informa por SNMP. Sirve para ajustar el perfil de ese modelo sin pedirle nada al cliente.
import { ref } from '../src/db/helpers.js';

export async function up(knex) {
  await knex.schema.createTable('diagnosticos_equipo', (t) => {
    t.increments('id');
    ref(t, 'agente_id', 'agentes_contadores');
    ref(t, 'cliente_id', 'clientes');
    ref(t, 'equipo_id', 'equipos', { nula: true });
    t.string('serie', 80).nullable();
    t.string('ip', 64).nullable();
    t.string('marca', 60).nullable();
    t.string('modelo', 120).nullable();
    t.string('motivos', 200).notNullable(); // sin_toner, sin_contadores
    t.string('version', 40).nullable();
    t.text('datos', 'mediumtext'); // JSON { oid: valor }
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['cliente_id']);
    t.index(['equipo_id']);
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('diagnosticos_equipo');
}
