# M659NOV
# DL11OCT
# MSURT7OCT
# PZ6OCT
#!/usr/bin/env python3
"""Arma el programa de entregas MAFESA (tablero de TV + resumen privado) desde respuestas crudas de Katana.
Uso: python3 build_entregas.py --so F --ful F --mos F F F F --ops F.. --inv F.. --bom F.. --morr F.. --var F.. --now 2026-09-21T09:00 --out DIR
Cada F es un archivo con la respuesta JSON de api-read ({"data":[...]}) tal como la guarda el conector."""
import json, argparse, collections, math, datetime as dt
A=argparse.ArgumentParser()
for k in ('so','ful'): A.add_argument('--'+k,required=True)
for k in ('mos','ops','inv','bom','morr','var'): A.add_argument('--'+k,nargs='+',required=True)
A.add_argument('--now',required=True,help='hora de México ISO, ej 2026-09-21T09:00')
A.add_argument('--out',required=True)
A.add_argument('--objetivo',type=int,default=19,help='MOs que deben estar siempre en programa (regla de reposición)')
A.add_argument('--max-crear',type=int,default=8,help='tope de MOs a crear por corrida')
A.add_argument('--forzar',action='store_true',help='permite reponer fuera de L-V 8-20 (solo si Moises lo pide)')
A.add_argument('--creadas',nargs='*',default=[],help='respuestas del POST de MOs creadas en esta corrida (se agregan como abiertas)')
A.add_argument('--rutas',help='json variante -> pasos, para productos sin MO')
A.add_argument('--plan',action='store_true',help='planeador del RFQ: 9 entregas y sin tope por material (regla 10, 5-oct-2026)')
a=A.parse_args()
def L(fs):
    out=[]
    for f in (fs if isinstance(fs,list) else [fs]):
        t=open(f).read().strip()
        try: d=json.loads(t)
        except Exception: d=json.loads(json.loads(t)[0]['text'])   # formato [{type:text,text:...}]
        if isinstance(d,list) and d and isinstance(d[0],dict) and 'text' in d[0] and 'type' in d[0]: d=json.loads(d[0]['text'])
        out+= d['data'] if isinstance(d,dict) else d
    return out
MAFESA=111818362; LOC=203281; BARRA=144.0
so=[o for o in L(a.so) if o['customer_id']==MAFESA and o['status']!='PENDING']
ful=L(a.ful); mos=L(a.mos)+[ (lambda d: d.get('data',d) if isinstance(d,dict) else d)(json.load(open(f))) for f in a.creadas ]; ops=L(a.ops); inv=L(a.inv); bom=L(a.bom); morr=L(a.morr); var=L(a.var)
NOW=dt.datetime.fromisoformat(a.now); HOY=NOW.date()
# ---------- operación de máquina CNC (regla de Moisés, 26-sep-2026) ----------
# El nombre del paso CNC cambia según el plano ("CNC Ø + RECT", "CNC Ø + SLT"...); lo que manda es el Resource.
# Resource TM-2P (o el viejo "Cuadrado Mafesa", mismas piezas de cuadrado/slot) -> columna CNC (se muestra "TM-2P").
# Paso que empieza con "CNC" pero en otra máquina (solo barrenos) -> se cuenta como Taladro.
TM2P={'TM-2P','Cuadrado Mafesa'}
def normop(o):
    n=(o.get('operation_name') or '').strip(); r=(o.get('resource_name') or '').strip()
    if r in TM2P: return 'CNC'
    if n.upper().startswith('CNC'): return 'Taladro'
    return n
for o in ops: o['operation_name']=normop(o)
# ---------- demanda pendiente por SKU y OC (FIFO) ----------
socr={o['customer_ref']:o['order_created_date'][:10] for o in so}
rows={r['id']:(o,r) for o in so for r in o['sales_order_rows']}
dl=collections.Counter()
for f in ful:
    for fr in f['sales_order_fulfillment_rows']:
        rid=fr['fulfilled_row_id'] if fr['fulfilled_row_id'] in rows else fr['sales_order_row_id']
        if rid in rows and f['status']=='DELIVERED': dl[rid]+=fr['quantity']
pend=collections.defaultdict(collections.Counter)
for rid,(o,r) in rows.items():
    p=r['quantity']-dl[rid]
    if p>0: pend[r['variant_id']][o['customer_ref']]+=p
P0={v:dict(c) for v,c in pend.items()}   # pendiente original por OC (cobertura en el Excel, cambio 4)
Q={v:sorted([[oc,n] for oc,n in c.items()],key=lambda x:(socr[x[0]],x[0])) for v,c in pend.items()}
def take(v,n):
    out=[]
    for e in Q.get(v,[]):
        if n<=0: break
        t=min(e[1],n)
        if t>0: out.append((e[0],t)); e[1]-=t; n-=t
    return out
invm={x['variant_id']:x for x in inv if x['location_id']==LOC}
stk=lambda v: float(invm[v]['quantity_in_stock']) if v in invm else 0.0
for v in Q: take(v,min(stk(v),sum(e[1] for e in Q[v])))       # el stock ya va por "piezas liberadas", no a piso
# ---------- tipos y rutas ----------
byop=collections.defaultdict(list)
for o in ops: byop[o['manufacturing_order_id']].append(o)
TIPOS={frozenset(['Corte']):1,frozenset(['Corte','Taladro']):2,frozenset(['Corte','Taladro','Doblez']):3,frozenset(['Corte','CNC']):4,frozenset(['Corte','CNC','Doblez']):5}
def tipo_de(names):
    s=frozenset(set(names)-{'Limpieza & SQA'}); return TIPOS.get(s,'mixto')
def ruta(t): return 'T1' if t==1 else ('T4-5' if t in (4,5) else 'T2-3')
bomm={}
for b in bom: bomm[b['product_variant_id']]=(b['ingredient_variant_id'],float(b['quantity']))
vt={}
CU={x['id'] for x in var if x.get('cu')}
# ---------- MOs abiertas de MAFESA ----------
OPEN=('NOT_STARTED','IN_PROGRESS','PARTIALLY_COMPLETED','BLOCKED')
omos=[m for m in mos if m['status'] in OPEN and m['variant_id'] in pend]
names={x['id']:(x['sku'],x['product_or_material']['name']) for x in var if x.get('product_or_material')}
ORDOPS=['Corte','Taladro','M65','CNC','Doblez','Limpieza & SQA']
OPSTIPO={1:['Corte','Limpieza & SQA'],2:['Corte','Taladro','Limpieza & SQA'],3:['Corte','Taladro','Doblez','Limpieza & SQA'],4:['Corte','CNC','Limpieza & SQA'],5:['Corte','CNC','Doblez','Limpieza & SQA']}
def opsof(m):
    rs=sorted(byop.get(m['id'],[]),key=lambda o:(o.get('rank') or 0))
    if not rs and isinstance(vt.get(m['variant_id']),int): return [[n,'NOT_STARTED'] for n in OPSTIPO[vt[m['variant_id']]]]   # MO recién creada
    out={}
    for o in rs:
        n=o['operation_name']
        if n not in ORDOPS: continue
        if n not in out: out[n]=o['status']
        else:                                    # dos pasos que caen en la misma columna: se fusionan
            ss={out[n],o['status']}
            out[n]='COMPLETED' if ss=={'COMPLETED'} else ('NOT_STARTED' if ss=={'NOT_STARTED'} else 'IN_PROGRESS')
    return [[n,s] for n,s in out.items()]
# ---------- ventanas de entrega (L, Mi, V antes de 14:00) ----------
def es_dia_entrega(d): return d.weekday() in (0,2,4)
def slots(n=4):
    out=[]; d=HOY
    while len(out)<n:
        if es_dia_entrega(d) and (d>HOY or NOW.hour<14): out.append(d)
        d+=dt.timedelta(days=1)
    return out
S=slots(9 if a.plan else 4)
def dias_habiles(a0,b0):
    n=0; d=a0
    while d<b0:
        if d.weekday()<5: n+=1
        d+=dt.timedelta(days=1)
    return max(1,n)
# ---------- meta por ruta: promedio 2 últimas semanas completas entregadas x 1.10 ----------
lunes=HOY-dt.timedelta(days=HOY.weekday())
sem=collections.defaultdict(collections.Counter)
for f in ful:
    if f['status']!='DELIVERED' or not f.get('picked_date'): continue
    d=(dt.datetime.fromisoformat(f['picked_date'][:19])-dt.timedelta(hours=6)).date()
    w=d-dt.timedelta(days=d.weekday())
    if not (lunes-dt.timedelta(days=14)<=w<lunes): continue
    for fr in f['sales_order_fulfillment_rows']:
        rid=fr['fulfilled_row_id'] if fr['fulfilled_row_id'] in rows else fr['sales_order_row_id']
        if rid in rows: sem[w][rows[rid][1]['variant_id']]+=fr['quantity']
if a.rutas:
    for _v,_n in json.load(open(a.rutas)).items(): vt[int(_v)]=tipo_de(_n)
# tipo por variante, tomado de las operaciones de sus MOs
for m in mos:
    ns=[o['operation_name'] for o in byop.get(m['id'],[])]
    if ns: vt[m['variant_id']]=tipo_de(ns)
rutasem=collections.defaultdict(list)
for w,c in sem.items():
    acc=collections.Counter()
    for v,n in c.items(): acc[ruta(vt.get(v,2))]+=n
    for k in ('T1','T2-3','T4-5'): rutasem[k].append(acc[k])
META={k:round((sum(v)/max(1,len(v)))*1.10) for k,v in rutasem.items()}
for k in ('T1','T2-3','T4-5'): META.setdefault(k,0)
LOTE={'T2-3':max(50,round(sum(rutasem['T2-3'])/max(1,len(rutasem['T2-3']))*0.20)),'T4-5':max(20,round(sum(rutasem['T4-5'])/max(1,len(rutasem['T4-5']))*0.50)),'T1':10**9}
# ---------- avance parcial por estación (regla de Moisés, 2-oct-2026) ----------
# Las notas de la MO (additional_info) traen una línea por estación con las piezas hechas, ej.
# "TM-2P (CNC Ø + SLT): Emiliano 101/182 (02/10/2026) · 4 h 05 min hoy" o "Doblez: Miguel 244/336 (...)".
# Se pasa a la TV como av={columna:'x/y'}; la casilla en proceso muestra "x/y" en lugar del nombre.
# Va en un campo aparte (NO dentro de ops) porque el PDF y el widget desempacan ops como pares.
import re
def avance(info):
    av={}
    for ln in (info or '').split('\n'):
        mh=re.match(r'\s*([^:\n]+):(.*)',ln)
        if not mh: continue
        fr=[x for x in re.finditer(r'(?<![\d/])(\d+)\s*/\s*(\d+)(?![\d/])',mh.group(2))]
        if not fr: continue
        mm=fr[-1]; et=mh.group(1).strip().lower()
        col=('CNC' if et.startswith('tm-2p') else 'Doblez' if et.startswith('doblez') else 'Taladro' if et.startswith('taladro') else 'M65' if et.startswith('m65')
             else 'Corte' if et.startswith('corte') else 'Limpieza & SQA' if et.startswith('limpieza') else None)
        if col: av[col]='%s/%s'%(mm.group(1),mm.group(2))   # la última línea de la estación manda
    return av
# ---------- orden de ataque de MOs abiertas ----------
tv=[]
for m in omos:
    o=opsof(m); prio='prioridad' in (m.get('additional_info') or '').lower()
    pendops=[x[0] for x in o if x[1]!='COMPLETED']
    iniciada=any(x[1]!='NOT_STARTED' for x in o)
    al=take(m['variant_id'],m['remaining_quantity'] or m['planned_quantity'])
    oldest=min((socr[oc] for oc,_ in al),default='9999')
    t=tipo_de([x[0] for x in o]) if o else vt.get(m['variant_id'],'mixto')
    sku,nom=names.get(m['variant_id'],('?','?'))
    tv.append(dict(mo=m['order_no'],id=m['id'],sku=sku,nombre=nom,piezas=int(m['remaining_quantity'] or m['planned_quantity']),plan=int(m['planned_quantity'] or 0),entr=int(m.get('completed_quantity') or 0),
        deadline=(m.get('production_deadline_date') or '')[:10],prio=prio,ops=o,
        ocCob=[[oc.lstrip('0'),int(n),int(P0.get(m['variant_id'],{}).get(oc,n))] for oc,n in al],
        _g=0 if prio else (1 if iniciada else 2),_old=oldest,_casi=set(pendops)<= {'Limpieza & SQA'},_ruta=ruta(t),oc=al,
        tipo=('Tipo %d'%t) if isinstance(t,int) else 'Mixto',av=avance(m.get('additional_info')),
        cu=m['variant_id'] in CU,   # regla 10-oct-2026: 'TERM CU' = cobre, 'TERM AL' = aluminio
        ocs=(al[0][0].lstrip('0') if len(al)==1 else ', '.join('%s (%d)'%(x.lstrip('0'),n) for x,n in al))))
tv.sort(key=lambda r:(r['_g'],r['_old'],int(r['mo'].split('-')[1]) if r['mo'].split('-')[-1].isdigit() else 0))
import copy
Qm=copy.deepcopy(Q)   # demanda que NO cubren stock ni MOs abiertas (para FALTA MATERIAL)
# asignar fecha de entrega por ventana y capacidad
cap=[{k:(10**9 if k=='T1' else META[k]*dias_habiles(S[i-1] if i else HOY,S[i]+dt.timedelta(days=1))/5) for k in META} for i in range(len(S))]
usado=[collections.Counter() for _ in S]
for r in tv:
    if r['_casi']:                                  # regla 3-oct: solo falta Limpieza & SQA (Cynthia) -> no usa maquina
        r['entrega']=S[0].isoformat(); r['grp']='limp'; continue
    i=0
    if S[0]==HOY and not (r['prio'] or r['_casi']): i=1   # el mismo día de entrega sólo sale lo que ya va en limpieza
    while not (i==0 and S[0]==HOY) and i<len(S)-1 and usado[i][r['_ruta']]+r['piezas']>cap[i][r['_ruta']] and usado[i][r['_ruta']]>0: i+=1
    usado[i][r['_ruta']]+=r['piezas']; r['entrega']=S[i].isoformat(); r['grp']='urge' if r['prio'] else ('hoy' if S[i]==HOY else 'sig')
# KDM manda la fecha: si la MO tiene fecha requerida, esa se imprime (igual que la TV). La calculada solo cubre MOs sin fecha.
FREQ={m['order_no']:(m.get('production_deadline_date') or '')[:10] for m in mos}
for r in tv:
    r['_cap']=r['entrega']   # fecha por capacidad: con ella se revisa el material, para avisar a tiempo
    if FREQ.get(r['mo']):
        r['entrega']=FREQ[r['mo']]
        if r['grp'] in ('hoy','sig'): r['grp']='hoy' if r['entrega']<=HOY.isoformat() else 'sig'
# regla de Moisés 10-oct-2026 (opción B): Laura primero sobre todo; dentro de cada día de entrega, cobre antes que aluminio
tv.sort(key=lambda r:(1 if r['grp']=='limp' else 0, 0 if r['prio'] else 1, r['entrega'], 0 if r['cu'] else 1, r['_g'], r['_old']))
maq=[r for r in tv if r['grp']!='limp']; limp=[r for r in tv if r['grp']=='limp']
_sk_all={r['sku'] for r in tv}; _sk_l={r['sku'] for r in limp}
alertaLimpieza=dict(n=len(limp),skus=len(_sk_l),total=len(_sk_all),pct=round(100*len(_sk_l)/max(1,len(_sk_all)))) if limp else None
# ---------- MOs nuevas sugeridas y material a 5 días hábiles ----------
need_open=collections.Counter()
openids={m['id'] for m in mos if m['status'] in OPEN}
for rr in morr:
    if rr['manufacturing_order_id'] in openids: need_open[rr['variant_id']]+=float(rr.get('total_remaining_quantity') or 0)
mats={m for m,_ in bomm.values()}
free={m:stk(m)-need_open[m] for m in mats}
matname={x['id']:x['sku'] for x in var if x.get('type')=='material'}
matfull={x['id']:x['product_or_material'].get('name','') for x in var if x.get('type')=='material' and x.get('product_or_material')}
# requisición de almacén para las MOs abiertas del programa (consolidada por material, redondeo hacia arriba)
# MSURT7OCT · regla 7-oct-2026 (Moisés): cada MO pide su material UNA sola vez (ver herramientas/material_surtido)
import os as _os
_SURT_F=_os.environ.get('SURTIDO','surtido.json')
try: _SURT=json.load(open(_SURT_F))
except Exception: _SURT={'mos':{}}
_ya=set(_SURT.get('mos',{}))
_cortado={o['manufacturing_order_id'] for o in ops if o['operation_name']=='Corte' and o['status']=='COMPLETED'}
req=collections.Counter(); tvids={r['id'] for r in tv}; _mo_no={r['id']:r['mo'] for r in tv}; req_mos=collections.defaultdict(set)
for rr in morr:
    _mid=rr['manufacturing_order_id']
    if _mid not in tvids or _mo_no[_mid] in _ya or _mid in _cortado: continue
    _q=float(rr.get('total_remaining_quantity') or 0)
    if _q>0: req[rr['variant_id']]+=_q; req_mos[rr['variant_id']].add(_mo_no[_mid])
def _stocktxt(st_in,q_in):   # cambio 2 (5-oct): barras enteras + pulgadas que quedan en stock despues de esta MO
    r=st_in-q_in
    if r<0: return 'Faltan %d barras'%math.ceil(-r/BARRA-1e-9)
    b=int(r//BARRA); i=int(round(r-b*BARRA))
    if i>=BARRA: b+=1; i=0
    return '%d barras'%b+(' + %d"'%i if i else '')
requisicion=[dict(sku=matname.get(m,str(m)),tipo=' '.join(matfull.get(m,'').split()[:2]),medida=' '.join(matfull.get(m,'').split()[2:]),
    cantidad=math.ceil(q/BARRA-1e-9) if 'Solera' in matfull.get(m,'') else math.ceil(q),unidad='pzas' if 'Solera' in matfull.get(m,'') else 'hojas',
    exacto=round(q/BARRA,2) if 'Solera' in matfull.get(m,'') else round(q,3),
    sobrante=int(round(math.ceil(q/BARRA-1e-9)*BARRA-q)) if 'Solera' in matfull.get(m,'') else None,
    stock=_stocktxt(stk(m),q) if 'Solera' in matfull.get(m,'') else '%g hojas'%(stk(m)-q),
    falta=stk(m)<q,mos=sorted(req_mos[m],key=lambda s:int(s.split('-')[-1]) if s.split('-')[-1].isdigit() else 0))
    for m,q in sorted(req.items(),key=lambda x:(matfull.get(x[0],''),)) if q>0 and m in matfull and not matfull.get(m,'').upper().startswith('WIP') and not str(matname.get(m,'')).upper().startswith('WIP')]
if _os.environ.get('MAT_SURTIDO_GUARDAR')=='1':   # sólo la corrida de las 22:00 marca como surtidas las MOs del programa
    _nuevo={k:v for k,v in _SURT.get('mos',{}).items() if k in _mo_no.values()}
    for _r in tv: _nuevo.setdefault(_r['mo'],NOW.strftime('%Y-%m-%dT%H:%M'))
    json.dump(dict(regla='MSURT7OCT: cada MO pide su material una sola vez; quitar una MO de aqui la hace volver a salir en Material a utilizar',mos=dict(sorted(_nuevo.items(),key=lambda kv:int(kv[0].split('-')[-1]) if kv[0].split('-')[-1].isdigit() else 0))),open(_SURT_F,'w'),ensure_ascii=False,indent=1)
    print('surtido.json:',len(_nuevo),'MOs ya surtidas')
# MATCORTE15OCT: recuadro de material para la hoja de avance de Corte (todas las MOs sin Corte terminado)
_reqc=collections.Counter(); _reqc_mos=collections.defaultdict(set)
for rr in morr:
    _mid=rr['manufacturing_order_id']
    if _mid not in tvids or _mid in _cortado: continue
    _q=float(rr.get('total_remaining_quantity') or 0)
    if _q>0: _reqc[rr['variant_id']]+=_q; _reqc_mos[rr['variant_id']].add(_mo_no[_mid])
reqCorte=[dict(sku=matname.get(m,str(m)),tipo=' '.join(matfull.get(m,'').split()[:2]),medida=' '.join(matfull.get(m,'').split()[2:]),
    cantidad=math.ceil(q/BARRA-1e-9) if 'Solera' in matfull.get(m,'') else math.ceil(q),unidad='pzas' if 'Solera' in matfull.get(m,'') else 'hojas',
    exacto=round(q/BARRA,2) if 'Solera' in matfull.get(m,'') else round(q,3),
    sobrante=int(round(math.ceil(q/BARRA-1e-9)*BARRA-q)) if 'Solera' in matfull.get(m,'') else None,
    stock=_stocktxt(stk(m),q) if 'Solera' in matfull.get(m,'') else '%g hojas'%(stk(m)-q),
    falta=stk(m)<q,mos=sorted(_reqc_mos[m],key=lambda s:int(s.split('-')[-1]) if s.split('-')[-1].isdigit() else 0))
    for m,q in sorted(_reqc.items(),key=lambda x:(matfull.get(x[0],''),)) if q>0 and m in matfull and not matfull.get(m,'').upper().startswith('WIP') and not str(matname.get(m,'')).upper().startswith('WIP')]
print('Material para Corte (hoja de avance):',[(x['sku'],x['cantidad'],x['mos']) for x in reqCorte])
print('Material a utilizar (solo MOs nuevas):',[(x['sku'],x['cantidad'],x['mos']) for x in requisicion])   # sin las variantes WIP (solera ya cortada)
horizonte=[i for i,d in enumerate(S) if (a.plan or dias_habiles(HOY,d)<=5) and d!=HOY]   # el mismo día de entrega no entran MOs nuevas
abiertas_sku={m['variant_id'] for m in omos}   # un SKU con MO abierta no lleva otra
sug=[];falta=collections.Counter();bloq=collections.defaultdict(set);sinreceta=[]
for i in horizonte:
    room={k:cap[i][k]-usado[i][k] for k in cap[i]}
    cands=sorted([(min(socr[e[0]] for e in l if e[1]>0),-sum(e[1] for e in l),v) for v,l in Q.items() if sum(e[1] for e in l)>0 and v not in abiertas_sku])
    for _,_,v in cands:
        rt=ruta(vt.get(v,2)); rem=sum(e[1] for e in Q[v]); n=min(rem,LOTE[rt],room[rt])
        if n<min(20,rem): continue
        if v not in bomm: sinreceta.append(v); continue
        m,per=bomm[v]; puede=int(max(0,free[m])//per) if per>0 else n
        if puede<n and v not in bloq[m]: falta[m]+=(n-puede)*per; bloq[m].add(v)
        if not a.plan: n=int(min(n,puede))
        if (not a.plan and n<min(20,rem)) or n<1: continue
        n=int(n); _lib=max(0,free[m]); _fal=max(0,n*per-_lib)
        free[m]-=n*per; room[rt]-=n; usado[i][rt]+=n
        abiertas_sku.add(v)
        sug.append(dict(entrega=S[i].isoformat(),variant=v,sku=names.get(v,('?',''))[0],nombre=names.get(v,('','?'))[1],piezas=int(n),oc=take(v,n),material=matname.get(m,m),barras=round(n*per/(BARRA if 'Solera' in matfull.get(m,'') else 1),2),falta_in=round(_fal*(1 if 'Solera' in matfull.get(m,'') else BARRA),3),libre_in=round(_lib,3),mid=m))   # lámina: 1 'barra' = 1 hoja
# ---------- regla de reposición: crear MOs cuando Cynthia libera (sólo L-V, 8:00-20:00) ----------
huecos=max(0,a.objetivo-len(maq))   # regla 4-oct: las de Cynthia (solo Limpieza & SQA) no cuentan contra las 19
crear=[]
if a.forzar or (HOY.weekday()<5 and 8<=NOW.hour<=20):
    for x in [y for y in sug if y['sku']!='?'][:min(huecos,a.max_crear)]:   # sin SKU conocido no se crea (faltó leer la variante)
        dlx=dt.datetime.combine(dt.date.fromisoformat(x['entrega']),dt.time(19,0))   # 13:00 México = 19:00 UTC
        crear.append(dict(sku=x['sku'],nombre=x['nombre'],entrega=x['entrega'],material=x['material'],barras=x['barras'],
            body=dict(variant_id=x['variant'],location_id=LOC,planned_quantity=x['piezas'],
                production_deadline_date=dlx.strftime('%Y-%m-%dT%H:%M:00.000Z'),
                additional_info='Auto · OC '+', '.join('%s (%d)'%(oc.lstrip('0'),n) for oc,n in x['oc']))))
json.dump(dict(objetivo=a.objetivo,en_programa=len(maq),cynthia=len(limp),huecos=huecos,crear=crear),open(a.out+'/crear.json','w'),ensure_ascii=False,indent=1)
# ---------- FALTA MATERIAL (regla de Moisés, 27-sep-2026) ----------
# Material para DIAS_MAT días hábiles de producción (cubre el tiempo de entrega del proveedor).
# Estable: no depende del día en que corre. Demanda pendiente que no cubren stock ni MOs abiertas,
# OC más vieja primero, topada por la meta semanal de cada ruta x DIAS_MAT/5; más lo que aún
# consumen las MOs abiertas; menos el stock del material. Un SKU con MO abierta no suma otra; tope por SKU = LOTE de su ruta. Se redondea a barras completas (144 in).
DIAS_MAT=7
capm={k:META[k]*DIAS_MAT/5 for k in META}
usm=collections.Counter(); needm=collections.Counter(); usku=collections.Counter(); omos_v={m['variant_id'] for m in omos}
for d,oc,v,n in sorted((socr[oc],oc,v,n) for v,l in Qm.items() for oc,n in l if n>0):
    if v in omos_v: continue                      # SKU con MO abierta: su material ya va en need_open
    rt=ruta(vt.get(v,2)); k=min(n,capm[rt]-usm[rt],LOTE[rt]-usku[v])   # mismo tope de lote por SKU que el programa
    if k<=0 or v not in bomm: continue
    usm[rt]+=k; usku[v]+=k; mm,per=bomm[v]; needm[mm]+=k*per
mats_maf={bomm[v][0] for v in pend if v in bomm}   # solo soleras de terminales MAFESA
falta7={m:needm[m]+need_open[m]-stk(m) for m in mats_maf}
# ---------- MATERIAL A PEDIR (regla de Moisés, 4-oct-2026) ----------
# Solo se pide lo que falta para las MOs ABIERTAS: lo que aún consumen (receta, total_remaining_quantity)
# menos el stock de Katana menos lo que viene en OC (quantity_expected). Semana 1 = MOs con entrega en
# 7 días; semana 2 = el resto. No se compra para MOs hipotéticas ni lotes: no descapitalizar.
nd1=collections.Counter(); nd2=collections.Counter(); ent_mo={r['id']:dt.date.fromisoformat(r['_cap']) for r in tv}
for rr in morr:
    mid=rr['manufacturing_order_id']
    if mid in openids and rr['variant_id'] in mats_maf:
        q=float(rr.get('total_remaining_quantity') or 0)
        (nd1 if (ent_mo.get(mid,HOY)-HOY).days<=7 else nd2)[rr['variant_id']]+=q
expd=lambda m: float(invm[m].get('quantity_expected') or 0) if m in invm else 0.0
materialDet=[]
for m in sorted(mats_maf,key=lambda m:matname.get(m,str(m))):
    disp=stk(m)+expd(m); s1=max(0.0,nd1[m]-disp); s2=max(0.0,nd1[m]+nd2[m]-disp)-s1
    if nd1[m] or nd2[m] or s1 or s2:
        materialDet.append(dict(sku=matname.get(m,str(m)),req1=round(nd1[m]/BARRA,2),req2=round(nd2[m]/BARRA,2),inv=round(stk(m)/BARRA,2),
            exp=round(expd(m)/BARRA,2),s1=math.ceil(s1/BARRA-1e-9),s2=math.ceil((s1+s2)/BARRA-1e-9)-math.ceil(s1/BARRA-1e-9)))
material=[dict(sku=x['sku'],barras=x['s1']) for x in materialDet if x['s1']>0]
materialS2=[dict(sku=x['sku'],barras=x['s2']) for x in materialDet if x['s2']>0]
llega=HOY; k=0
while k<3:
    llega+=dt.timedelta(days=1)
    if llega.weekday()<5: k+=1
DIAS=['lunes','martes','miércoles','jueves','viernes','sábado','domingo']
datos=dict(stamp=NOW.strftime('%Y-%m-%dT%H:%M:00-06:00'),modo='entregas',material=material,
    materialNota=('Pedir hoy · llega %s %d'%(DIAS[llega.weekday()],llega.day)) if material else '',
    rows=[{k:v for k,v in r.items() if not k.startswith('_') and k!='oc'} for r in tv],requisicion=requisicion,reqCorte=reqCorte,alertaLimpieza=alertaLimpieza)
for r in datos['rows']: r['nota']=''
# ---------- regla 4-oct: SO·CR por renglón, avance por proceso en piezas, faltan pz, cruce SO-MO ----------
so_no={o['customer_ref']:o for o in so}
abiertas_so=[o for o in so if o['status'] in ('NOT_SHIPPED','PARTIALLY_DELIVERED')]
cruce=collections.defaultdict(list)
for r,rd in zip(tv,datos['rows']):
    l=sorted({oc for oc,_ in r['oc'] if oc in so_no},key=lambda oc:(socr[oc],oc))
    rd['so']=('%s · %s'%(so_no[l[0]]['order_no'],l[0].lstrip('0')[-4:]) if l else '')+(' +%d'%(len(l)-1) if len(l)>1 else '')
    rd['sos']=[so_no[oc]['order_no'] for oc in l]
    for oc in l: cruce[oc].append(r['mo'])
COLP={'CNC':'TM-2P','Limpieza & SQA':'Limpieza'}; T_=collections.Counter(); H_=collections.Counter()
for rd in datos['rows']:
    for op,st in rd['ops']:
        k_=COLP.get(op,op); q=rd['piezas']; T_[k_]+=q; av_=(rd.get('av') or {}).get(op)
        H_[k_]+= q if st=='COMPLETED' else (min(q,int(av_.split('/')[0])) if av_ else 0)
datos['avProc']=[dict(p=k_,h=H_[k_],t=T_[k_],pct=round(100*H_[k_]/T_[k_]) if T_[k_] else 0) for k_ in ['Corte','Taladro','TM-2P','Doblez','Limpieza'] if T_[k_]]
pend_so=collections.Counter()
for rid,(o,r) in rows.items():
    if o['status'] in ('NOT_SHIPPED','PARTIALLY_DELIVERED'): pend_so[o['customer_ref']]+=max(0,r['quantity']-dl[rid])
datos['faltaPz']=int(sum(pend_so.values()))
datos['soCruce']=[dict(so=o['order_no'],cr=o['customer_ref'].lstrip('0'),pend=int(pend_so[o['customer_ref']]),mos=cruce.get(o['customer_ref'],[]))
    for o in sorted(abiertas_so,key=lambda o:int(o['order_no'].split('-')[1]))]
datos['materialS2']=materialS2; datos['materialDet']=materialDet
json.dump(datos,open(a.out+'/tv_datos.json','w'),ensure_ascii=False)
json.dump(dict(meta=META,lote=LOTE,slots=[d.isoformat() for d in S],sugeridas=sug,material=material,
    bloqueados={matname.get(m,str(m)):[names.get(v,('?',))[0] for v in vs] for m,vs in bloq.items()},
    sin_receta=[names.get(v,('?',))[0] for v in set(sinreceta)],
    programadas={d.isoformat():dict(u) for d,u in zip(S,usado)}),open(a.out+'/resumen.json','w'),ensure_ascii=False,indent=1)
print('piezas cubiertas por FALTA MATERIAL (%d dias):'%DIAS_MAT,dict(usm),'META',META,'LOTE',LOTE)
print('MOs maquina:',len(maq),'| Cynthia:',len(limp),'| MOs en TV:',len(datos['rows']),'| huecos:',huecos,'| a crear:',len(crear),'| sugeridas:',len(sug),'| material faltante:',material,'| meta:',META,'| lote:',LOTE,'| entregas:',[d.isoformat() for d in S])
