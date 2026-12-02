"""Paso 4 de la página de Racks (lo corre grupo.py después de diseno_tv.py).
MADRE2DIC / UNIDAD2DIC (Moisés, 2-dic-2026): igual que en las estaciones,
 - la MO madre (2636 / 1) va arriba de sus hijas (2636 / 1 / 1, 2636 / 1 / 1 / 3...) en orden de árbol, y en dorado;
 - junto a FALTAN va la unidad del producto en Katana (pz, kit...)."""
p='racks/index.html'; s=open(p).read()
def rep(old,new):
    global s
    assert s.count(old)==1,('NO ENCONTRADO/UNICO',old[:70]); s=s.replace(old,new)
rep('function rkPaginar(xs,bloques,D){',
'''function rkRuta(m){return String(m).split(" / ").map(function(x){var n=parseInt(x,10);return isNaN(n)?x:n;});}
function rkFamilia(xs){   /* MADRE2DIC: familias juntas donde aparece la primera, en orden de árbol (madre, hija, nieta...) */
  var pos={},fam={},out=[];xs.forEach(function(r,i){var f=String(r.mo).split(" / ")[0];if(!(f in pos)){pos[f]=i;fam[f]=[];}fam[f].push(r);});
  Object.keys(pos).sort(function(a,b){return pos[a]-pos[b];}).forEach(function(f){fam[f].sort(function(a,b){var x=rkRuta(a.mo),y=rkRuta(b.mo);
    for(var i=0;i<Math.min(x.length,y.length);i++){if(x[i]!==y[i])return x[i]<y[i]?-1:1;}return x.length-y.length;});out=out.concat(fam[f]);});
  window.__RKX=out;return out;}
function rkMadre(r){var xs=window.__RKX||[];return xs.some(function(o){return o!==r&&String(o.mo).indexOf(r.mo+" / ")===0;})&&!xs.some(function(o){return o!==r&&String(r.mo).indexOf(o.mo+" / ")===0;});}
function rkHija(r){var xs=window.__RKX||[];return String(r.mo).indexOf(" / ")>0&&xs.some(function(o){return String(r.mo).indexOf(o.mo+" / ")===0;});}
function uomR(r){var u=String(r.uom||"").trim().toLowerCase();return !u||u==="pcs"||u==="pza"||u==="pzas"||u==="pc"?"pz":u;}
function rkPaginar(xs,bloques,D){xs=rkFamilia(xs);''')
rep("""  return '<div class="rkr'+(v?' v':'')+(r.prio?' pr':'')+'"><i class="rks" style="background:'+col+'"></i>'+
   '<span class="rkm'+(String(r.mo).length>8?' lg':'')+'">'+esc(String(r.mo).replace(/ \\/ /g,'/'))+'</span>'+""",
"""  var md=rkMadre(r),hj=!md&&rkHija(r);
  return '<div class="rkr'+(v?' v':'')+(r.prio?' pr':'')+(md?' md':'')+(hj?' hj':'')+'"><i class="rks" style="background:'+(md?'#E0A33A':col)+'"></i>'+
   '<span class="rkm'+(String(r.mo).length>8?' lg':'')+'">'+(md?'<b class="rkmd">★</b>':hj?'<b class="rkhj">↳</b>':'')+esc(String(r.mo).replace(/ \\/ /g,'/'))+'</span>'+""")
rep("""'<span class="rkf">FALTAN '+nf(p.pend)+'<small>de '""","""'<span class="rkf">FALTAN '+nf(p.pend)+' '+uomR(r)+'<small>de '""")
rep('</style>','.rkr.md{background:#2B2110;box-shadow:inset 0 0 0 2px #E0A33A}.rkr.md .rkm{color:#F2C46B}.rkmd{color:#F2C46B;margin-right:4px}.rkhj{color:#8FA3BA;margin-right:4px;font-weight:600}.rkr.hj .rkm{padding-left:6px}\n.rkr,.rkch{grid-template-columns:10px 150px minmax(0,1fr) 390px 180px 285px}   /* 2-dic-2026: cabe VENCIDA dd-mmm y FALTAN n kit de n sin encimarse */\n</style>')
open(p,'w').write(s); print('madre_unidad ok')
