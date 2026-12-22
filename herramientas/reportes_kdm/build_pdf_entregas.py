# M659NOV
# CYN12OCT
# COLOR11OCT
# MSURT7OCT
# PZ6B
#!/usr/bin/env python3
"""PDF 'MO en proceso · MAFESA' con el mismo contenido y orden que el Tablero de TV (programa de entregas).
Uso: python3 build_pdf_entregas.py --data tv_datos.json --date "21 de septiembre, 2026" --time "Corrida 19:07 h (hora de México)" --out X.pdf
Se imprime en blanco y negro: la prioridad no depende del color (banda gris, franja negra, pastilla URGE, negritas)."""
import argparse, json, os, sys, glob
from reportlab.lib.pagesizes import letter, landscape
from reportlab.lib import colors
from reportlab.pdfgen import canvas as canvaslib
from reportlab.pdfbase import pdfmetrics
from reportlab.lib.utils import ImageReader

# COLOR11OCT · color fijo por estación (Moisés 11-oct-2026; tono oscuro para fondo blanco)
CEST_P={"Corte":"#1F6FD1","Taladro":"#6E4BD8","M65":"#A88600","CNC":"#D6337F","Doblez":"#6F8C00","Limpieza & SQA":"#0E9C9C"}
def est_act(r):
    return next((o for o,s in r.get("ops",[]) if s!="COMPLETED"),None)
def col_act(r):
    e=est_act(r); return CEST_P.get(e,"#1B8A4B") if e else "#1B8A4B"

# PZ6OCT · regla 6-oct-2026 (Moisés): Faltan X de total + N listas

import re
LBL={"Corte":"Corte","Taladro":"Taladro","M65":"M65","CNC":"TM-2P","Doblez":"Doblez","Limpieza & SQA":"Limpieza"}
# PZ7OCT (Moisés, 6-oct-2026 23:06): el número grande es el Remaining de Katana (pend = planeadas − entregadas).
HECHO={"Corte":"cortadas","Taladro":"taladradas","M65":"hechas en M65","TM-2P":"maquinadas","Doblez":"dobladas","Limpieza":"limpias","Láser":"cortadas en láser","Router":"ruteadas","Armado":"armadas","Pintura":"pintadas","Vestido":"vestidas"}
PORH={"Corte":"por cortar","Taladro":"por taladrar","M65":"por M65","TM-2P":"por maquinar","Doblez":"por doblar","Limpieza":"por limpiar","Láser":"por cortar en láser","Router":"por rutear","Armado":"por armar","Pintura":"por pintar","Vestido":"por vestir"}

def leyenda(r):
    P=calc(r); s=[]
    if P['entr']: s.append(f"{P['entr']:,} entregadas")
    if P['listas']: s.append(f"{P['listas']:,} ya "+P['hecho']+((' → '+P['sig']) if P['sig'] else ' → entregar'))
    s.append(f"{P['faltan']:,} "+P['por'])
    return ' · '.join(s)

def avN(s):
    m=re.search(r'(\d+)\s*/\s*(\d+)',s or '');return (int(m.group(1)),int(m.group(2))) if m else None
def calc(r):
    av=r.get('av') or {}; y=max([a[1] for a in (avN(v) for v in av.values()) if a] or [0])
    piezas=int(r.get('piezas') or 0); plan=int(r.get('plan') or y or piezas)
    entr=int(r['entr']) if r.get('entr') is not None else max(0,plan-piezas); pend=max(0,plan-entr)
    ops=r.get('ops') or []; est=next((o for o,s in ops if s!='COMPLETED'),None)
    i=[o for o,_ in ops].index(est) if est else -1
    sig=LBL.get(ops[i+1][0],ops[i+1][0]) if est and i+1<len(ops) else ''
    a=avN(av.get(est)) if est else None
    listas=min(pend,max(0,a[0]-entr)) if (est and a) else (0 if est else pend)
    e_=LBL.get(est,est or '')
    return dict(plan=plan,entr=entr,pend=pend,listas=listas,faltan=max(0,pend-listas),est=e_,sig=sig,hecho=HECHO.get(e_,'hechas'),por=PORH.get(e_,'por hacer'))
def listas_op(r,op):
    a=avN((r.get('av') or {}).get(op));
    n=max(0,a[0]-calc(r)['entr']) if a else 0
    return ('%s %s'%(f"{n:,}",HECHO.get(LBL.get(op,op),'hechas'))) if a else ''
def enriquecer(rows,mos):
    """rows de tv_datos.json; mos = lista de MOs de Katana (todas las respuestas). Agrega plan y entr por MO."""
    by={m.get('order_no'):m for m in mos}
    for r in rows:
        m=by.get(r.get('mo'))
        if m: r['plan']=int(m.get('planned_quantity') or 0) or r.get('piezas'); r['entr']=int(m.get('completed_quantity') or 0)
    return rows

W,H=landscape(letter)
TC={"Tipo 1":"#17A67F","Tipo 2":"#3E8FD8","Tipo 3":"#7C74D6","Tipo 4":"#D1663C","Tipo 5":"#D19A2E","Mixto":"#8A93A6"}
TPROC={"Tipo 1":"Corte","Tipo 2":"Corte + Taladro","Tipo 3":"Corte + Taladro + Doblez","Tipo 4":"Corte + TM-2P","Tipo 5":"Corte + TM-2P + Doblez","Mixto":"Ruta especial"}
INK=colors.HexColor("#1A1A1A"); MUTED=colors.HexColor("#6B6B6B"); RULE=colors.HexColor("#D8D8D8"); BAND=colors.HexColor("#F4F5F7")
GREEN=colors.HexColor("#1B8A4B"); ORANGE=colors.HexColor("#D97706"); GREY=colors.HexColor("#9AA0A6")
PRIO_FILL=colors.HexColor("#F7E2DC"); PRIO_BAR=colors.HexColor("#1A1A1A"); SKU_FILL=colors.HexColor("#DCE8F5")
MESES=["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"]
OPK={"Corte":"corte","Taladro":"taladro","M65":"m65","CNC":"cnc","Doblez":"doblez","Limpieza & SQA":"limpieza"}
ST={"COMPLETED":"done","IN_PROGRESS":"prog","PAUSED":"prog","NOT_STARTED":"none"}
def logo():
    for p in glob.glob(os.path.join(os.path.dirname(os.path.abspath(__file__)),'dimaco_brand.py')):
        sys.path.insert(0,os.path.dirname(p))
        try:
            from dimaco_brand import logo_reader; return logo_reader()
        except Exception: pass
    return None
def pill(c,x,y,text,fill,h=7.2,fs=5.2,fg=colors.white):
    c.setFont("Helvetica-Bold",fs); w=pdfmetrics.stringWidth(text,"Helvetica-Bold",fs)+6
    c.setFillColor(fill); c.roundRect(x,y,w,h,1.8,stroke=0,fill=1)
    c.setFillColor(fg); c.drawCentredString(x+w/2,y+(h-fs)/2+0.9,text); return w
def icon(c,x,y,s,r=3.6):
    if s=="done":
        c.setFillColor(GREEN); c.circle(x,y,r,stroke=0,fill=1); c.setStrokeColor(colors.white); c.setLineWidth(1)
        p=c.beginPath(); p.moveTo(x-r*.45,y); p.lineTo(x-r*.1,y-r*.38); p.lineTo(x+r*.5,y+r*.4); c.drawPath(p,stroke=1,fill=0)
    elif s=="prog":
        c.setStrokeColor(ORANGE); c.setLineWidth(1); c.setFillColor(colors.white); c.circle(x,y,r,stroke=1,fill=1)
        c.setFillColor(ORANGE); p=c.beginPath(); p.moveTo(x,y+r); p.arcTo(x-r,y-r,x+r,y+r,90,-180); p.close(); c.drawPath(p,stroke=0,fill=1)
    else:
        c.setStrokeColor(GREY); c.setLineWidth(.9); c.setFillColor(colors.white); c.circle(x,y,r,stroke=1,fill=1); c.line(x-r*.5,y,x+r*.5,y)
    c.setLineWidth(1)
def ell(t,f,s,w):
    if pdfmetrics.stringWidth(t,f,s)<=w: return t
    while t and pdfmetrics.stringWidth(t+"…",f,s)>w: t=t[:-1]
    return t+"…"
def wrapw(t,f,s,w):
    out=[""]
    for tok in t.split(", "):
        cand=(out[-1]+", "+tok) if out[-1] else tok
        if pdfmetrics.stringWidth(cand,f,s)<=w or not out[-1]: out[-1]=cand
        else: out[-1]+=","; out.append(tok)
    return out
def fit(t,f,w,a,b):
    s=a
    while s>b and pdfmetrics.stringWidth(t,f,s)>w: s-=.1
    return s
def fdate(iso):
    if not iso: return ""
    y,m,d=iso.split("-"); return f"{d}-{MESES[int(m)-1]}"
COLS=[("mo","MO",62),("so","SO · CR",62),("sku","SKU",74),("nombre","Nombre",100),("piezas","Faltan",54),("oc","# OC",78),
      ("corte","Corte",30),("taladro","Taladro",34),("m65","M65",26),("cnc","TM-2P",28),("doblez","Doblez",32),("limpieza","Limpieza & SQA",56),("entrega","Entrega",38)]
def build(D,out,date_str,time_str=None):
    rows=D["rows"]; c=canvaslib.Canvas(out,pagesize=(W,H)); c.setTitle("MO en proceso MAFESA")
    top=H-30; img=logo()
    if img:
        iw,ih=img.getSize(); c.drawImage(img,36,top-26,width=34*iw/ih,height=34,mask="auto")
    c.setFillColor(INK); c.setFont("Helvetica-Bold",16); c.drawCentredString(W/2,top-6,"MO en proceso")
    c.setFont("Helvetica",9.5); c.setFillColor(MUTED); c.drawCentredString(W/2,top-19,"Programa de entregas · orden de ataque (entregas L, Mi y V antes de 14:00)")
    c.setFont("Helvetica-Bold",10); c.setFillColor(INK); c.drawRightString(W-36,top-6,"Cliente: MAFESA")
    c.setFont("Helvetica",8.5); c.setFillColor(MUTED); c.drawRightString(W-36,top-18,date_str)
    dy=0
    if time_str: c.setFont("Helvetica",7.6); c.drawRightString(W-36,top-27,time_str); dy=8
    c.setFont("Helvetica",8.5); c.drawRightString(W-36,top-28-dy,f"{len(rows)} Make orders · {sum(r['piezas'] for r in rows):,} piezas")
    y=top-36-dy; c.setStrokeColor(RULE); c.line(36,y,W-36,y)
    # material faltante
    mt=D.get("material") or []
    y-=6
    if not mt:   # cambio 3 (5-oct)
        c.setStrokeColor(colors.HexColor("#1E7B34")); c.setLineWidth(1.2); c.setFillColor(colors.HexColor("#EAF6EC")); c.roundRect(36,y-16,W-72,16,3,stroke=1,fill=1); c.setLineWidth(1)
        c.setFillColor(INK); c.setFont("Helvetica-Bold",8); c.drawString(44,y-11,"MATERIAL PARA MOs ABIERTAS: Completo"); y-=22
    if mt:
        lab="MATERIAL PARA MOs ABIERTAS · falta:"; x0=44+pdfmetrics.stringWidth(lab,"Helvetica-Bold",8)+8
        chips=[f"{m['sku']}  {m['barras']} barras" for m in mt]; lines=[[]]; x=x0
        for t in chips:
            w=pdfmetrics.stringWidth(t,"Courier-Bold",8)+14
            if x+w>W-44 and lines[-1]: lines.append([]); x=x0
            lines[-1].append(t); x+=w
        nota=D.get("materialNota","")
        bh=8+12*len(lines)+(10 if nota else 0)
        c.setStrokeColor(INK); c.setLineWidth(1.4); c.setFillColor(colors.HexColor("#FBECEC"))
        c.roundRect(36,y-bh,W-72,bh,3,stroke=1,fill=1); c.setLineWidth(1)
        c.setFillColor(INK); c.setFont("Helvetica-Bold",8); c.drawString(44,y-13,lab)
        yy=y-13
        for ln in lines:
            x=x0
            for t in ln:
                c.setFont("Courier-Bold",8); c.setFillColor(INK); c.drawString(x,yy,t); x+=pdfmetrics.stringWidth(t,"Courier-Bold",8)+14
            yy-=12
        if nota: c.setFont("Helvetica",7.2); c.setFillColor(MUTED); c.drawString(x0,yy+2,nota)
        y-=bh+6
    al=D.get("alertaLimpieza")
    _hay_limp=any(x.get("grp")=="limp" for x in rows) and any(x.get("grp")!="limp" for x in rows)   # CYN12OCT
    if al and not _hay_limp:
        c.setStrokeColor(INK); c.setLineWidth(1.2); c.setFillColor(colors.HexColor("#FFFFFF")); c.roundRect(36,y-16,W-72,16,3,stroke=1,fill=1); c.setLineWidth(1)
        c.setFillColor(INK); c.setFont("Helvetica-Bold",8); c.drawString(44,y-11,"CYNTHIA: %d ÓRDENES (%d%%) ESPERAN LIMPIEZA & SQA — terminemos su limpieza e inspección y liberémoslas en KDM para que entren órdenes nuevas a las máquinas."%(al["n"],al["pct"]))
        y-=22
    # tabla
    xs,x={},36; sc=(W-72)/sum(w for _,_,w in COLS)
    for k,_,w in COLS: xs[k]=(x,w*sc); x+=w*sc
    TW=x-36; n=len(rows); rh=15.5 if n<=18 else (14 if n<=22 else (12.4 if n<=26 else 10.6))
    def HDR(y):
        c.setFillColor(BAND); c.rect(36,y-15,TW,15,stroke=0,fill=1); c.setFont("Helvetica-Bold",6.6); c.setFillColor(INK)
        for k,l,_ in COLS:
            cx,w=xs[k]
            ko={v_:k_ for k_,v_ in OPK.items()}.get(k)
            if ko: c.setFillColor(colors.HexColor(CEST_P.get(ko,"#333333"))); c.drawCentredString(cx+w/2,y-10.5,l); c.rect(cx+3,y-14.2,w-6,1.6,stroke=0,fill=1); c.setFillColor(INK)
            elif k in ("piezas",): c.drawCentredString(cx+w/2,y-10.5,l)
            else: c.drawString(cx+2,y-10.5,l)
        return y-15
    y=HDR(y)
    nl=[r for r in rows if r.get("grp")=="limp"]
    def _fila(i,r,y):   # CYN12OCT
        if r.get("grp")=="limp" and (i==0 or rows[i-1].get("grp")!="limp"):
            c.setFillColor(colors.HexColor("#E6E6E6")); c.rect(36,y-rh-2,TW,rh+2,stroke=0,fill=1)
            c.setFillColor(INK); c.rect(36,y-rh-2,6.5,rh+2,stroke=0,fill=1); c.setFont("Helvetica-Bold",7.4)
            c.drawString(46,y-rh+3.4,"SOLO FALTA LIMPIEZA & SQA · CYNTHIA · %d órdenes · %s pz  (no ocupan máquina; no cuentan en las 19 MOs del programa)"%(len(nl),f"{sum(x['piezas'] for x in nl):,}"))
            y-=rh+2
        NF="Helvetica-Bold" if r.get("prio") else "Helvetica"
        ocl=wrapw(r.get("ocs",""),NF,6.6,xs["oc"][1]-4); RH=rh+max(0,len(ocl)-1)*7.2+(10 if (calc(r)["entr"]+calc(r)["listas"])>0 else 0)   # cambio 5 (5-oct): # OC en varias líneas, sin achicar letra
        if y-RH<46:
            c.setFont("Helvetica",6.2); c.setFillColor(MUTED); c.drawRightString(W-36,24,"continúa en la siguiente página"); c.showPage(); y=HDR(H-36)
        acc=colors.HexColor(col_act(r)); prio=bool(r.get("prio"))
        if prio: c.setFillColor(PRIO_FILL); c.rect(36,y-RH,TW,RH,stroke=0,fill=1)
        elif i%2: c.setFillColor(colors.HexColor("#FAFAFB")); c.rect(36,y-RH,TW,RH,stroke=0,fill=1)
        c.setFillColor(PRIO_BAR if prio else acc); c.rect(36,y-RH,6.5 if prio else 2.6,RH,stroke=0,fill=1)
        NF="Helvetica-Bold" if prio else "Helvetica"; ty=y-rh+4.6
        c.setFont("Helvetica-Bold",6.8); c.drawString(xs["mo"][0]+2,ty,r["mo"])
        if prio: pill(c,xs["mo"][0]+4+pdfmetrics.stringWidth(r["mo"],"Helvetica-Bold",6.8),y-rh+3.6,"URGE",PRIO_BAR,h=6.6,fs=4.8)
        wcu=0
        if r.get("cu") and not prio: wcu=pill(c,xs["mo"][0]+4+pdfmetrics.stringWidth(r["mo"],"Helvetica-Bold",6.8),y-rh+3.6,"CU",colors.HexColor("#8A4A22"),h=6.6,fs=4.8)+2   # regla 10-oct: cobre (se ve en B/N)
        cx,cw=xs["so"]; c.setFillColor(INK); c.setFont("Helvetica-Bold",6.4); c.drawString(cx+2,ty,ell(r.get("so",""),"Helvetica-Bold",6.4,cw-4))
        cx,cw=xs["sku"]; c.setFillColor(SKU_FILL); c.roundRect(cx+1,y-rh+2.6,cw-4,rh-5.2,1.6,stroke=0,fill=1)
        c.setFillColor(INK); c.setFont("Courier-Bold",6.6); c.drawString(cx+3,ty,ell(r["sku"],"Courier-Bold",6.6,cw-8))
        cx,cw=xs["nombre"]; c.setFont(NF,6.4); c.drawString(cx+2,ty,ell(r["nombre"],NF,6.4,cw-4))
        cx,cw=xs["piezas"]; P=calc(r); a_=f"{P['pend']:,}"; b_=f" de {P['plan']:,}"; wa=pdfmetrics.stringWidth(a_,"Helvetica-Bold",7); wb=pdfmetrics.stringWidth(b_,"Helvetica",5.6); x_=cx+cw/2-(wa+wb)/2
        c.setFillColor(INK); c.setFont("Helvetica-Bold",7); c.drawString(x_,ty,a_); c.setFillColor(MUTED); c.setFont("Helvetica",5.6); c.drawString(x_+wa,ty,b_); c.setFillColor(INK)
        cx,cw=xs["oc"]; c.setFillColor(INK); c.setFont(NF,6.6)
        for k_,ln_ in enumerate(ocl): c.drawString(cx+2,ty-k_*7.2,ln_)
        done=all(s=="COMPLETED" for _,s in r["ops"]) and r["ops"]
        for op,s in r["ops"]:
            k=OPK.get(op)
            if k:
                cx,cw=xs[k]; av=(r.get("av") or {}).get(op)
                if av and s!="COMPLETED":
                    av=listas_op(r,op) or av; c.setFillColor(ORANGE); c.setFont("Helvetica-Bold",fit(av,"Helvetica-Bold",cw-2,6.2,4.4)); c.drawCentredString(cx+cw/2,ty,av)
                else: icon(c,cx+cw/2,y-rh/2,ST.get(s,"none"))
        cx,cw=xs["entrega"]; c.setFillColor(INK); c.setFont("Helvetica-Bold",6.6); c.drawString(cx+2,ty,fdate(r.get("entrega")))
        if done: pill(c,xs["mo"][0]+4+wcu+pdfmetrics.stringWidth(r["mo"],"Helvetica-Bold",6.8),y-rh+3.6,"CERRAR MO",PRIO_BAR,h=6.6,fs=4.6)
        P_=calc(r)
        if P_["entr"]+P_["listas"]>0:   # PZ6B barra + leyenda
            yb=y-RH+3.2; x0=xs["sku"][0]+2; lt=leyenda(r); c.setFont("Helvetica",5.6); c.setFillColor(INK); c.drawString(x0,yb,lt)
            bx=x0+pdfmetrics.stringWidth(lt,"Helvetica",5.6)+8; bw=(xs["entrega"][0]-4)-bx; T_=P_["plan"] or 1
            for n_,col_ in ((P_["entr"],"#1F7A3A"),(P_["listas"],"#5B9BD5"),(P_["faltan"],"#E1E5EA")):
                w_=bw*n_/T_
                if w_>0: c.setFillColor(colors.HexColor(col_)); c.rect(bx,yb-0.4,w_,4.2,stroke=0,fill=1); bx+=w_
            c.setFillColor(INK)
        c.setStrokeColor(RULE); c.setLineWidth(.4); c.line(36,y-RH,36+TW,y-RH); y-=RH
        return y
    for i,r in enumerate(rows):
        if _hay_limp and r.get("grp")=="limp": continue   # CYN12OCT: lo de Cynthia va en su propia hoja
        y=_fila(i,r,y)
    c.setFillColor(BAND); c.rect(36,y-rh,TW,rh,stroke=0,fill=1); c.setFillColor(INK); c.setFont("Helvetica-Bold",7.2)
    if _hay_limp:   # CYN12OCT
        nm=[x for x in rows if x.get("grp")!="limp"]
        c.drawString(41,y-rh+4.6,f"TOTAL EN MÁQUINAS · {len(nm)} Make orders  (Cynthia: {len(nl)} órdenes en la hoja aparte)"); cx,cw=xs["piezas"]; c.drawCentredString(cx+cw/2,y-rh+4.6,f"{sum(calc(x)['pend'] for x in nm):,} de {sum(calc(x)['plan'] for x in nm):,}"); y-=rh
    else:
        c.drawString(41,y-rh+4.6,f"TOTAL · {n} Make orders ({n-len(nl)} en máquina + {len(nl)} con Cynthia)"); cx,cw=xs["piezas"]; c.drawCentredString(cx+cw/2,y-rh+4.6,f"{sum(calc(r)['pend'] for r in rows):,} de {sum(calc(r)['plan'] for r in rows):,}"); y-=rh
    # leyendas
    y-=13; x=36; c.setFont("Helvetica",6.2)
    for o_,l_ in (("Corte","CORTE"),("Taladro","TALADRO"),("M65","M65"),("CNC","TM-2P"),("Doblez","DOBLEZ"),("Limpieza & SQA","LIMPIEZA")):
        c.setFillColor(colors.HexColor(CEST_P[o_])); c.rect(x,y-3.4,4,8,stroke=0,fill=1); c.setFont("Helvetica-Bold",6.4); c.drawString(x+6,y-1,l_); x+=pdfmetrics.stringWidth(l_,"Helvetica-Bold",6.4)+16
    c.setFont("Helvetica-Oblique",6.2); c.setFillColor(MUTED); c.drawString(x,y-1,"= color de cada estación · la rayita de cada MO es la estación donde está")
    y-=12; x=36
    for s,l in (("done","Completada"),("prog","En progreso"),("none","No iniciada")):
        icon(c,x+4,y,s); c.setFillColor(colors.HexColor("#333333")); c.setFont("Helvetica",6.4); c.drawString(x+11,y-2.2,l); x+=pdfmetrics.stringWidth(l,"Helvetica",6.4)+26
    c.setFillColor(ORANGE); c.setFont("Helvetica-Bold",6.4); c.drawString(x,y-2.2,"724 dobladas"); c.setFillColor(colors.HexColor("#333333")); c.setFont("Helvetica",6.4)
    c.drawString(x+pdfmetrics.stringWidth("724 dobladas","Helvetica-Bold",6.4)+3,y-2.2,"= ya hechas en esa estación (pasan a la siguiente) · Faltan X de Y = lo que falta entregar de la MO, según KDM"); y-=10; x=36  # LEY9NOV
    for col_,l_ in (("#1F7A3A","entregadas"),("#5B9BD5","ya hechas → sig."),("#E1E5EA","por hacer")):
        c.setFillColor(colors.HexColor(col_)); c.rect(x,y-3.6,10,5,stroke=0,fill=1); c.setFillColor(colors.HexColor("#333333")); c.setFont("Helvetica",6.4); c.drawString(x+13,y-2.2,l_); x+=pdfmetrics.stringWidth(l_,"Helvetica",6.4)+24
    if any(r.get("prio") for r in rows):
        c.setFillColor(PRIO_FILL); c.rect(x,y-4,22,8,stroke=0,fill=1); c.setFillColor(PRIO_BAR); c.rect(x,y-4,3.2,8,stroke=0,fill=1)
        pill(c,x+5.5,y-3.2,"URGE",PRIO_BAR,h=6.4,fs=4.8); c.setFillColor(colors.HexColor("#333333")); c.setFont("Helvetica",6.4)
        c.drawString(x+27,y-2.2,"Renglón sombreado = prioridad del cliente (va primero)")
    if any(r.get("cu") for r in rows):
        y-=11; x=36; w=pill(c,x,y-3.2,"CU",colors.HexColor("#8A4A22"),h=6.4,fs=4.8); c.setFillColor(colors.HexColor("#333333")); c.setFont("Helvetica",6.4)
        c.drawString(x+w+4,y-2.2,"= cobre (va primero dentro de su día de entrega)")
    # requisición
    req=[]   # MATCORTE15OCT: el Material a utilizar ya no va en MO en proceso (va en la hoja de avance de Corte)
    if req and y<=150:
        c.setStrokeColor(RULE); c.setLineWidth(.6); c.line(36,34,W-36,34); c.setFillColor(INK); c.setFont("Helvetica-Bold",7.4)
        c.setFont("Helvetica",6.2); c.setFillColor(MUTED); c.drawRightString(W-36,24,"Página 1")
        c.showPage(); y=H-30
        c.setFillColor(INK); c.setFont("Helvetica-Bold",12); c.drawString(36,y-6,"MO en proceso MAFESA · Material a utilizar")
        c.setFont("Helvetica",8.5); c.setFillColor(MUTED); c.drawRightString(W-36,y-6,date_str+(" · "+time_str if time_str else "")); y-=14
    if False:   # MATCORTE15OCT
        y-=16; c.setFillColor(INK); c.setFont("Helvetica-Bold",9); c.drawString(36,y,"Material a utilizar: nada nuevo")
        c.setFont("Helvetica",7); c.setFillColor(MUTED); c.drawString(36,y-11,"Todas las MOs del programa ya recibieron su solera. Cada MO pide su material una sola vez."); y-=14
    if req and y>120:
        y-=16; c.setFillColor(INK); c.setFont("Helvetica-Bold",9); c.drawString(36,y,"Material a utilizar"); y-=4
        ws=[80,66,58,62,40,80]; hd=["Material (SKU)","Tipo","Medida","Solicitar","Sobrante","Soleras en stock"]
        c.setFillColor(BAND); c.rect(36,y-13,sum(ws),13,stroke=0,fill=1); c.setFillColor(INK); c.setFont("Helvetica-Bold",6.6); x=36
        for h,w in zip(hd,ws): c.drawString(x+3,y-9,h); x+=w
        y0=y-13; half=len(req);   # una sola columna (5-oct, ahora lleva Sobrante y Soleras en stock)
        rr=max(8.5,min(12.5,(y0-50)/max(1,half))); X0s=[36,36+sum(ws)+24]
        if False:
            x=X0s[1]; c.setFillColor(BAND); c.rect(x,y,sum(ws),-13,stroke=0,fill=1); c.setFillColor(INK); c.setFont("Helvetica-Bold",6.6)
            for h,w in zip(hd,ws): c.drawString(x+3,y-9,h); x+=w
        ymin=y0
        for i,m in enumerate(req):
            col=0 if i<half else 1; yy=y0-(i-col*half)*rr
            if yy-rr<44: continue
            x=X0s[col]; c.setFillColor(INK); c.setFont("Courier-Bold",6.6); c.drawString(x+3,yy-8,m["sku"]); x+=ws[0]
            c.setFont("Helvetica",6.6); c.drawString(x+3,yy-8,m["tipo"]); x+=ws[1]; c.drawString(x+3,yy-8,m["medida"]); x+=ws[2]
            c.setFont("Helvetica-Bold",6.9); c.drawString(x+3,yy-8,f"{m['cantidad']} {m['unidad']}"); x+=ws[3]
            c.setFont("Helvetica",6.6); c.drawString(x+3,yy-8,(str(m['sobrante'])+'"') if m.get('sobrante') else "—"); x+=ws[4]
            c.setFont("Helvetica-Bold",6.6); c.setFillColor(colors.HexColor("#B42318") if m.get("falta") else INK); c.drawString(x+3,yy-8,m.get("stock","")); c.setFillColor(INK)
            c.setStrokeColor(RULE); c.setLineWidth(.4); c.line(X0s[col],yy-rr,X0s[col]+sum(ws),yy-rr); ymin=min(ymin,yy-rr)
        y=ymin
        c.setFont("Helvetica-Oblique",5.8); c.setFillColor(MUTED); c.drawString(36,y-8,"Solo MOs nuevas (cada MO recibe su solera una sola vez): "+", ".join(sorted({mo for m in req for mo in m.get("mos",[])},key=lambda s:int(s.split("-")[-1])))+". Redondeado a piezas completas (1 pieza de solera = 144 in).")
    c.setStrokeColor(RULE); c.setLineWidth(.6); c.line(36,34,W-36,34); c.setFillColor(INK); c.setFont("Helvetica-Bold",7.4)
    c.setFont("Helvetica",6.2); c.setFillColor(MUTED); c.drawRightString(W-36,24,"DIMACO METALMECANICA · Datos en vivo desde KDM · mismo programa que el tablero de TV")
    c.showPage()
    if _hay_limp:   # CYN12OCT: hoja de Cynthia
        y=H-30
        if img:
            iw,ih=img.getSize(); c.drawImage(img,36,y-26,width=34*iw/ih,height=34,mask="auto")
        c.setFillColor(INK); c.setFont("Helvetica-Bold",16); c.drawCentredString(W/2,y-6,"MO en proceso · Limpieza & SQA (Cynthia)")
        c.setFont("Helvetica",9.5); c.setFillColor(MUTED); c.drawCentredString(W/2,y-19,f"Solo les falta Limpieza & SQA · no ocupan máquina · no cuentan en las {len(nm)} MOs del programa")
        c.setFont("Helvetica-Bold",10); c.setFillColor(INK); c.drawRightString(W-36,y-6,"Cliente: MAFESA")
        c.setFont("Helvetica",8.5); c.setFillColor(MUTED); c.drawRightString(W-36,y-18,date_str)
        if time_str: c.setFont("Helvetica",7.6); c.drawRightString(W-36,y-27,time_str)
        y-=44; c.setStrokeColor(RULE); c.line(36,y,W-36,y); y-=6
        if al:
            c.setStrokeColor(INK); c.setLineWidth(1.2); c.setFillColor(colors.HexColor("#FFFFFF")); c.roundRect(36,y-16,W-72,16,3,stroke=1,fill=1); c.setLineWidth(1)
            c.setFillColor(INK); c.setFont("Helvetica-Bold",8); c.drawString(44,y-11,"CYNTHIA: %d ÓRDENES (%d%%) ESPERAN LIMPIEZA & SQA — terminemos su limpieza e inspección y liberémoslas en KDM para que entren órdenes nuevas a las máquinas."%(al["n"],al["pct"]))
            y-=22
        y=HDR(y)
        for i,r in enumerate(rows):
            if r.get("grp")=="limp": y=_fila(i,r,y)
        c.setFillColor(BAND); c.rect(36,y-rh,TW,rh,stroke=0,fill=1); c.setFillColor(INK); c.setFont("Helvetica-Bold",7.2)
        c.drawString(41,y-rh+4.6,f"TOTAL CYNTHIA · {len(nl)} Make orders (solo Limpieza & SQA)"); cx,cw=xs["piezas"]; c.drawCentredString(cx+cw/2,y-rh+4.6,f"{sum(calc(x)['pend'] for x in nl):,} de {sum(calc(x)['plan'] for x in nl):,}"); y-=rh
        c.setStrokeColor(RULE); c.setLineWidth(.6); c.line(36,34,W-36,34)
        c.setFont("Helvetica",6.2); c.setFillColor(MUTED); c.drawRightString(W-36,24,"DIMACO METALMECANICA · Hoja de Cynthia (Limpieza & SQA) · mismo programa que el tablero de TV")
        c.showPage()
    sc_=[]   # regla 5-oct (Moisés): la página "Cruce de órdenes de venta abiertas contra MOs" ya NO va en el PDF (sigue en widget y Excel)
    if sc_:
        y=H-30; c.setFillColor(INK); c.setFont("Helvetica-Bold",12); c.drawString(36,y-6,"Cruce de órdenes de venta abiertas contra MOs")
        c.setFont("Helvetica",8.5); c.setFillColor(MUTED); c.drawRightString(W-36,y-6,date_str+(" · "+time_str if time_str else ""))
        sin=[x for x in sc_ if not x["mos"]]
        c.setFont("Helvetica",8); c.drawString(36,y-20,"%d SO abiertas · %d con MO en programa · sin MO: %s · faltan %s pz para cerrarlas"%(len(sc_),len(sc_)-len(sin),", ".join(x["so"] for x in sin) or "ninguna",f"{sum(x['pend'] for x in sc_):,}"))
        y-=32; ws=[50,50,70,560]; hd=["SO","CR","Pz pendientes","MOs que la surten"]
        c.setFillColor(BAND); c.rect(36,y-13,sum(ws),13,stroke=0,fill=1); c.setFillColor(INK); c.setFont("Helvetica-Bold",7); x=36
        for h_,w in zip(hd,ws): c.drawString(x+3,y-9,h_); x+=w
        y-=13; rr=min(18,(y-50)/max(1,len(sc_)))
        for x_ in sc_:
            if not x_["mos"]: c.setFillColor(colors.HexColor("#FBECEC")); c.rect(36,y-rr,sum(ws),rr,stroke=0,fill=1)
            c.setFillColor(INK); c.setFont("Helvetica-Bold",7.4); xx=36; c.drawString(xx+3,y-rr+5,x_["so"]); xx+=ws[0]
            c.setFont("Helvetica",7.4); c.drawString(xx+3,y-rr+5,x_["cr"]); xx+=ws[1]; c.drawRightString(xx+ws[2]-8,y-rr+5,f"{x_['pend']:,}"); xx+=ws[2]
            if x_["mos"]: c.drawString(xx+3,y-rr+5,ell(" · ".join(x_["mos"]),"Helvetica",7.4,ws[3]-6))
            else: c.setFont("Helvetica-Bold",7.4); c.setFillColor(colors.HexColor("#B42318")); c.drawString(xx+3,y-rr+5,"SIN MO — no hay orden de fabricación abierta para esta SO")
            c.setStrokeColor(RULE); c.setLineWidth(.4); c.line(36,y-rr,36+sum(ws),y-rr); y-=rr
        c.setStrokeColor(RULE); c.setLineWidth(.6); c.line(36,34,W-36,34)
        c.setFont("Helvetica",6.2); c.setFillColor(MUTED); c.drawRightString(W-36,24,"DIMACO METALMECANICA · Datos en vivo desde KDM")
        c.showPage()
    c.save()
if __name__=="__main__":
    ap=argparse.ArgumentParser(); ap.add_argument("--data",required=True); ap.add_argument("--date",required=True); ap.add_argument("--time"); ap.add_argument("--out",required=True)
    a=ap.parse_args(); build(json.load(open(a.data)),a.out,a.date,a.time); print("wrote",a.out)
