#!/usr/bin/env python3
"""Reportes de MAFESA con datos de KDM (sustituye a la regla nocturna que leía Katana; Moisés, 22-dic-2026).

Hace: MO en proceso (PDF y Excel), hojas de avance (Corte · Taladro y TM-2P · M65), Piezas Faltantes con su RFQ
(semana 1 y 2) y Dibujos de MO nuevas. NO toca estaciones ni TV (se actualizan solas) y NO escribe en KDM.

  CF_API_TOKEN=... CF_ACCOUNT_ID=... python3 correr.py --out <carpeta>      lee KDM en vivo
  python3 correr.py --foto foto.json --out <carpeta> [--now 2026-12-22T19:35]   prueba con una foto guardada
  --guardar  marca las MO como ya enviadas (dibujos) y ya surtidas (material); solo en la corrida de verdad
Deja en <out> los archivos y _destino.json ([{archivo, ns, ruta}]) para subirlos a Dropbox."""
import argparse, datetime as dt, json, os, shutil, subprocess, sys, tempfile, urllib.request
AQUI = os.path.dirname(os.path.abspath(__file__)); H = os.path.dirname(AQUI); REPO = os.path.dirname(H)
sys.path.insert(0, AQUI)
import datos
DB = '41d6583a-befb-4778-8642-d89e16275df3'
NS, CARPETA = '283552413', '/Dimaco/Mafesa/MO en proceso/'


def leer_kdm():
    sql = ' '.join(open(os.path.join(AQUI, 'consulta.sql')).read().split())
    u = 'https://api.cloudflare.com/client/v4/accounts/%s/d1/database/%s/query' % (os.environ['CF_ACCOUNT_ID'], DB)
    r = urllib.request.Request(u, data=json.dumps({'sql': sql}).encode(), headers={'Authorization': 'Bearer ' + os.environ['CF_API_TOKEN'], 'Content-Type': 'application/json'})
    j = json.load(urllib.request.urlopen(r, timeout=60))
    return json.loads(j['result'][0]['results'][0]['j'])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--foto'); ap.add_argument('--out', required=True); ap.add_argument('--now'); ap.add_argument('--guardar', action='store_true')
    a = ap.parse_args()
    now = dt.datetime.fromisoformat(a.now) if a.now else dt.datetime.now(dt.timezone.utc).replace(tzinfo=None) - dt.timedelta(hours=6)
    SEM = 'Semana %02d' % now.isocalendar()[1]   # NUMSEM01ENE (Moisés, 1-ene-2027): semana ISO en todos los reportes
    NOW, FS, FECHA = now.strftime('%Y-%m-%dT%H:%M'), now.strftime('%d-%m_%H-%M'), now.strftime('%d/%m/%Y %H:%M')
    out = os.path.abspath(a.out); os.makedirs(out, exist_ok=True)
    f = datos.foto(json.load(open(a.foto)) if a.foto else leer_kdm())
    vivas = [m for m in f['mos'] if m['status'] != 'DONE']
    if not f['so'] or not f['bom']: sys.exit('KDM no regresó órdenes o recetas: no se genera nada.')
    W = tempfile.mkdtemp(); K = lambda n: os.path.join(W, n)
    for k in ('so', 'ful', 'mos', 'ops', 'inv', 'bom', 'morr', 'var', 'pop', 'po'): json.dump({'data': f[k]}, open(K(k + '.json'), 'w'), ensure_ascii=False)
    json.dump(f['rutas'], open(K('rutas.json'), 'w')); os.makedirs(K('out')); os.makedirs(K('plan'))
    surt = os.path.join(H, 'material_surtido', 'surtido.json'); shutil.copy(surt, K('surtido.json'))
    env = dict(os.environ, SURTIDO=surt if a.guardar else K('surtido.json'), KDM_DIR=W, KDM_NOW=NOW)
    for k in ('CF_API_TOKEN', 'CF_ACCOUNT_ID'): env.pop(k, None)
    def py(s, *x, **e): subprocess.run([sys.executable, s if os.path.isabs(s) else os.path.join(AQUI, s), *x], check=True, cwd=W, env=dict(env, **e))
    base = ['--so', K('so.json'), '--ful', K('ful.json')] + [y for k in ('mos', 'ops', 'inv', 'bom', 'morr', 'var') for y in ('--' + k, K(k + '.json'))] + ['--rutas', K('rutas.json'), '--now', NOW, '--max-crear', '0']
    py('build_entregas.py', *base, '--out', K('out'), MAT_SURTIDO_GUARDAR='1' if a.guardar else '0')
    py('build_entregas.py', *base, '--plan', '--out', K('plan'), SURTIDO=K('surtido.json'), MAT_SURTIDO_GUARDAR='0')
    tvf = K('out/tv_datos.json'); tv = json.load(open(tvf)); hechos = []
    if tv['rows']:
        n = 'MO en proceso Mafesa_%s' % FS
        py('build_pdf_entregas.py', '--data', tvf, '--date', SEM + ' · ' + now.strftime('%d/%m/%Y'), '--time', 'Corte de KDM %s h' % now.strftime('%H:%M'), '--out', os.path.join(out, n + '.pdf'))
        py('build_xlsx_mo.py', FECHA, os.path.join(out, n + '.xlsx'), tvf, K('mos.json')); hechos += [n + '.pdf', n + '.xlsx']
        est = datos.estaciones(f, tv); json.dump(est, open(K('est.json'), 'w'), ensure_ascii=False)
        os.makedirs(K('hojas')); py(os.path.join(H, 'hojas_avance.py'), '--repo', REPO, '--out', K('hojas'), '--fs', FS, '--tv', tvf, '--kdm', K('est.json'), PYTHONPATH=AQUI)
        lleno = {'Corte': est['app-corte'], 'Taladro y TM-2P': est['app-taladro'] + est['app-tm2p'], 'M65': est['app-m65']}
        for e, l in lleno.items():   # una estación sin trabajo no lleva hoja vacía
            n = 'Hoja de avance - %s_%s.pdf' % (e, FS)
            if l: shutil.copy(K('hojas/' + n), out); hechos.append(n)
    n = 'Piezas Faltantes Mafesa_%s.xlsx' % FS
    py('build_pf.py', os.path.join(out, n), tvf, FECHA); hechos.append(n)
    json.dump(datos.dibujos(f), open(K('dib.json'), 'w'), ensure_ascii=False); D = os.path.join(H, 'dibujos_mo', 'dibujos_mo.py')
    py(D, 'armar', '--mos', K('dib.json'), '--out', out, '--fs', FS, '--stamp', now.strftime('%d/%m %H:%M'))
    n = 'Dibujos MO nuevas Mafesa_%s.pdf' % FS
    if os.path.exists(os.path.join(out, n)): hechos.append(n)
    pend = os.path.join(H, 'dibujos_mo', 'registro_pendiente.json')
    sin = json.load(open(pend)).get('sin_recorte', []) if os.path.exists(pend) else []
    if a.guardar: py(D, 'registrar')
    elif os.path.exists(pend): os.remove(pend)
    json.dump([dict(archivo=x, ns=NS, ruta=CARPETA + x) for x in hechos], open(os.path.join(out, '_destino.json'), 'w'), ensure_ascii=False, indent=1)
    if sin: print('SIN DIBUJO:', ', '.join(sin))
    print('LISTO %d MOs vivas · %d archivos' % (len(vivas), len(hechos))); shutil.rmtree(W)


if __name__ == '__main__': main()
