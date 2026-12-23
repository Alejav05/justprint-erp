// Edición en el lugar: se toca un dato, se cambia ahí mismo y se guarda solo. Enter o salir del campo guarda; Esc cancela.
export function crearEdicion({ h, vaciar, aviso, fecha }) {
  const LAPIZ = 'M4 20h4L19 9l-4-4L4 16v4z';
  const lapiz = () => h('svg', { class: 'lapiz', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d: LAPIZ }));
  const vacio = (v) => v == null || v === '';

  /**
   * Un dato editable, para usar dentro de un `dl.datos` (o suelto con `bloque`).
   * tipo: texto | parrafo | numero | fecha | momento | opciones. `opciones` es una lista [[valor, texto]] o una función que la trae.
   * `guardar(valor)` manda el cambio; `mensaje(error)` lo explica si falla.
   */
  function dato({ rotulo, valor, tipo = 'texto', opciones, mostrar, requerido = false, max, min, entrada, guardar, mensaje, alCambiar, editable = true, bloque = false, sinDato = '—' }) {
    let actual = valor ?? null; let lista = Array.isArray(opciones) ? opciones : null; let ocupado = false;
    const caja = h(bloque ? 'div' : 'dd', { class: `dato${bloque ? ' dato-bloque' : ''}` });
    const texto = (v) => {
      if (mostrar) { const m = mostrar(v); if (!vacio(m)) return m; }
      if (vacio(v)) return null;
      if (tipo === 'opciones') return lista?.find(([k]) => String(k) === String(v))?.[1] ?? String(v);
      return tipo === 'fecha' ? fecha(v) : String(v);
    };

    function leer(enfocar = false) {
      vaciar(caja);
      const t = texto(actual);
      if (!editable) { caja.append(t ?? sinDato); return; }
      const b = h('button', { type: 'button', class: `dato-ver${t == null ? ' vacio-dato' : ''}`, title: 'Tocá para editar', 'aria-label': `Editar ${rotulo}`, onclick: editar }, h('span', null, t ?? (bloque ? `Agregar ${rotulo.toLowerCase()}` : 'Agregar')), lapiz());
      caja.append(b); if (enfocar) b.focus();
    }

    async function editar() {
      if (typeof opciones === 'function' && !lista) {
        caja.setAttribute('aria-busy', 'true');
        try { lista = await opciones(); } catch (e) { if (e.message !== 'sesion') aviso('No se pudieron cargar las opciones.'); return; } finally { caja.removeAttribute('aria-busy'); }
      }
      const comun = { 'aria-label': rotulo, class: 'dato-campo' };
      let el;
      if (tipo === 'opciones') el = h('select', comun, !requerido && h('option', { value: '' }, 'Sin definir'), lista.map(([v, t]) => h('option', { value: v, selected: String(v) === String(actual ?? '') }, t)));
      else if (tipo === 'parrafo') { el = h('textarea', { ...comun, rows: '4', maxlength: max ?? '4000' }); el.value = actual ?? ''; }
      else el = h('input', { ...comun, type: { numero: 'number', fecha: 'date', momento: 'datetime-local' }[tipo] ?? entrada ?? 'text', value: tipo === 'momento' ? aLocal(actual) : actual ?? '', maxlength: max ?? null, min: min ?? null, inputmode: tipo === 'numero' ? 'numeric' : null, autocomplete: 'off' });
      let cerrado = false; const cerrar = (enfocar) => { cerrado = true; leer(enfocar); }; // sacar el campo dispara su blur: no debe guardar de nuevo
      const error = h('div', { class: 'dato-error', role: 'alert' });
      const nuevo = () => {
        const v = el.value.trim(); if (v === '') return null;
        if (tipo === 'numero') return Number(v);
        if (tipo === 'momento') return new Date(v).toISOString();
        return tipo === 'opciones' ? lista.find(([k]) => String(k) === v)[0] : v;
      };
      const igual = (v) => (tipo === 'momento' ? aLocal(v) === aLocal(actual) : (v ?? null) === (actual ?? null));
      async function confirmar(conTeclado = false) {
        if (ocupado || cerrado) return;
        if (!el.checkValidity()) { error.textContent = el.validationMessage; return; } // una fecha a medio escribir no borra la que había
        const v = nuevo();
        if (igual(v)) { cerrar(conTeclado); return; }
        if (requerido && v == null) { error.textContent = 'Este dato no puede quedar vacío.'; return; }
        ocupado = true; el.disabled = true; caja.setAttribute('aria-busy', 'true'); error.textContent = '';
        try {
          const antes = actual; await guardar(v); actual = v; cerrar(conTeclado); destacar();
          avisarGuardado(antes); alCambiar?.(v);
        } catch (e) {
          if (e.message === 'sesion') return;
          el.disabled = false; el.focus(); error.textContent = e.estado === undefined ? 'Sin conexión: todavía no se guardó.' : mensaje?.(e) ?? 'No se pudo guardar. Revisá el dato.';
        } finally { ocupado = false; caja.removeAttribute('aria-busy'); }
      }
      el.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') { ev.stopPropagation(); cerrar(true); }
        if (ev.key === 'Enter' && (tipo !== 'parrafo' || ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); confirmar(true); }
      });
      if (tipo === 'opciones') el.addEventListener('change', () => confirmar(true));
      el.addEventListener('blur', () => confirmar());
      vaciar(caja).append(el, error); el.focus(); if (tipo === 'texto') el.select();
    }

    const destacar = () => { caja.classList.remove('guardado'); void caja.offsetWidth; caja.classList.add('guardado'); };
    function avisarGuardado(antes) {
      // Un dato obligatorio que estaba vacío no se puede volver a vaciar: ahí no hay nada que deshacer.
      const deshacer = !(requerido && antes == null) && h('button', { type: 'button', onclick: async (ev) => {
        ev.currentTarget.disabled = true;
        try { await guardar(antes); actual = antes; leer(); aviso(`${rotulo}: quedó como estaba`); alCambiar?.(antes); } catch (e) { if (e.message !== 'sesion') aviso('No se pudo deshacer.'); }
      } }, 'Deshacer');
      aviso([`${rotulo}: guardado`, deshacer], 6000);
    }

    leer();
    return bloque ? caja : h('div', null, h('dt', null, rotulo), caja);
  }

  /** Momento ISO (o UTC de la base) al formato del campo de fecha y hora, en la hora de quien mira. */
  function aLocal(s) {
    if (!s) return '';
    const t = String(s); const d = new Date(/[zZ]$|[+-]\d\d:?\d\d$/.test(t) ? t : `${t.replace(' ', 'T')}Z`);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }

  return { dato };
}
