"""Paso 6 de la página de Racks (lo corre grupo.py después de bom_vivo.py).
VISITA8DIC (Moisés, 8-dic-2026): visita del cliente de USA (OpMobility). Hoja nueva en la rotación del TV Racks, en inglés:
 - izquierda: isométrico del rack D2UC-2 (2636OP01) y dibujo del low profile (2636LP01) con juegos / armados / soldados;
 - derecha: los 9 componentes del low profile que procesa Habilitado (Mario), cada uno con su dibujo y su avance de la
   pantalla BOM (BOMC de bom_vivo.py); en azul el que se está trabajando ahora (GET /ahora del worker dimaco-estaciones).
Dibujos: piezas-racks.js (raíz del repo, window.PIEZAS). Se quita borrando el bloque "VISITA" (o este paso)."""
p = 'racks/index.html'; s = open(p).read()
def rep(old, new):
    global s
    assert s.count(old) == 1, ('NO ENCONTRADO/UNICO', old[:70]); s = s.replace(old, new)

CSS = '''.vz{flex:1;display:grid;grid-template-columns:760px 1fr;gap:16px;min-height:0;padding-top:4px}
.vz .p{background:#161B22;border:2px solid #232A33;border-radius:12px;padding:12px 16px;display:flex;flex-direction:column;min-height:0;overflow:hidden}
.vz .pt{font-size:24px;font-weight:800;margin-bottom:8px;color:#E8EEF5}.vz .pt span{font-weight:400;color:#9FB0C2;font-size:18px}
.vz .big{width:100%;flex:1;min-height:0;object-fit:contain;background:#fff;border-radius:8px}
.vz .izq{display:flex;flex-direction:column;gap:14px;min-height:0}
.vz .kp{display:flex;gap:12px;margin-top:10px}.vz .kp div{flex:1;background:#0E141B;border-radius:8px;padding:6px 12px;font-size:16px;color:#9FB0C2}.vz .kp b{display:block;font-size:34px;color:#fff;line-height:1.1}
.vz .gr{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:repeat(3,minmax(0,1fr));gap:10px;flex:1;min-height:0}
.vz .c{background:#0E141B;border:2px solid #232A33;border-radius:10px;padding:8px;display:flex;flex-direction:column;gap:5px;min-height:0}
.vz .c.now{border-color:#5AB0FF;box-shadow:0 0 0 2px #5AB0FF55}
.vz .c img{width:100%;flex:1;min-height:0;object-fit:contain;background:#fff;border-radius:6px}
.vz .h{font-size:17px;color:#E8EEF5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.vz .h b{font-size:20px;color:#5AB0FF}.vz .r{font-size:14px;color:#9FB0C2}.vz .live{color:#3ECF6E;font-weight:800}
.vz .vbar{height:10px;background:#232A33;border-radius:5px;overflow:hidden;flex:none}.vz .vbar i{display:block;height:100%;background:#5AB0FF}
.vz .n{font-size:15px;color:#9FB0C2}.vz .n b{color:#fff;font-size:20px}
.pvis .wel{position:absolute;right:0;top:0;background:#C2552B;color:#fff;padding:6px 16px;border-radius:8px;font-size:22px;font-weight:800}
.pvis .vt{position:relative;font-size:30px;font-weight:800;color:#E8EEF5;line-height:1.1}.pvis .vt small{display:block;font-size:19px;font-weight:400;color:#9FB0C2}
'''

JS = r'''/* VISITA8DIC: hoja para la visita del cliente (ver herramientas/racks/visita_d2uc.py) */
var VIS={clave:'2636LP',racks:417,items:[
 ['1','HSS 8" x 3"','88" · windows both sides',1,['Sierra','Plasma'],'2636HS01'],['1B','HSS 8" x 3"','88" · windows 1 side',1,['Sierra','Plasma'],'2636HS01'],
 ['2','HSS 8" x 3"','16"',2,['Sierra'],'2636HS01'],['3','HSS 8" x 3"','32"',2,['Sierra'],'2636HS01'],
 ['8','Square tube 2" x 2"','27 7/8"',8,['Sierra'],'2636PT22'],['12','Rect. tube 3" x 2"','31 13/16"',2,['Sierra'],'2636PT32'],
 ['20','Channel 10 ga','84"',1,['Láser','Doblez'],'2636LS20'],['21','Channel 10 ga','92"',2,['Láser','Doblez'],'2636LS21'],
 ['22','Channel 10 ga','28"',2,['Cizalla','Doblez'],'2636LS20']]};
var VISEN={'Sierra':'Saw','Plasma':'Plasma','Láser':'Laser','Doblez':'Bending','Cizalla':'Shear'},VISNOW={};
function visAhora(){var x=new XMLHttpRequest();x.open('GET',BOMW+'/ahora?_='+Date.now());x.timeout=30000;
 x.onload=function(){try{var j=JSON.parse(x.responseText);if(!j||!j.ok)return;var n={};
  (j.trabajos||[]).forEach(function(t){if(t.estado==='trabajando'&&t.item&&t.compKey===VIS.clave)n[t.item]=1;});VISNOW=n;}catch(e){}};x.send();}
visAhora();setInterval(visAhora,60000);
function visPagina(){var P=window.PIEZAS||{},cnt=BOMC[VIS.clave]||{},R=VIS.racks,b=null;
 BOMV.forEach(function(x){if(x.clave===VIS.clave)b=x;});
 var J=b?(bomJuegos(b,cnt,'Corte')||0):0;b&&(J=Math.min(J,bomJuegos(b,cnt,'Doblez')||0));
 var img=function(k,c){return P[k]?'<img class="'+c+'" src="'+P[k]+'">':'<div class="'+c+'"></div>';};
 var cards=VIS.items.map(function(x){var t=x[3]*R,l=cnt[x[0]+'|'+x[4][x[4].length-1]]||0,pct=Math.min(100,Math.floor(l*100/t)),now=!!VISNOW[x[0]];
  return '<div class="c'+(now?' now':'')+'">'+img(x[5],'')+'<div class="h"><b>Item '+x[0]+'</b> '+esc(x[1])+' · '+esc(x[2])+'</div>'+
   '<div class="r">'+x[4].map(function(s){return VISEN[s]||s;}).join(' → ')+(now?' · <span class="live">● IN PROCESS NOW</span>':'')+'</div>'+
   '<div class="vbar"><i style="width:'+Math.max(2,pct)+'%"></i></div><div class="n"><b>'+nf(l)+'</b> of '+nf(t)+' pcs ('+pct+'%)</div></div>';}).join('');
 return '<div class="vt">D2UC-2 · RACK A TO B · IP LOWER<small>OpMobility USA · SO 2636 · '+nf(R)+' racks · Made at DIMACO, Silao, Gto.</small><span class="wel">WELCOME OPMOBILITY</span></div>'+
  '<div class="vz"><div class="izq"><div class="p" style="flex:1.25"><div class="pt">Rack D2UC-2 <span>· isometric view</span></div>'+img('2636OP01','big')+'</div>'+
  '<div class="p" style="flex:1"><div class="pt">Low profile (floor) <span>· sub-assembly 01</span></div>'+img('2636LP01','big')+
  '<div class="kp"><div>Complete kits<b>'+nf(J)+'</b>of '+nf(R)+'</div><div style="display:flex;gap:1.6vw"><div style="flex:none;background:none;padding:0;margin:0">Assembled<b>'+nf(Math.min(R,cnt['LP|Armado']||0))+'</b>of '+nf(R)+'</div><div style="flex:none;background:none;padding:0;margin:0;color:#ffd166">To weld<b style="color:#ffd166">'+nf(Math.max(0,(cnt['LP|Armado']||0)-(cnt['LP|Soldadura']||0)))+'</b></div></div><div>Welded<b>'+nf(Math.min(R,cnt['LP|Soldadura']||0))+'</b>of '+nf(R)+'</div></div></div></div>'+
  '<div class="p"><div class="pt">Components in process · Fabrication (Mario) <span>· live from the shop floor</span></div><div class="gr">'+cards+'</div></div></div>';}
function render(D){'''

i = s.rfind('</style>'); s = s[:i] + CSS + s[i:]
# la función de la hoja va justo antes de render(D) (después de bom_vivo, que define BOMV/BOMC/BOMW/bomJuegos)
rep('function render(D){try{bomAplica(D);}', JS.replace('function render(D){', '') + 'function render(D){try{bomAplica(D);}')
rep('if(CAL)bloques.push(["CALIDAD RACKS",null,"cal"]);', 'bloques.push(["VISITA D2UC",null,"vis"]);if(CAL)bloques.push(["CALIDAD RACKS",null,"cal"]);')
rep('''if(b[2]==="cal"){var hc="";''', '''if(b[2]==="vis"){var hv="";try{hv=visPagina();}catch(e){}return '<div class="page prk pvis'+(i===pagina?" on":"")+'">'+hv+'</div>';}
      if(b[2]==="cal"){var hc="";''')
rep('<div id="stage">', '<script src="../piezas-racks.js"></script>\n  <div id="stage">')
s = s.replace('<span class="build">r2026-12-08</span>', '<span class="build">r2026-12-08b</span>')
open(p, 'w').write(s); print('visita_d2uc ok')
