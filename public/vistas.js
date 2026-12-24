// Las dos vistas de costos. Negocio: el equipo cuenta entero cuando entra. Contable: cuenta su cuota de cada mes. Lo que las separa es el costo residual.
// La elegida se recuerda y vale para Costos, el Negocio de cada cliente y el Resultado de Dirección.
const CLAVE = 'jp_vista_costos';

export function crearVistas({ h }) {
  let memoria = null;
  const vista = () => { try { memoria = localStorage.getItem(CLAVE) ?? memoria; } catch { /* sin almacenamiento: vale mientras dure la sesión */ } return memoria === 'contable' ? 'contable' : 'negocio'; };
  /** `textos`: { negocio, contable }, la frase que explica qué se está mirando. `alCambiar` redibuja la pantalla. */
  function selector(textos, alCambiar) {
    const frase = h('p', null, textos[vista()]);
    const botones = [['negocio', 'Negocio'], ['contable', 'Contable']].map(([k, t]) => h('button', { type: 'button', 'data-v': k, 'aria-pressed': String(vista() === k), onclick: () => {
      if (vista() === k) return; memoria = k; try { localStorage.setItem(CLAVE, k); } catch { /* sin almacenamiento */ }
      frase.textContent = textos[k]; botones.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === k))); alCambiar(k);
    } }, t));
    return h('div', { class: 'vista' }, h('div', { class: 'seg-chico', role: 'group', 'aria-label': 'Vista de costos' }, botones), frase);
  }
  return { vista, selector };
}
