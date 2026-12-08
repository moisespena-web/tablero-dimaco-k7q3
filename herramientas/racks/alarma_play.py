"""Paso 7 de la página de Racks (lo corre grupo.py después de visita_d2uc.py).
PLAY8DIC (Moisés, 8-dic-2026): alarma con sirena a las 8:00 (L-V, hora de México) en el TV Racks:
"Mario, no olvides darle play a los procesos" (que Habilitado arranque sus items en la pantalla BOM)."""
p = 'racks/index.html'; s = open(p).read()
def rep(old, new):
    global s
    assert s.count(old) == 1, ('NO ENCONTRADO/UNICO', old[:70]); s = s.replace(old, new)
rep('''  if(hm===CAMPANA&&LS.get("ev-campana")!==k){''',
'''  if(hm==="08:00"&&LS.get("ev-play")!==k){LS.set("ev-play",k);   /* PLAY8DIC */
    evento("alerta","Mario, no olvides darle play a los procesos",120);}
  if(hm===CAMPANA&&LS.get("ev-campana")!==k){''')
s = s.replace('<span class="build">r2026-12-08b</span>', '<span class="build">r2026-12-08c</span>')
open(p, 'w').write(s); print('alarma_play ok')
