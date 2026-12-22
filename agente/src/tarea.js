// Tarea programada de Windows: corre todos los días a las 9 y repite cada 3 horas hasta las 21.
// Si la PC estaba apagada a esa hora, corre apenas se prende (StartWhenAvailable). Fuera de fin de mes no hace nada.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CARPETA } from './config.js';
import { VERSION } from './version.js';

export const NOMBRE_TAREA = 'JustPrint - Toma de contadores';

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
  if (args.length || process.platform !== 'win32') return ejecutable; // corriendo desde el código: node + script
  const destino = path.join(CARPETA, `agente-contadores-${VERSION}.exe`);
  try {
    fs.mkdirSync(CARPETA, { recursive: true });
    if (path.resolve(ejecutable) !== path.resolve(destino) && !fs.existsSync(destino)) fs.copyFileSync(ejecutable, destino);
    for (const f of fs.readdirSync(CARPETA)) if (/^agente-contadores-.*\.exe$/i.test(f) && path.join(CARPETA, f) !== destino) try { fs.rmSync(path.join(CARPETA, f)); } catch { /* en uso */ }
    return destino;
  } catch { return ejecutable; }
}

/** Ejecutable y argumentos (en un solo texto) para la tarea programada. */
export function comandoPropio(ejecutable = null) {
  const inv = invocacionPropia('tarea');
  return { ejecutable: ejecutable ?? inv.ejecutable, argumentos: inv.args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ') };
}

/** Lo que dejó anotado la última instalación (para saber dónde quedó el .exe). */
export function leerMarcaTarea() { try { return JSON.parse(fs.readFileSync(MARCA_TAREA(), 'utf8')); } catch { return null; } }

export function instalarTarea() {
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
  if (process.platform !== 'win32') return;
  fs.mkdirSync(CARPETA, { recursive: true });
  execFileSync('icacls', [CARPETA, '/grant', '*S-1-5-32-545:(OI)(CI)M', '/T', '/C', '/Q'], { stdio: 'ignore', windowsHide: true });
}

export function desinstalarTarea() {
  if (process.platform !== 'win32') throw new Error('Solo en Windows.');
  try { schtasks(['/Delete', '/TN', NOMBRE_TAREA, '/F']); } finally { fs.rmSync(MARCA_TAREA(), { force: true }); }
}
