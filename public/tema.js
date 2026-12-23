// Aplica el estilo elegido antes de pintar la página, para que Noche no arranque con un destello blanco.
// Va aparte de app.js porque se carga en el <head>, y la política de seguridad no permite scripts en línea.
try { if (localStorage.getItem('jp_tema') === 'noche') document.documentElement.dataset.tema = 'noche'; } catch { /* sin almacenamiento: queda Claro */ }
