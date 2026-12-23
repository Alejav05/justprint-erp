# Agente de toma de contadores

Programa que se instala en **una PC de cada cliente**. A fin de mes busca las impresoras de la red, les lee los contadores por SNMP y los manda al ERP. El ERP los valida: las lecturas normales entran solas a Contadores como *automáticas*; las dudosas quedan en **Contadores › Toma automática › A revisar**.

## Cómo funciona

- **Cuándo toma:** la tarea programada corre todos los días (9, 12, 15 y 18 h), pero solo hace algo **los últimos 3 días del mes** y, si algún equipo no respondió, sigue intentando **hasta el día 10** del mes siguiente. Cuando todos los equipos del cliente tienen su lectura del período, no hace nada más. Si la PC estaba apagada a esa hora, corre apenas se prende.
- **Qué período factura:** lo decide el ERP con la fecha: desde el día 20 cuenta para el mes en curso; hasta el día 10 cuenta para el mes anterior. Una toma de mitad de mes queda a revisar.
- **Cómo reconoce los equipos:** por número de serie. Las impresoras del cliente que no son de JustPrint se informan como *no registradas* y no molestan.
- **Qué valida el ERP:** que el contador no baje, que el consumo no sea cero ni más del doble de lo habitual, que el equipo sea de ese cliente y que no haya una lectura cargada a mano (la manual siempre gana).
- **Sin internet:** guarda la toma y la manda en la próxima corrida (el ERP acepta tomas de hasta 15 días atrás con su fecha original).
- **Seguridad:** cada agente tiene su propio token. Solo puede mandar lecturas y ver la lista de equipos de su cliente. Se desactiva o se renueva desde el ERP.

## Monitoreo diario (desde la versión 1.4)

Además de la toma de fin de mes, la tarea programada manda una vez por día el **estado** de cada impresora al panel **Monitoreo** del ERP: nivel de cada toner, tinta, tambor y fusor, los errores que informa el equipo (atasco, tapa abierta, sin toner, pide service…), el texto del panel y los contadores del día. Es solo seguimiento: **no carga lecturas en Contadores ni factura**. La toma que se factura sigue siendo la de fin de mes. Para mandarlo en el momento: opción 8 del menú o `agente-contadores monitorear`.

## Ícono al lado del reloj (desde la versión 1.6)

En el paso *Automático* del asistente hay una opción, **prendida por defecto**, para mostrar el ícono de JustPrint al lado del reloj. Es solo monitoreo: **no muestra avisos ni notificaciones**.

- **Clic en el ícono:** un panelcito en la esquina con las páginas del mes contra el mes anterior, y cada impresora de JustPrint del cliente (Color o B/N, páginas del mes separadas en B/N y color, toner y estado). Las otras impresoras de la red no aparecen.
- **Abrir panel completo:** historial de los últimos 3 meses más el actual en barras agrupadas B/N y color (con el detalle al pasar el cursor), tabla por impresora con el contador actual y tarjetas de toner.
- **Pedir toner / Pedir técnico:** se elige la impresora (y en las color, qué toner; para el técnico, "¿Qué le pasa?" opcional) y se abre WhatsApp con el mensaje armado para el soporte de JustPrint. No crea nada en el ERP. El número sale de `WHATSAPP_SOPORTE` del ERP.
- **Clic derecho:** el mismo menú (ver estado, panel completo, revisar ahora, pedir toner o técnico, ocultar el ícono).

Las páginas por mes salen de los cierres del ERP (`GET /api/agente/v1/resumen`), así coinciden con lo que se factura; el mes en curso va hasta el último estado diario. Arranca solo al iniciar sesión (clave `Run` del usuario) y se apaga desde el menú del ícono o en *Opciones para el técnico*. Al activar, el .exe se copia a `C:\ProgramData\JustPrint\Contadores\` para que la tarea y el ícono sigan andando aunque se borre el que se bajó. A mano: `agente-contadores bandeja`.

## Cuando una impresora no informa el toner o los contadores (desde la versión 1.7.1)

- **Plan B por marca:** si el equipo no da el toner por la Printer-MIB estándar, el agente reintenta la tabla de a una fila y después prueba el bloque propio de Brother (brInfoMaintenance, códigos 6F a 72).
- **Diagnóstico automático:** a las impresoras de JustPrint que siguen sin toner o sin contadores, el agente les junta los datos crudos (tablas estándar y las de su marca) y los manda al ERP (`POST /api/agente/v1/diagnostico`), una vez por versión. En **Monitoreo** el equipo muestra "Datos incompletos" y el botón **Descargar diagnóstico**, para ajustar el perfil del modelo sin pedirle nada al cliente.
- **Aviso al instalar:** en el paso *Impresoras* del asistente, cada impresora de JustPrint a la que le falta algo dice "No informa el toner" o "No informa los contadores".

## Instalación en una Mac (desde la versión 1.7)

Para Mac con procesador **Intel** y macOS 11 o más nuevo (`npm run empaquetar:mac` arma `dist/agente-contadores-mac.zip`). Es el mismo programa: asistente, toma automática, monitoreo diario, ícono y panel.

1. Descomprimir el zip y arrastrar **JustPrint Contadores** a *Aplicaciones*.
2. **La primera vez** (la app no está firmada por Apple): clic derecho sobre la app › **Abrir** › **Abrir**. Si la Mac dice que no se puede abrir: *Configuración del Sistema › Privacidad y seguridad* › **Abrir igualmente**.
3. Sigue el mismo asistente. En *Activar* la Mac pide la contraseña de un administrador.

Diferencias con Windows:
- La toma corre con **launchd** como root (`/Library/LaunchDaemons/ar.com.justprint.contadores.plist`, 9, 12, 15 y 18 h y al arrancar), aunque nadie inicie sesión.
- Los archivos quedan en `/Users/Shared/JustPrint/Contadores/`.
- El ícono va en la **barra de menú de arriba** (clic: menú). Arranca al iniciar sesión con `~/Library/LaunchAgents/ar.com.justprint.contadores.bandeja.plist`.
- La ventana usa Chrome o Edge en modo aplicación si están instalados; si no, se abre en Safari.
- Para desinstalar: *Opciones para el técnico › Desactivar toma automática* y borrar la app.

## Instalación en un cliente (Windows)

Lo más simple (desde la versión 1.5): **doble clic en `agente-contadores.exe`**. Se abre una ventana con el logo de JustPrint que guía en 4 pasos:

1. **Conectar:** pegar el código del agente (el token `jpa_…` que da el ERP). Muestra el cliente y cuántas impresoras espera.
2. **Impresoras:** busca solo en la red y marca cuáles son de JustPrint; avisa las que faltan y deja agregar una IP a mano.
3. **Automático:** el botón *Activar* crea la tarea programada. Windows pide permiso de administrador: hay que tocar *Sí*. Ya no hace falta abrirlo con clic derecho.
4. **Listo.** Al abrirlo de nuevo muestra un panel con el estado, las impresoras y el toner. Las opciones técnicas (tomar ahora, mandar el estado al Monitoreo, diagnóstico de una IP, IPs fijas, menú de consola, desactivar) están en *Opciones para el técnico*.

La ventana la dibuja el Edge que ya trae Windows (modo aplicación, sin barra de direcciones): no se instala nada más. Es un servidor chico que solo atiende en `127.0.0.1`, con una dirección secreta distinta cada vez, y se cierra solo al cerrar la ventana. El menú de consola de siempre sigue con `agente-contadores menu`. Lo mismo por consola:

1. En el ERP: **Contadores › Toma automática › Nuevo agente**. Elegí el cliente, poné un nombre (por ejemplo "Recepción") y copiá el token. Se muestra una sola vez.
2. Copiá `agente-contadores.exe` a la PC del cliente, en `C:\Program Files\JustPrint\` (cualquier PC que quede prendida y esté en la misma red que las impresoras).
3. Abrí una consola **como administrador** en esa carpeta y corré:
   ```
   agente-contadores configurar --url https://TU-ERP --token jpa_XXXX
   agente-contadores probar
   agente-contadores instalar
   ```
   `probar` muestra las impresoras que encontró, con sus contadores, y manda una toma de prueba (en el ERP se ve, pero no se usa para facturar). Si falta alguna, revisá que esté prendida, que tenga SNMP activado y su IP.
4. Listo. En el ERP, la lista de agentes muestra la última conexión de cada uno.

Si las impresoras están en otra red o la PC tiene varias placas, indicá las redes o las IPs:
```
agente-contadores configurar --url https://TU-ERP --token jpa_XXXX --redes 192.168.10.0/24 --ips 10.0.5.20,10.0.5.21
```

Todo queda en `C:\ProgramData\JustPrint\Contadores\` (`config.json`, `agente.log`, envíos pendientes).

## Requisitos en las impresoras

SNMP v2c activado con la comunidad de lectura `public` (es lo que viene de fábrica en Brother, HP, Lexmark y Konica Minolta). Si un cliente la cambió: `--comunidad otra`. El firewall de la PC no necesita puertos de entrada; sale por UDP 161 hacia las impresoras y por HTTPS hacia el ERP.

## Marcas y contadores

| Marca | Negro / color | Estado |
|---|---|---|
| HP | MIB de HP (`total-mono-page-count` / `total-color-page-count`) | A confirmar en un equipo real |
| Lexmark | MIB de Lexmark (`pgMono` / `pgColor`) | A confirmar en un equipo real |
| Konica Minolta | Copias + impresiones, negro y color (dos variantes según la generación del bizhub) | A confirmar en un equipo real |
| Brother | Bloque binario brInfoCounter (0x01 negro, 0x02 color, 0x00 total). Los monocromo usan el total | A confirmar en un equipo real |

Para cualquier equipo nuevo, o para confirmar los de la tabla, en la PC del cliente:
```
agente-contadores diagnostico 192.168.1.50
```
Lista todos los contadores que informa el equipo. Comparalos con la hoja de contadores que imprime el equipo (o su página web) para ver cuál es negro y cuál color. Si un modelo usa otros OID, se agregan en `src/perfiles.js` o, sin recompilar, en `config.json`:
```json
"perfiles": { "brother": { "negro": ["1.3.6.1.4.1.2435.…"], "color": ["1.3.6.1.4.1.2435.…"] } }
```

## Otros comandos

- `agente-contadores buscar`: solo busca y muestra, no manda nada.
- `agente-contadores tomar --forzar`: toma y manda ahora aunque no sea fin de mes.
- `agente-contadores estado`: configuración actual y envíos pendientes.
- `agente-contadores desinstalar`: borra la tarea programada.

## Desarrollo

```
npm install
npm test             # incluye impresoras simuladas por SNMP y una prueba de punta a punta contra el ERP (necesita npm install en la raíz)
npm run empaquetar   # arma dist/agente-contadores.exe (Windows x64, sin Node instalado)
```
El .exe no está firmado: Windows SmartScreen puede pedir confirmación la primera vez ("Más información › Ejecutar de todas formas").
