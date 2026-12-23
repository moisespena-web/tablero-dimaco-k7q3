"""Paso 6b de la página de Racks (lo corre grupo.py después de visita_d2uc.py).
VW38LP10DIC (Moisés, 10-dic-2026): hoja "BASE VW38 · ANTOLIN" en la rotación del TV Racks (la de Mario), en español, igual que la de D2UC:
 - izquierda: isométrico de la base low profile VW38 (2639LP01) y cotas hoja 6 (2639LP01D) con juegos / armados / soldados;
 - derecha: los 6 items de la base (PTR 2" y soleras) con su dibujo y avance de la pantalla BOM (clave 2639LP2 = lote 2, MO 2639 / LP / 2).
Al pasar al siguiente lote cambiar VW.clave / VW.mo (y BOMV en bom_vivo.py)."""
p = 'racks/index.html'; s = open(p).read()
def rep(old, new):
    global s
    assert s.count(old) == 1, ('NO ENCONTRADO/UNICO', old[:70]); s = s.replace(old, new)

JS = r'''/* VW38LP10DIC: hoja de la base VW38 (ver herramientas/racks/visita_vw38.py) */
/* OC15DIC (Moisés, 15-dic-2026): los totales son los de la OC (SO 2639 · PO042107 = 113 racks) y el avance suma todos los lotes. */
var VWLOTES=[['Lote 1','2639LP1',11],['Lote 2','2639LP2',11],['Lote 3','2639LP3',11],['Lote 4','2639LP4',11],['Lote 5','2639LP5',11],['Lote 6','2639LP6',11],['Lote 7','2639LP7',11]],VWSUM=null,VWTXT='';
var VW={clave:'2639LP3',racks:113,mo:'2639 / LP / 3',items:[
 ['3','PTR 2" x 2" verde','92"',5,['Sierra'],'2639LP01D'],['4','PTR 2" x 2" verde','53"',2,['Sierra'],'2639LP01D'],
 ['5','PTR 2" x 2" verde','11 3/4"',15,['Sierra'],'2639LP01D'],['6','PTR 2" x 2" verde','2 1/2"',16,['Sierra'],'2639LP01D'],
 ['22','Solera 3/16" x 2"','11 3/4"',2,['Cizalla'],'2639LP01D'],['23','Solera 1/2" x 2"','49 13/16" · 2 dobleces 45°',4,['Sierra','Doblez'],'2639SL23']]},VWNOW={};
function vwAhora(){var x=new XMLHttpRequest();x.open('GET',BOMW+'/ahora?_='+Date.now());x.timeout=30000;
 x.onload=function(){try{var j=JSON.parse(x.responseText);if(!j||!j.ok)return;var n={};
  (j.trabajos||[]).forEach(function(t){if(t.estado==='trabajando'&&t.item&&t.compKey===VW.clave)n[t.item]=1;});VWNOW=n;}catch(e){}};x.send();}
vwAhora();setInterval(vwAhora,60000);
function vwLotes(){Promise.all(VWLOTES.map(function(l){return fetch(BOMW+'/comp?p='+l[1]+'&_='+Date.now(),{cache:'no-store'}).then(function(r){return r.json();});})).then(function(js){
 if(!js.every(function(j){return j&&j.ok;}))return;var sum={},txt=[];
 js.forEach(function(j,i){var c=j.cnt||{},m=Infinity;Object.keys(c).forEach(function(k){sum[k]=(sum[k]||0)+c[k];});
  VW.items.forEach(function(x){m=Math.min(m,Math.floor((c[x[0]+'|'+x[4][x[4].length-1]]||0)/x[3]));});
  var jg=Math.max(0,Math.min(m===Infinity?0:m,VWLOTES[i][2]));txt.push(VWLOTES[i][0]+(jg>=VWLOTES[i][2]?' ✓ terminado':' '+jg+' de '+VWLOTES[i][2]));});
 VWSUM=sum;VWTXT=txt.join(' · ');}).catch(function(){});}
vwLotes();setInterval(vwLotes,60000);
function vwPagina(){var P=window.PIEZAS||{},cnt=VWSUM||BOMC[VW.clave]||{},R=VW.racks,b=null;
 BOMV.forEach(function(x){if(x.clave===VW.clave)b=x;});
 var J=Infinity;VW.items.forEach(function(x){J=Math.min(J,Math.floor((cnt[x[0]+'|'+x[4][x[4].length-1]]||0)/x[3]));});J=Math.max(0,Math.min(J===Infinity?0:J,R));
 var img=function(k,c){return P[k]?'<img class="'+c+'" src="'+P[k]+'">':'<div class="'+c+'"></div>';};
 var cards=VW.items.map(function(x){var t=x[3]*R,l=cnt[x[0]+'|'+x[4][x[4].length-1]]||0,pct=Math.min(100,Math.floor(l*100/t)),now=!!VWNOW[x[0]];
  return '<div class="c'+(now?' now':'')+'">'+img(x[5],'')+'<div class="h"><b>Item '+x[0]+'</b> '+esc(x[1])+' · '+esc(x[2])+'</div>'+
   '<div class="r">'+x[4].join(' → ')+' · '+x[3]+' por rack'+(now?' · <span class="live">● TRABAJANDO AHORA</span>':'')+'</div>'+
   '<div class="vbar"><i style="width:'+Math.max(2,pct)+'%"></i></div><div class="n"><b>'+nf(l)+'</b> de '+nf(t)+' pz ('+pct+'%)</div></div>';}).join('');
 return '<div class="vt">VW38 INTERCOMPANY · BASE LOW PROFILE<small>Antolin Tlaxcala · SO 2639 · OC de '+nf(R)+' racks'+(VWTXT?' · '+VWTXT:'')+' · solo PTR 2" y soleras (el metal va después)</small></div>'+
  '<div class="vz"><div class="izq"><div class="p" style="flex:1.1"><div class="pt">Base low profile VW38 <span>· isométrico (hoja 5)</span></div>'+img('2639LP01','big')+'</div>'+
  '<div class="p" style="flex:1"><div class="pt">Cotas de la base <span>· hoja 6 del plano</span></div>'+img('2639LP01D','big')+
  '<div class="kp"><div>Juegos completos<b>'+nf(J)+'</b>de '+nf(R)+'</div><div style="display:flex;gap:1.6vw"><div style="flex:none;background:none;padding:0;margin:0">Armados<b>'+nf(Math.min(R,cnt['LP|Armado']||0))+'</b>de '+nf(R)+'</div><div style="flex:none;background:none;padding:0;margin:0;color:#ffd166">Por soldar<b style="color:#ffd166">'+nf(Math.max(0,(cnt['LP|Armado']||0)-(cnt['LP|Soldadura']||0)))+'</b></div></div><div>Soldados<b>'+nf(Math.min(R,cnt['LP|Soldadura']||0))+'</b>de '+nf(R)+'</div></div></div></div>'+
  '<div class="p"><div class="pt">Items de la base · Habilitado (Mario) <span>· en vivo del piso</span></div><div class="gr">'+cards+'</div></div></div>';}
'''
rep('function render(D){try{bomAplica(D);}', JS + 'function render(D){try{bomAplica(D);}')
rep('bloques.push(["VISITA D2UC",null,"vis"]);', 'bloques.push(["VISITA D2UC",null,"vis"]);bloques.push(["BASE VW38 · ANTOLIN",null,"vw"]);')
rep('''if(b[2]==="vis"){var hv="";''', '''if(b[2]==="vw"){var hw="";try{hw=vwPagina();}catch(e){}return '<div class="page prk pvis'+(i===pagina?" on":"")+'">'+hw+'</div>';}
    if(b[2]==="vis"){var hv="";''')
open(p, 'w').write(s); print('visita_vw38 ok')
