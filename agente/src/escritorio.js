// Lo que el asistente necesita del sistema (Windows o Mac): abrir su ventana, pedir permiso de administrador y mirar la tarea programada.
import { execFile, execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CARPETA } from './config.js';
import { ejecutableConConsola, ejecutableSinConsola, invocacionPropia as comandoCon, marcaTareaInstalada, NOMBRE_TAREA, PLIST_MAC } from './tarea.js';

const esWindows = process.platform === 'win32';
const esMac = process.platform === 'darwin';
/** Texto entre comillas para AppleScript. */
const comillasAs = (t) => `"${String(t).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
/** Texto entre comillas simples para la terminal (sh). */
const comillasSh = (t) => `'${String(t).replace(/'/g, "'\\''")}'`;

/** ¿Está creada la tarea programada? */
export function tareaInstalada() {
  if (esMac) return fs.existsSync(PLIST_MAC);
  if (!esWindows) return false;
  // Sin permisos de administrador, schtasks no muestra una tarea que corre como SYSTEM: se mira también la marca.
  try { execFileSync('schtasks', ['/Query', '/TN', NOMBRE_TAREA], { stdio: 'ignore', windowsHide: true }); return true; } catch { return marcaTareaInstalada(); }
}

/** ¿Corre con permisos de administrador? */
export function esAdmin() {
  if (!esWindows) return process.getuid?.() === 0;
  try { execFileSync('net', ['session'], { stdio: 'ignore', windowsHide: true }); return true; } catch { return false; }
}

const comillas = (s) => `'${String(s).replace(/'/g, "''")}'`;

/**
 * Corre este programa con un comando (instalar, desinstalar) pidiéndole a Windows permiso de administrador.
 * Espera a que termine. Si la persona toca "No" en el cartel de Windows, falla con un mensaje claro.
 */
export function ejecutarElevado(...args) {
  if (esMac) return ejecutarElevadoMac(...args);
  if (!esWindows) return Promise.reject(new Error('Solo en Windows o Mac.'));
  const { ejecutable, args: a } = comandoCon(...args);
  const lista = a.map((x) => comillas(/\s/.test(x) ? `"${x}"` : x)).join(',');
  // Con -Verb RunAs, ExitCode llega vacío salvo que se tome el Handle antes de esperar.
  const ps = `$ErrorActionPreference='Stop'; $p = Start-Process -FilePath ${comillas(ejecutable)} -ArgumentList ${lista} -Verb RunAs -WindowStyle Hidden -PassThru; $null = $p.Handle; $p.WaitForExit(); exit $p.ExitCode`;
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true }, (err, _out, errOut) => {
      if (!err) return resolve();
      if (/cancel|canceled|cancelad|1223/i.test(`${errOut} ${err.message}`)) return reject(new Error('No se dio el permiso de Windows. Volvé a tocar el botón y elegí "Sí" en el cartel.'));
      reject(new Error(`No se pudo terminar con permiso de administrador${err.code ? ` (código ${err.code})` : ''}. El detalle quedó en agente.log; avisá a JustPrint.`));
    });
  });
}

/** En Mac: el cartel de la Mac pide la contraseña de un administrador y corre el comando como root. */
function ejecutarElevadoMac(...args) {
  const { ejecutable, args: a } = comandoCon(...args);
  const linea = [ejecutable, ...a].map(comillasSh).join(' ');
  const script = `do shell script ${comillasAs(linea)} with prompt ${comillasAs('JustPrint necesita permiso para dejar la toma de contadores andando sola.')} with administrator privileges`;
  return new Promise((resolve, reject) => {
    execFile('osascript', ['-e', script], (err, _out, errOut) => {
      if (!err) return resolve();
      if (/-128|cancel/i.test(`${errOut} ${err.message}`)) return reject(new Error('No se dio el permiso. Volvé a tocar el botón y escribí la contraseña de la Mac.'));
      reject(new Error(`No se pudo terminar con permiso de administrador. El detalle quedó en agente.log; avisá a JustPrint.`));
    });
  });
}

/** Busca Edge o Chrome para abrir la ventana sin barra de direcciones. */
function navegadorApp() {
  if (esMac) {
    const apps = [['Google Chrome', 'Google Chrome'], ['Microsoft Edge', 'Microsoft Edge'], ['Brave Browser', 'Brave Browser']];
    for (const base of ['/Applications', path.join(os.homedir(), 'Applications')]) for (const [app, bin] of apps) { const f = path.join(base, `${app}.app`, 'Contents', 'MacOS', bin); if (fs.existsSync(f)) return f; }
    return null;
  }
  if (!esWindows) return null;
  const bases = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const rutas = [['Microsoft', 'Edge', 'Application', 'msedge.exe'], ['Google', 'Chrome', 'Application', 'chrome.exe']];
  for (const r of rutas) for (const b of bases) { const f = path.join(b, ...r); if (fs.existsSync(f)) return f; }
  return null;
}

/**
 * Abre la ventana del asistente: Edge (o Chrome) en modo aplicación; si no hay, el navegador predeterminado.
 * `donde` = { ancho, alto, x, y, perfil } para el panelcito del ícono.
 */
export function abrirVentana(url, donde = {}) {
  const app = navegadorApp();
  if (app) {
    const perfil = path.join(os.tmpdir(), donde.perfil ?? 'justprint-contadores-ventana');
    const pos = donde.x != null && donde.y != null ? [`--window-position=${Math.round(donde.x)},${Math.round(donde.y)}`] : [];
    spawn(app, [`--app=${url}`, `--user-data-dir=${perfil}`, `--window-size=${donde.ancho ?? 1060},${donde.alto ?? 760}`, ...pos, '--no-first-run', '--no-default-browser-check', '--disable-features=Translate'], { detached: true, stdio: 'ignore' }).unref();
    return 'app';
  }
  if (esWindows) spawn('cmd', ['/c', 'start', '""', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  return 'navegador';
}

/** Vuelve a lanzar el programa sin consola (para que el doble clic no deje una pantalla negra abierta). */
export function relanzarSinConsola(...args) {
  const { ejecutable, args: a } = comandoCon(...args);
  spawn(ejecutable, a, { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

/** Abre el menú de consola de siempre, en una ventana nueva. */
export function abrirMenuConsola() {
  const { ejecutable, args: a } = comandoCon('menu');
  if (esWindows) spawn('cmd', ['/c', 'start', '"JustPrint"', ejecutableConConsola(ejecutable), ...a], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  else if (esMac) execFile('osascript', ['-e', `tell application "Terminal" to do script ${comillasAs([ejecutable, ...a].map(comillasSh).join(' '))}`, '-e', 'tell application "Terminal" to activate'], () => {});
  else throw new Error('El menú de consola se abre desde una terminal: agente-contadores menu');
}

/** Abre la carpeta donde quedan la configuración y el registro. */
export function abrirCarpeta() {
  fs.mkdirSync(CARPETA, { recursive: true });
  if (esWindows) spawn('explorer', [CARPETA], { detached: true, stdio: 'ignore' }).unref();
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [CARPETA], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}

/** Abre una dirección con el programa que corresponda (wa.me abre WhatsApp o el navegador). */
export function abrirUrl(url) {
  // rundll32 en vez de "cmd start": cmd interpretaría los % y & del mensaje.
  if (esWindows) spawn('rundll32', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}

const CLAVE_INICIO = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const VALOR_INICIO = 'JustPrint Contadores';

const AGENTE_MAC = () => path.join(os.homedir(), 'Library', 'LaunchAgents', 'ar.com.justprint.contadores.bandeja.plist');

/** Que el ícono arranque solo al iniciar sesión (para este usuario), o dejar de hacerlo. */
export function fijarArranque(activo, ejecutable) {
  if (esMac) {
    try {
      if (!activo) { fs.rmSync(AGENTE_MAC(), { force: true }); return; }
      const { ejecutable: exe, args } = ejecutable ? { ejecutable, args: [] } : comandoCon();
      const xml = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
      fs.mkdirSync(path.dirname(AGENTE_MAC()), { recursive: true });
      fs.writeFileSync(AGENTE_MAC(), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>ar.com.justprint.contadores.bandeja</string>
  <key>ProgramArguments</key><array>${[exe, ...args, 'bandeja'].map((x) => `<string>${xml(x)}</string>`).join('')}</array>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Interactive</string>
</dict></plist>
`, { mode: 0o644 });
      fs.chmodSync(AGENTE_MAC(), 0o644); // launchd no carga un plist que otros puedan modificar
    } catch { /* no es grave: el ícono se puede abrir a mano */ }
    return;
  }
  if (!esWindows) return;
  try {
    if (activo) {
      const { ejecutable: exe0, args } = ejecutable ? { ejecutable, args: [] } : comandoCon();
      const exe = args.length ? exe0 : ejecutableSinConsola(exe0); // sin ventana negra al iniciar Windows
      const linea = [exe, ...args, 'bandeja'].map((x) => `"${x}"`).join(' ');
      execFileSync('reg', ['add', CLAVE_INICIO, '/v', VALOR_INICIO, '/t', 'REG_SZ', '/d', linea, '/f'], { stdio: 'ignore', windowsHide: true });
    } else execFileSync('reg', ['delete', CLAVE_INICIO, '/v', VALOR_INICIO, '/f'], { stdio: 'ignore', windowsHide: true });
  } catch { /* si no estaba, no pasa nada */ }
}

/** Lanza el ícono al lado del reloj (otro proceso, sin consola). */
export function lanzarBandeja(ejecutable) {
  const { ejecutable: exe0, args } = ejecutable ? { ejecutable, args: [] } : comandoCon();
  const exe = esWindows && !args.length ? ejecutableSinConsola(exe0) : exe0;
  spawn(exe, [...args, 'bandeja'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

export { navegadorApp };
