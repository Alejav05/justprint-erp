// Formularios que se abren en un cajón: campos arriba, un botón, y al guardar se cierra solo y refresca la pantalla.
export function crearFormularios({ h, cajon, msgError, aviso, navegar }) {
  const campo = (rotulo, el, ayuda) => h('div', { class: 'campo' }, h('label', null, rotulo, el), ayuda && h('div', { class: 'apoyo' }, ayuda));
  const elegir = (opciones, { valor, ...o } = {}) => h('select', o, opciones.map(([v, t]) => h('option', { value: v, selected: valor != null && String(valor) === String(v) }, t)));

  /** `listo` es el aviso al terminar (texto, o una función del resultado). `extra` recibe `cerrar` y va debajo del botón. `ir` reemplaza el refresco de la pantalla. */
  function formulario(titulo, { campos, boton, clase = 'btn-principal', enviar, listo, extra, ir = navegar }) {
    cajon(titulo, (cerrar) => {
      const error = h('div', { class: 'error oculto', role: 'alert' }); const b = h('button', { class: `btn ${clase}`, type: 'submit' }, boton);
      return h('form', { class: 'formulario', onsubmit: async (ev) => {
        ev.preventDefault(); error.classList.add('oculto'); b.disabled = true;
        try { const r = await enviar(); cerrar(); aviso(typeof listo === 'function' ? listo(r) : listo); ir(); } catch (e) { if (e.message === 'sesion') return; error.textContent = e.explicado ? e.message : msgError(e); error.classList.remove('oculto'); b.disabled = false; }
      } }, error, campos, b, extra?.(cerrar));
    });
  }
  return { campo, elegir, formulario };
}
