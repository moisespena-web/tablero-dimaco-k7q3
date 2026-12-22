#!/usr/bin/env python3
"""Sube a Dropbox lo que dejó correr.py (corre dentro de GitHub Actions). Uso: subir.py <carpeta>
Mismo acceso que subir_dropbox.yml: refresh token cifrado en herramientas/subir, secretos PRIV, DROPBOX_K y DROPBOX_S.
Si un archivo falla sale con error y el día NO se marca, así el siguiente intento lo repite."""
import base64, json, os, subprocess, sys, tempfile, urllib.error, urllib.parse, urllib.request
D = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'subir'); base = sys.argv[1]


def pedir(u, data, h):
    return json.load(urllib.request.urlopen(urllib.request.Request(u, data=data, headers=h), timeout=120))


with tempfile.TemporaryDirectory() as W:
    pem, rk = os.path.join(W, 'p.pem'), os.path.join(W, 'rk')
    with open(os.open(pem, os.O_WRONLY | os.O_CREAT, 0o600), 'w') as f: f.write(os.environ['PRIV'] + '\n')
    subprocess.run(['openssl', 'pkeyutl', '-decrypt', '-inkey', pem, '-pkeyopt', 'rsa_padding_mode:oaep', '-in', D + '/refresh.key', '-out', rk], check=True)
    rt = subprocess.run(['openssl', 'enc', '-d', '-aes-256-cbc', '-pbkdf2', '-in', D + '/refresh.enc', '-pass', 'file:' + rk], check=True, capture_output=True, text=True).stdout.strip()
b = base64.b64encode(('%s:%s' % (os.environ['DROPBOX_K'], os.environ['DROPBOX_S'])).encode()).decode()
at = pedir('https://api.dropboxapi.com/oauth2/token', urllib.parse.urlencode({'grant_type': 'refresh_token', 'refresh_token': rt}).encode(), {'Authorization': 'Basic ' + b})['access_token']
mal = 0
for it in json.load(open(os.path.join(base, '_destino.json'))):
    h = {'Authorization': 'Bearer ' + at, 'Content-Type': 'application/octet-stream',
         'Dropbox-API-Arg': json.dumps({'path': it['ruta'], 'mode': 'overwrite', 'mute': True}),
         'Dropbox-API-Path-Root': json.dumps({'.tag': 'namespace_id', 'namespace_id': it['ns']})}
    try: pedir('https://content.dropboxapi.com/2/files/upload', open(os.path.join(base, it['archivo']), 'rb').read(), h); print('subido', it['archivo'])
    except urllib.error.HTTPError as e: mal += 1; print('NO SUBIÓ', it['archivo'], e.code)
    except Exception as e: mal += 1; print('NO SUBIÓ', it['archivo'], type(e).__name__)
sys.exit(1 if mal else 0)
