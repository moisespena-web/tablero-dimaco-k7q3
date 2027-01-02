"""Paso 9 de la página de Racks (lo corre grupo.py al final). TVRACKSKDM02ENE
2-ene-2027 (Moisés): la TV de Racks lee KDM (scripts/kdm-racks.mjs, cada 5 min), ya no Katana.
Cambia los textos que decían Katana y SO (en KDM es OT), y pone "Sin fecha" cuando la MO y la OT no tienen fecha."""
p = 'racks/index.html'; s = open(p).read()
def rep(old, new):
    global s
    assert s.count(old) == 1, ('NO ENCONTRADO/UNICO', old[:70], s.count(old)); s = s.replace(old, new)
rep('"Datos de Katana: "', '"Datos de KDM: "')
rep('"En vivo · Katana "', '"En vivo · KDM "')
rep('data-s="katana">Capturar en Katana<', 'data-s="katana">Capturar en KDM<')
rep('" minutos para capturar el avance en Katana"', '" minutos para capturar el avance en KDM"')
rep('"Hora de capturar el avance en Katana"', '"Hora de capturar el avance en KDM"')
rep("'<small>SO '+esc(so)+'</small>'", "'<small>OT '+esc(so)+'</small>'")
rep('RACK · SKU · SO<', 'RACK · SKU · OT<')
rep("' SO SIN MO</div>", "' OT SIN MO</div>")
rep("(v?'VENCIDA ':'')+fmtF(r.entrega||r.deadline)+'</span>'+\n   '<span class=\"rkf\">", "(v?'VENCIDA ':'')+(fmtF(r.entrega||r.deadline)||'Sin fecha')+'</span>'+\n   '<span class=\"rkf\">")
s = s.replace('<span class="build">r2026-12-23</span>', '<span class="build">r2027-01-02</span>')
open(p, 'w').write(s); print('kdm_textos ok')
