// El token de cada agente se guarda también cifrado, para poder volver a verlo desde el ERP (pedido de dirección).
// Los tokens creados antes no se pueden recuperar (solo había hash): hay que generar uno nuevo para verlo.
export async function up(knex) {
  await knex.schema.alterTable('agentes_contadores', (t) => { t.string('token_cifrado', 255).nullable(); });
}
export async function down(knex) {
  await knex.schema.alterTable('agentes_contadores', (t) => { t.dropColumn('token_cifrado'); });
}
