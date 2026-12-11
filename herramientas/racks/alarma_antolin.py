"""Paso 7b de la página de Racks (lo corre grupo.py después de alarma_play.py).
ANTOLIN10DIC (Moisés, 10-dic-2026): mensaje para el equipo de Habilitado. Al prender el TV Racks (primera vez de cada día, L-V):
fanfarria + aviso en pantalla + voz: "Nos asignaron fabricar 113 racks, gracias Grupo Antolin. Equipo Habilitado, ¡a hacer temblar las máquinas cortadoras!".
Se quita borrando este paso en grupo.py (o cambiando ANT_HASTA)."""
p = 'racks/index.html'; s = open(p).read()
def rep(old, new):
    global s
    assert s.count(old) == 1, ('NO ENCONTRADO/UNICO', old[:70]); s = s.replace(old, new)
rep('''  if(hm==="08:00"&&LS.get("ev-play")!==k){''',
'''  if(hoy<=ANT_HASTA&&LS.get("ev-antolin")!==hoy&&ac()&&ac().state==="running"){LS.set("ev-antolin",hoy);   /* ANTOLIN10DIC: al prender la TV, 1 vez al día */
    sonar("terminada");setTimeout(function(){sonar("terminada");},2200);   /* el texto va en el recuadro de AVISO (racksaviso / racks/aviso.json) */
    setTimeout(function(){try{var u=new SpeechSynthesisUtterance(ANT_VOZ);u.lang="es-MX";u.rate=0.95;u.volume=1;
      var v=(speechSynthesis.getVoices()||[]).filter(function(x){return /^es/i.test(x.lang);});if(v.length)u.voice=v[0];speechSynthesis.speak(u);}catch(e){}},4300);}
  if(hm==="08:00"&&LS.get("ev-play")!==k){''')
rep('''function checarReloj(){''', '''var ANT_HASTA="2027-02-01",ANT_TXT="🎺 ¡Nos asignaron fabricar 113 racks! Gracias, Grupo Antolin. Equipo Habilitado: ¡a hacer temblar las máquinas cortadoras!",
 ANT_VOZ="Nos asignaron fabricar ciento trece racks. ¡Gracias, Grupo Antolin! Equipo Habilitado: ¡a hacer temblar las máquinas cortadoras!";
function checarReloj(){''')
open(p, 'w').write(s); print('alarma_antolin ok')
