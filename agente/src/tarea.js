// Tarea programada: corre todos los días a las 9 y repite cada 3 horas. Fuera de fin de mes no hace nada.
// Windows: Programador de tareas, como SYSTEM. Si la PC estaba apagada a esa hora, corre apenas se prende.
// Mac: un LaunchDaemon de launchd (corre como root aunque nadie inicie sesión; al despertar corre lo que se perdió).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CARPETA } from './config.js';
import { VERSION } from './version.js';

export const NOMBRE_TAREA = 'JustPrint - Toma de contadores';
export const ETIQUETA_MAC = 'ar.com.justprint.contadores';
export const PLIST_MAC = `/Library/LaunchDaemons/${ETIQUETA_MAC}.plist`;
const esMac = process.platform === 'darwin';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function xmlTarea(ejecutable, argumentos) {
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Lee los contadores de las impresoras de JustPrint a fin de mes y los envía al ERP.</Description></RegistrationInfo>
  <Triggers>
    <CalendarTrigger>
      <StartBoundary>2026-01-01T09:00:00</StartBoundary>
      <Repetition><Interval>PT3H</Interval><Duration>PT12H</Duration><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>
      <ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay>
    </CalendarTrigger>
  </Triggers>
  <Principals><Principal id="Author"><UserId>S-1-5-18</UserId><RunLevel>HighestAvailable</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>true</RunOnlyIfNetworkAvailable>
    <ExecutionTimeLimit>PT1H</ExecutionTimeLimit>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author"><Exec><Command>${esc(ejecutable)}</Command><Arguments>${esc(argumentos)}</Arguments></Exec></Actions>
</Task>`;
}

/** Ejecutable y argumentos para correr este mismo programa con un comando: el .exe empaquetado, o node + este script. */
export function invocacionPropia(...comando) {
  const exe = process.execPath; const script = process.argv[1];
  const empaquetado = !script || path.resolve(script) === path.resolve(exe) || !/\.(c|m)?js$/i.test(script);
  return { ejecutable: exe, args: empaquetado ? comando : [path.resolve(script), ...comando] };
}

/**
 * El .exe queda copiado en la carpeta del agente (C:\ProgramData\JustPrint\Contadores), así la tarea y el ícono siguen
 * andando aunque el cliente borre el que bajó. Una copia por versión; las viejas se borran si no están en uso.
 */
export function ejecutableFijo() {
  const { ejecutable, args } = invocacionPropia();
  if (args.length || !['win32', 'darwin'].includes(process.platform)) return ejecutable; // corriendo desde el código: node + script
  const destino = path.join(CARPETA, `agente-contadores-${VERSION}${esMac ? '' : '.exe'}`);
  try {
    fs.mkdirSync(CARPETA, { recursive: true });
    if (path.resolve(ejecutable) !== path.resolve(destino) && !fs.existsSync(destino)) {
      // Si corre la copia sin consola (el ícono), la copia fija vuelve a ser de consola (para el menú técnico).
      if (/^JustPrint Contadores/i.test(path.basename(ejecutable))) fs.writeFileSync(destino, fijarSubsistema(fs.readFileSync(ejecutable), 3));
      else fs.copyFileSync(ejecutable, destino);
      // En Mac la copia hereda la marca de "bajado de internet" y la Mac no la dejaría correr sola.
      if (esMac) { fs.chmodSync(destino, 0o755); try { execFileSync('xattr', ['-c', destino], { stdio: 'ignore' }); } catch { /* sin marca */ } }
    }
    if (!esMac) quitarMarcaInternet(destino);
    for (const f of fs.readdirSync(CARPETA)) if (/^agente-contadores-[\d.]+(\.exe)?$/i.test(f) && path.join(CARPETA, f) !== destino) try { fs.rmSync(path.join(CARPETA, f)); } catch { /* en uso */ }
    return destino;
  } catch { return ejecutable; }
}

/**
 * Windows guarda junto a lo bajado de internet una marca (Zone.Identifier) y, al copiarlo, la copia también: con esa
 * marca Windows pregunta "¿Querés ejecutar este archivo?" cada vez que arranca. Se borra en nuestras copias.
 */
export function quitarMarcaInternet(archivo) {
  try { fs.rmSync(`${archivo}:Zone.Identifier`, { force: true }); } catch { /* no tenía marca */ }
}

/** Cambia el tipo de programa de un .exe (campo Subsystem del encabezado PE): 2 = ventana, sin consola; 3 = consola. */
export function fijarSubsistema(buf, tipo) {
  const pe = buf.readUInt32LE(0x3c);
  if (buf.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw new Error('No es un ejecutable de Windows.');
  buf.writeUInt16LE(tipo, pe + 24 + 68);
  return buf;
}

/**
 * Copia "sin consola" de un .exe del agente, para el ícono al lado del reloj: el .exe normal es de consola y, lanzado al
 * iniciar Windows, abre una ventana negra. Queda al lado del original (JustPrint Contadores-1.7.2.exe) y sin marca de internet.
 */
export function ejecutableSinConsola(ejecutable) {
  if (process.platform !== 'win32' || !ejecutable || !/\.exe$/i.test(ejecutable)) return ejecutable;
  const base = path.basename(ejecutable).replace(/^agente-contadores/i, 'JustPrint Contadores');
  if (base === path.basename(ejecutable)) return ejecutable;
  const destino = path.join(path.dirname(ejecutable), base);
  try {
    if (!fs.existsSync(destino) || fs.statSync(destino).size !== fs.statSync(ejecutable).size) {
      const tmp = `${destino}.nuevo`;
      fs.writeFileSync(tmp, fijarSubsistema(fs.readFileSync(ejecutable), 2));
      fs.renameSync(tmp, destino);
    }
    quitarMarcaInternet(destino);
    // Las copias sin consola de versiones que ya no están se borran (si no están en uso).
    for (const f of fs.readdirSync(path.dirname(ejecutable))) {
      const m = /^JustPrint Contadores(.*)\.exe$/i.exec(f);
      if (m && f !== base && !fs.existsSync(path.join(path.dirname(ejecutable), `agente-contadores${m[1]}.exe`))) try { fs.rmSync(path.join(path.dirname(ejecutable), f)); } catch { /* en uso */ }
    }
    return destino;
  } catch { return ejecutable; }
}

/** El .exe de consola que corresponde a una copia sin consola (para abrir el menú técnico desde el ícono). */
export function ejecutableConConsola(ejecutable) {
  const base = path.basename(ejecutable ?? '').replace(/^JustPrint Contadores/i, 'agente-contadores');
  const original = path.join(path.dirname(ejecutable ?? ''), base);
  return base !== path.basename(ejecutable ?? '') && fs.existsSync(original) ? original : ejecutable;
}

/** Ejecutable y argumentos (en un solo texto) para la tarea programada. */
export function comandoPropio(ejecutable = null) {
  const inv = invocacionPropia('tarea');
  return { ejecutable: ejecutable ?? inv.ejecutable, argumentos: inv.args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ') };
}

/** Lo que dejó anotado la última instalación (para saber dónde quedó el .exe). */
export function leerMarcaTarea() { try { return JSON.parse(fs.readFileSync(MARCA_TAREA(), 'utf8')); } catch { return null; } }

/** El LaunchDaemon de Mac: misma agenda que la tarea de Windows (9, 12, 15 y 18 h) y una corrida al arrancar la Mac. */
export function plistTarea(ejecutable, args) {
  const xml = (s) => esc(String(s));
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${ETIQUETA_MAC}</string>
  <key>ProgramArguments</key>
  <array>${[ejecutable, ...args].map((a) => `<string>${xml(a)}</string>`).join('')}</array>
  <key>StartCalendarInterval</key>
  <array>${[9, 12, 15, 18].map((h) => `<dict><key>Hour</key><integer>${h}</integer><key>Minute</key><integer>0</integer></dict>`).join('')}</array>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>/dev/null</string>
  <key>StandardErrorPath</key><string>/dev/null</string>
</dict>
</plist>
`;
}

function instalarTareaMac() {
  const exe = ejecutableFijo(); const { args } = invocacionPropia('tarea');
  abrirPermisosCarpeta();
  fs.writeFileSync(PLIST_MAC, plistTarea(exe, args), { mode: 0o644 }); fs.chmodSync(PLIST_MAC, 0o644);
  try { execFileSync('launchctl', ['bootout', `system/${ETIQUETA_MAC}`], { stdio: 'ignore' }); } catch { /* no estaba cargada */ }
  try { execFileSync('launchctl', ['bootstrap', 'system', PLIST_MAC], { stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) {
    throw new Error(`launchctl: ${String(e.stderr || e.message).trim().split(/\r?\n/)[0]}`);
  }
  try { fs.writeFileSync(MARCA_TAREA(), JSON.stringify({ instalada: new Date().toISOString(), ejecutable: exe })); } catch { /* sin permisos */ }
}

export function instalarTarea() {
  if (esMac) return instalarTareaMac();
  if (process.platform !== 'win32') throw new Error('La tarea programada se instala solo en Windows. En Linux usá cron: 0 9,12,15,18 * * * agente-contadores tarea');
  const { ejecutable, argumentos } = comandoPropio(ejecutableFijo());
  const f = path.join(os.tmpdir(), 'jp-contadores-tarea.xml');
  fs.writeFileSync(f, `﻿${xmlTarea(ejecutable, argumentos)}`, 'utf16le');
  try { schtasks(['/Create', '/TN', NOMBRE_TAREA, '/XML', f, '/F']); } finally { fs.rmSync(f, { force: true }); }
  try { abrirPermisosCarpeta(); } catch { /* no es grave: el asistente lo vuelve a pedir si hace falta */ }
  // Marca en disco: sin permisos de administrador, Windows no deja ver una tarea que corre como SYSTEM.
  try { fs.writeFileSync(MARCA_TAREA(), JSON.stringify({ instalada: new Date().toISOString(), ejecutable })); } catch { /* sin permisos */ }
}

const MARCA_TAREA = () => path.join(CARPETA, 'tarea.json');
/** ¿La tarea quedó instalada? Según la marca que deja `instalarTarea` (sirve sin permisos de administrador). */
export const marcaTareaInstalada = () => fs.existsSync(MARCA_TAREA());

/** Corre schtasks sin ventana y, si falla, devuelve lo que dijo Windows. */
function schtasks(args) {
  try { return execFileSync('schtasks', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).toString(); } catch (e) {
    throw new Error(`schtasks: ${String(e.stderr || e.stdout || e.message).trim().split(/\r?\n/)[0]}`);
  }
}

/**
 * Deja que los usuarios de la PC modifiquen la carpeta del agente. La tarea corre como SYSTEM y sus archivos quedan a
 * nombre de SYSTEM; sin esto, el asistente (que corre sin permisos de administrador) no podría actualizarlos.
 */
export function abrirPermisosCarpeta() {
  if (esMac) { fs.mkdirSync(CARPETA, { recursive: true, mode: 0o777 }); execFileSync('chmod', ['-R', 'a+rwX', path.dirname(CARPETA)], { stdio: 'ignore' }); return; }
  if (process.platform !== 'win32') return;
  fs.mkdirSync(CARPETA, { recursive: true });
  execFileSync('icacls', [CARPETA, '/grant', '*S-1-5-32-545:(OI)(CI)M', '/T', '/C', '/Q'], { stdio: 'ignore', windowsHide: true });
}

export function desinstalarTarea() {
  if (esMac) {
    try { execFileSync('launchctl', ['bootout', `system/${ETIQUETA_MAC}`], { stdio: 'ignore' }); } catch { /* no estaba cargada */ }
    fs.rmSync(PLIST_MAC, { force: true }); fs.rmSync(MARCA_TAREA(), { force: true });
    return;
  }
  if (process.platform !== 'win32') throw new Error('Solo en Windows o Mac.');
  try { schtasks(['/Delete', '/TN', NOMBRE_TAREA, '/F']); } finally { fs.rmSync(MARCA_TAREA(), { force: true }); }
}
