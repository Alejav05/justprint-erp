// Arma dist/mac/JustPrint Contadores.app (Mac con procesador Intel) y dist/agente-contadores-mac.zip.
// Mismo programa que el .exe: Node SEA sobre el node oficial para macOS x64, con el ícono de JustPrint.
// Sin firma de Apple: se firma "ad-hoc" (necesario para que corra). La primera vez hay que abrirla con clic derecho › Abrir.
// Necesita: rcodesign (https://github.com/indygreg/apple-platform-rs) en el PATH o en RCODESIGN, y Python con Pillow para el ícono.
//   npm run empaquetar:mac
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION } from '../src/version.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(raiz, 'dist');
const run = (cmd, args, op = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...op });

// 1) El blob con el programa (lo arma empaquetar.js).
run(process.execPath, [path.join(raiz, 'scripts/empaquetar.js')], { env: { ...process.env, SOLO_BLOB: '1' } });

// 2) node para macOS x64, de la misma versión que generó el blob.
const v = process.version; const nombre = `node-${v}-darwin-x64`;
const nodeMac = path.join(dist, nombre, 'bin', 'node');
if (!fs.existsSync(nodeMac)) {
  console.log(`Bajando node ${v} para Mac (Intel)…`);
  const r = await fetch(`https://nodejs.org/dist/${v}/${nombre}.tar.gz`);
  if (!r.ok) throw new Error(`No se pudo bajar node para Mac (${r.status})`);
  const tgz = path.join(dist, `${nombre}.tar.gz`); fs.writeFileSync(tgz, Buffer.from(await r.arrayBuffer()));
  run('tar', ['-xzf', tgz, '-C', dist, `${nombre}/bin/node`]);
}

// 3) La app.
const app = path.join(dist, 'mac', 'JustPrint Contadores.app');
fs.rmSync(path.dirname(app), { recursive: true, force: true });
const macos = path.join(app, 'Contents', 'MacOS'); const recursos = path.join(app, 'Contents', 'Resources');
fs.mkdirSync(macos, { recursive: true }); fs.mkdirSync(recursos, { recursive: true });
const bin = path.join(macos, 'agente-contadores');
fs.copyFileSync(nodeMac, bin); fs.chmodSync(bin, 0o755);
run(process.execPath, [path.join(raiz, 'node_modules/postject/dist/cli.js'), bin, 'NODE_SEA_BLOB', path.join(dist, 'agente.blob'), '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2', '--macho-segment-name', 'NODE_SEA']);
fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>JustPrint Contadores</string>
  <key>CFBundleDisplayName</key><string>JustPrint Contadores</string>
  <key>CFBundleIdentifier</key><string>ar.com.justprint.contadores.app</string>
  <key>CFBundleExecutable</key><string>agente-contadores</string>
  <key>CFBundleIconFile</key><string>icono</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${VERSION}</string>
  <key>CFBundleVersion</key><string>${VERSION}</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHumanReadableCopyright</key><string>JustPrint</string>
</dict>
</plist>
`);
// Ícono .icns a partir del .ico de Windows (el cuadro de 256 px).
run(process.env.PYTHON ?? 'python3', ['-c', `
from PIL import Image
im = Image.open(${JSON.stringify(path.join(raiz, 'asistente', 'icono.ico'))}); im.size = (256, 256); im.load()
im.convert('RGBA').resize((512, 512), Image.LANCZOS).save(${JSON.stringify(path.join(recursos, 'icono.icns'))})
`]);

// 4) Firma ad-hoc (sin cuenta de Apple) y zip conservando permisos.
const rcodesign = process.env.RCODESIGN ?? 'rcodesign';
run(rcodesign, ['sign', app]); // sin "runtime": V8 necesita JIT y sin entitlements la Mac lo cortaría
const zip = path.join(dist, 'agente-contadores-mac.zip'); fs.rmSync(zip, { force: true });
run('zip', ['-q', '-r', '-y', '-9', zip, 'JustPrint Contadores.app'], { cwd: path.dirname(app) });
console.log(`Listo: ${zip} (${(fs.statSync(zip).size / 1048576).toFixed(1)} MB)`);
