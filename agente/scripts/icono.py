# Pone el ícono de JustPrint al node.exe antes de inyectarle el agente. Lo usa empaquetar.js si hay Python con LIEF
# (pip install lief): LIEF reconstruye los recursos sin mover las otras secciones (es el mismo motor que usa postject).
#   python3 scripts/icono.py entrada.exe icono.ico salida.exe
import struct, sys
import lief

entrada, ico, salida = sys.argv[1:4]
datos = open(ico, 'rb').read()
_, _, n = struct.unpack_from('<HHH', datos, 0)
iconos = [struct.unpack_from('<BBBBHHII', datos, 6 + 16 * i) for i in range(n)]  # ancho, alto, colores, -, planos, bits, tamaño, offset

pe = lief.PE.parse(entrada)
tipos = {t.id: t for t in pe.resources.childs}
rt_icon, rt_grupo = tipos[3], tipos[14]
idioma = rt_icon.childs[0].childs[0].id
for c in list(rt_icon.childs): rt_icon.delete_child(c)
grupo = struct.pack('<HHH', 0, 1, n)
for i, (w, h, col, _, planos, bits, tam, off) in enumerate(iconos, start=1):
    d = lief.PE.ResourceDirectory(i)
    hoja = lief.PE.ResourceData(list(datos[off:off + tam]), 0); hoja.id = idioma
    d.add_child(hoja); rt_icon.add_child(d)
    grupo += struct.pack('<BBBBHHIH', w, h, col, 0, planos, bits, tam, i)
rt_grupo.childs[0].childs[0].content = grupo
cfg = lief.PE.Builder.config_t(); cfg.resources = True
pe.write(salida, cfg)
print(f'Ícono de JustPrint puesto ({n} tamaños).')
