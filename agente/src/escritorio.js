// Lo que el asistente necesita de Windows: abrir su ventana, pedir permiso de administrador y mirar la tarea programada.
import { execFile, execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CARPETA } from './config.js';
import { invocacionPropia as comandoCon, NOMBRE_TAREA } from './tarea.js';

const esWindows = process.platform === 'win32';

/** ¿Está creada la tarea programada? */
export function tareaInstalada() {
  if (!esWindows) return false;
  try { execFileSync('schtasks', ['/Query', '/TN', NOMBRE_TAREA], { stdio: 'ignore', windowsHide: true }); return true; } catch { return false; }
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
  if (!esWindows) return Promise.reject(new Error('Solo en Windows.'));
  const { ejecutable, args: a } = comandoCon(...args);
  const lista = a.map((x) => comillas(/\s/.test(x) ? `"${x}"` : x)).join(',');
  const ps = `$ErrorActionPreference='Stop'; $p = Start-Process -FilePath ${comillas(ejecutable)} -ArgumentList ${lista} -Verb RunAs -WindowStyle Hidden -Wait -PassThru; exit $p.ExitCode`;
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true }, (err, _out, errOut) => {
      if (!err) return resolve();
      if (/cancel|canceled|cancelad|1223/i.test(`${errOut} ${err.message}`)) return reject(new Error('No se dio el permiso de Windows. Volvé a tocar el botón y elegí "Sí" en el cartel.'));
      reject(new Error(`Windows no dejó terminar (${String(errOut || err.message).trim().split('\n')[0].slice(0, 160)}).`));
    });
  });
}

/** Busca Edge o Chrome para abrir la ventana sin barra de direcciones. */
function navegadorApp() {
  if (!esWindows) return null;
  const bases = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const rutas = [['Microsoft', 'Edge', 'Application', 'msedge.exe'], ['Google', 'Chrome', 'Application', 'chrome.exe']];
  for (const r of rutas) for (const b of bases) { const f = path.join(b, ...r); if (fs.existsSync(f)) return f; }
  return null;
}

/** Abre la ventana del asistente: Edge (o Chrome) en modo aplicación; si no hay, el navegador predeterminado. */
export function abrirVentana(url) {
  const app = navegadorApp();
  if (app) {
    const perfil = path.join(os.tmpdir(), 'justprint-contadores-ventana');
    spawn(app, [`--app=${url}`, `--user-data-dir=${perfil}`, '--window-size=1060,760', '--no-first-run', '--no-default-browser-check', '--disable-features=Translate'], { detached: true, stdio: 'ignore' }).unref();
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
  if (esWindows) spawn('cmd', ['/c', 'start', '"JustPrint"', ejecutable, ...a], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  else throw new Error('El menú de consola se abre desde una terminal: agente-contadores menu');
}

/** Abre la carpeta donde quedan la configuración y el registro. */
export function abrirCarpeta() {
  fs.mkdirSync(CARPETA, { recursive: true });
  if (esWindows) spawn('explorer', [CARPETA], { detached: true, stdio: 'ignore' }).unref();
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [CARPETA], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}
