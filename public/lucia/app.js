const $ = id => document.getElementById(id);
const cuerpo = document.body, espera = ms => new Promise(r => setTimeout(r, ms));
const guarda = { leer(k) { try { return localStorage.getItem(k); } catch { return null; } }, poner(k, v) { try { localStorage.setItem(k, v); } catch {} } };
let datos = null, leido = 0, turno = 0, nombre = '', conVoz = guarda.leer('lucia-voz') !== 'no';

/* ---------- Pantalla ---------- */
function poner(estado, { linea = '', texto, detalle = '' } = {}) {
  cuerpo.dataset.estado = estado; Avatar.estado(estado);
  $('estado').textContent = linea; $('detalle').textContent = detalle;
  if (texto !== undefined) escribir(texto);
  const activo = estado === 'escuchando' || estado === 'hablando';
  $('hablar').setAttribute('aria-label', activo ? 'Detener' : $('campo').value.trim() ? 'Enviar pregunta' : 'Hablar con Lucia');
}
function escribir(texto) {
  const h = $('texto'); h.replaceChildren(); h.className = texto.length > 60 ? 'medio' : '';
  for (const l of texto.split(/\n+/).map(x => x.trim()).filter(Boolean)) {
    const s = document.createElement('span'); s.className = 'linea';
    l.split(/\s+/).forEach((p, i) => { const w = document.createElement('span'); w.className = 'p dicha'; w.textContent = p; if (i) s.append(' '); s.append(w); });
    h.append(s);
  }
}
const nodo = (tipo, clase, texto) => { const e = document.createElement(tipo); if (clase) e.className = clase; if (texto !== undefined) e.textContent = texto; return e; };
function fila(x) {
  const d = nodo('details'), s = nodo('summary'), aviso = x.bloqueado ? 'Bloqueado' : x.vencido ? 'Vencido' : x.aprobar ? 'Por aprobar' : '';
  const sub = [x.enAgenda && x.hora, aviso, x.proyecto].filter(Boolean).join(' · ');
  if (x.semaforo) s.append(nodo('i', `luz ${x.semaforo}`));
  const t = nodo('span'); t.append(nodo('b', '', x.titulo)); if (sub) t.append(nodo('small', aviso ? 'aviso' : '', sub)); s.append(t); d.append(s);
  const mas = [x.siguiente && `Lo que sigue: ${x.siguiente}`, x.dia && `Fecha: ${Datos.fecha(x.dia)}${x.hora ? `, ${x.hora}` : ''}`].filter(Boolean);
  for (const m of mas.length ? mas : ['Sin más detalles en Synapse.']) d.append(nodo('p', '', m));
  return d;
}
function bloque(titulo, lista, cupo) {
  const s = nodo('section'), h = nodo('h2', '', titulo); h.append(nodo('span', '', lista.length)); s.append(h);
  let i = 0; const boton = nodo('button', 'mas');
  const pinta = cuantos => {
    for (const x of lista.slice(i, i + cuantos)) s.insertBefore(fila(x), boton);
    i += cuantos; const faltan = lista.length - i; boton.hidden = faltan <= 0; boton.textContent = `Ver ${Math.min(20, faltan)} más de ${faltan}`;
  };
  s.append(boton); boton.addEventListener('click', () => pinta(20)); pinta(cupo); return s;
}
function pintarDia() {
  const caja = $('listas'); caja.replaceChildren(); if (!datos) return;
  if (datos.dehoy.length) caja.append(bloque('Agenda de hoy', datos.dehoy.map(x => ({ ...x, enAgenda: true })), 6));
  if (datos.atencion.length) caja.append(bloque('Necesita tu atención', datos.atencion, 4));
  if (datos.urgentes.length) caja.append(bloque('Urgente e importante', datos.urgentes, 4));
}
function inicio() {
  turno++; callar(); $('hoja').scrollTo({ top: 0 });
  const h = Number(new Date().toLocaleString('en-US', { timeZone: 'America/Bogota', hour: 'numeric', hourCycle: 'h23' }));
  const partes = datos ? [datos.dehoy.length ? `${datos.dehoy.length} para hoy` : 'Nada programado para hoy', datos.atencion.length && `${datos.atencion.length} ${datos.atencion.length === 1 ? 'necesita' : 'necesitan'} tu atención`].filter(Boolean) : [];
  poner('listo', { linea: datos ? Datos.fecha(datos.hoy) : '', texto: `${h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'}${nombre ? `, ${nombre}` : ''}.`, detalle: partes.join('. ') });
  pintarDia();
}

/* ---------- Synapse: solo lecturas con la sesión del celular ---------- */
async function pedir(ruta, cuerpoPeticion) {
  if (window.DEMO) return window.DEMO(ruta);
  let r;
  try { r = await fetch(`/api/${ruta}`, cuerpoPeticion ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpoPeticion) } : undefined); }
  catch { throw new Error('No hay conexión con Synapse. Revisa tu internet.'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 403 && /términos/i.test(j.error)) j.error = 'Abre Synapse una vez, acepta los términos y vuelve aquí.';
  if (!r.ok) throw Object.assign(new Error(j.error || 'Synapse no respondió bien.'), { codigo: r.status });
  return j;
}
async function cargar() {
  const [a, p] = await Promise.all([pedir('operational-agenda'), pedir('projects')]);
  datos = Datos.preparar(a.items, p.projects, window.DEMO?.ahora); leido = Date.now();
}
const alDia = () => Date.now() - leido < 120000 ? null : cargar();
async function abrirSesion() {
  const s = await pedir('auth/session');
  if (!s.authenticated) return false;
  nombre = ((await pedir('profile')).profile?.name || '').split(' ')[0];
  await cargar(); return true;
}

/* ---------- Entrada ---------- */
function pedirEntrada(aviso = '') {
  callar(); datos = null; $('listas').replaceChildren(); poner('entrar', { texto: '' });
  $('avisoEntrar').textContent = aviso; $('entrar').hidden = false;
  $('huella').hidden = !(window.PublicKeyCredential?.parseRequestOptionsFromJSON && PublicKeyCredential.prototype.toJSON);
}
async function entrar(paso) {
  const botones = $('entrar').querySelectorAll('button'); $('avisoEntrar').textContent = '';
  botones.forEach(b => { b.disabled = true; });
  try {
    await paso();
    if (!await abrirSesion()) throw new Error('Synapse no abrió la sesión. Inténtalo otra vez.');
    $('entrar').reset(); $('entrar').hidden = true; inicio();
  } catch (e) { $('avisoEntrar').textContent = e.name === 'NotAllowedError' ? 'Cancelaste la verificación o este celular no tiene la llave registrada.' : e.message; }
  botones.forEach(b => { b.disabled = false; });
}
$('entrar').addEventListener('submit', e => {
  e.preventDefault();
  entrar(() => pedir('auth/login', { username: $('usuario').value.trim(), password: $('contrasena').value, mfaCode: $('codigo').value.trim() }));
});
$('huella').addEventListener('click', () => entrar(async () => {
  const { stateId, options } = await pedir('auth/passkey/options', {});
  const llave = await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options) });
  await pedir('auth/passkey/verify', { stateId, response: llave.toJSON() });
}));

/* ---------- Voz: la del celular, gratis ---------- */
const altavoz = window.speechSynthesis; let hablando = null, cebada = false;
function vozDeNina() {
  const v = (altavoz?.getVoices() || []).filter(x => /^es/i.test(x.lang)), pais = l => ['es-co', 'es-419', 'es-us', 'es-mx'].indexOf(l.toLowerCase().replace('_', '-'));
  const nota = x => (/paulina|m[oó]nica|soledad|ang[eé]lica|francisca|isabela|marisol|sabina|helena|laura|salom|dalia|female|mujer/i.test(x.name) ? 10 : 0) - (/jorge|juan|diego|carlos|ra[uú]l|pablo|\bmale\b|eddy|reed|rocko|grandpa|abuelo/i.test(x.name) ? 10 : 0) + (pais(x.lang) >= 0 ? 6 - pais(x.lang) : 0);
  return v.sort((a, b) => nota(b) - nota(a))[0];
}
let salida = null;
function cebar() { // iPhone solo deja hablar si la primera frase sale de un toque
  if (window.DEMO && conVoz) { salida ??= new AudioContext(); salida.resume(); }
  if (cebada || !altavoz || !conVoz) return; cebada = true;
  const u = new SpeechSynthesisUtterance(' '); u.volume = 0; altavoz.speak(u);
}
function callar() { const h = hablando; hablando = null; if (h) { altavoz?.cancel(); h(); } Avatar.nivel(0); }
// Reproduce un audio propio y mueve la boca con su volumen real.
async function sonar(audio, marca, final) {
  const b = await salida.decodeAudioData(audio), f = salida.createBufferSource(), a = salida.createAnalyser(), m = new Float32Array(1024); let sigue = true;
  a.fftSize = 1024; f.buffer = b; f.connect(a).connect(salida.destination);
  const fin = new Promise(r => { f.onended = r; }), t0 = salida.currentTime; f.start();
  const mide = () => { if (!sigue) return; a.getFloatTimeDomainData(m); let e = 0; for (const v of m) e += v * v; Avatar.nivel(Math.min(1, Math.sqrt(e / m.length) * 5.5)); marca((salida.currentTime - t0) / b.duration); requestAnimationFrame(mide); };
  mide(); await Promise.race([fin, final]); sigue = false; f.onended = null; try { f.stop(); } catch {} Avatar.nivel(0);
}
let muda = false;
async function decir() {
  const lineas = [...$('texto').children].map(l => [...l.querySelectorAll('.p')]); if (!lineas.length) return;
  const todas = lineas.flat(); let vivo = true, golpe = 0;
  const final = new Promise(r => { hablando = () => { vivo = false; r(); }; });
  let propio = false;
  const mover = ahora => { if (!vivo) return; if (propio) return requestAnimationFrame(mover); Avatar.nivel(Math.max(0, .32 + .4 * Math.sin(ahora / 62) * Math.sin(ahora / 171) + golpe)); golpe *= .9; requestAnimationFrame(mover); };
  requestAnimationFrame(mover); todas.forEach(p => { p.className = 'p'; });
  const voz = vozDeNina();
  for (const palabras of lineas) {
    if (!vivo) break;
    const texto = palabras.map(p => p.textContent).join(' ');
    palabras[0].parentElement.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const fines = []; palabras.reduce((s, p, i) => fines[i] = s + p.textContent.length + 1, 0);
    const marca = i => palabras.forEach((p, k) => { p.className = k < i ? 'p dicha' : k === i ? 'p ahora' : 'p'; });
    const audio = window.DEMO?.voz(texto);
    if (audio && salida) {
      propio = true; await sonar(audio, x => { if (vivo) marca(Math.max(0, fines.findIndex(f => f > x * texto.length))); }, final).catch(() => {}); propio = false;
      palabras.forEach(p => { p.className = 'p dicha'; }); continue;
    }
    if (!altavoz || muda) { muda = true; palabras.forEach(p => { p.className = 'p dicha'; }); continue; }
    await Promise.race([final, new Promise(sigue => {
      const u = new SpeechSynthesisUtterance(texto.replace(/\b1 (hito|bloqueo)/g, 'un $1').replace(/\b(\d+)(:\d\d) ([ap])\. m\./g, (_, h, m, x) => `${h}${m === ':00' ? '' : m} ${x === 'a' ? 'de la mañana' : h === '12' ? 'del día' : h < 7 ? 'de la tarde' : 'de la noche'}`)); u.lang = voz?.lang || 'es-MX'; if (voz) u.voice = voz; u.pitch = 1.45; u.rate = 1.03;
      // Algunos celulares no avisan cada palabra: en ese caso se avanza por tiempo.
      let avisa = false; const t0 = performance.now(), total = texto.length * 68;
      const reloj = setInterval(() => { if (!vivo) return clearInterval(reloj); if (!avisa && altavoz.speaking) { const c = (performance.now() - t0) / total * texto.length; marca(Math.max(0, fines.findIndex(f => f > c))); } }, 120);
      const limite = setTimeout(() => cierra(), total * 2 + 4000), arranca = setTimeout(() => { muda = true; altavoz.cancel(); cierra(); }, 3500);
      u.onstart = () => clearTimeout(arranca);
      const cierra = () => { clearInterval(reloj); clearTimeout(limite); clearTimeout(arranca); if (vivo) palabras.forEach(p => { p.className = 'p dicha'; }); sigue(); };
      u.onboundary = e => { if (e.name && e.name !== 'word') return; avisa = true; golpe = .35; if (vivo) marca(Math.max(0, fines.findIndex(f => f > e.charIndex))); };
      u.onend = cierra; u.onerror = cierra; altavoz.speak(u);
    })]);
  }
  todas.forEach(p => { p.className = 'p dicha'; });
  if (vivo) { hablando = null; vivo = false; Avatar.nivel(0); }
}

/* ---------- Preguntas ---------- */
async function preguntar(texto) {
  texto = texto.trim(); if (!texto) return;
  callar(); const mio = ++turno; cebar(); $('campo').value = ''; $('campo').blur(); marcarCampo(); $('hoja').scrollTo({ top: 0 });
  $('listas').replaceChildren(); poner('pensando', { linea: 'Consultando Synapse', texto });
  try {
    await Promise.all([alDia(), espera(900)]); if (mio !== turno) return;
    const { texto: t, titulo, lista } = Datos.responder(texto, datos);
    const linea = texto[0].toUpperCase() + texto.slice(1);
    if (lista.length) $('listas').append(bloque(titulo, lista, 5));
    $('listas').append(volver());
    if (conVoz) { muda = false; poner('hablando', { linea, texto: t }); await decir(); if (mio !== turno) return; poner('respuesta', { linea, detalle: muda ? 'Este dispositivo no me dejó usar la voz.' : '' }); }
    else poner('respuesta', { linea, texto: t });
  } catch (e) { if (mio === turno) fallo(e); }
}
function volver() { const b = nodo('button', 'mas', 'Volver a mi día'); b.addEventListener('click', inicio); return b; }
function fallo(e) {
  callar(); if (e.codigo === 401) return pedirEntrada('Tu sesión se venció. Entra otra vez.');
  poner('respuesta', { linea: 'No se pudo completar', texto: e.message });
  const b = nodo('button', 'mas', 'Intentar de nuevo'); b.addEventListener('click', arrancar); $('listas').replaceChildren(b);
}

/* ---------- Micrófono: el dictado del celular ---------- */
const Oido = () => window.DEMO ? window.DEMO.Oido() : window.SpeechRecognition || window.webkitSpeechRecognition; let oido = null;
function escuchar() {
  const Escucha = Oido();
  if (!Escucha) { poner('respuesta', { linea: 'Micrófono', texto: 'Este navegador no entrega el dictado.', detalle: 'Toca el campo de abajo y usa el micrófono del teclado.' }); $('campo').focus(); return; }
  callar(); cebar(); const mio = ++turno; let dicho = '', problema = '';
  oido = new Escucha(); oido.lang = 'es-CO'; oido.interimResults = true; oido.maxAlternatives = 1;
  const pulso = setInterval(() => Avatar.nivel(.18 + Math.random() * (dicho ? .55 : .2)), 110);
  oido.onresult = e => { dicho = [...e.results].map(x => x[0].transcript).join(' '); if (mio === turno) escribir(dicho); };
  oido.onerror = e => { problema = e.error; };
  oido.onend = () => {
    clearInterval(pulso); Avatar.nivel(0); oido = null; if (mio !== turno) return;
    if (dicho.trim()) return void preguntar(dicho);
    if (problema === 'aborted') return inicio();
    poner('respuesta', { linea: 'No te escuché', texto: problema === 'not-allowed' || problema === 'service-not-allowed' ? 'No tengo permiso para usar el micrófono.' : problema === 'network' ? 'El dictado necesita internet.' : '¿Me lo repites?',
      detalle: /not-allowed/.test(problema) ? 'Actívalo en los permisos de esta página, o escribe tu pregunta abajo.' : '' });
    $('listas').replaceChildren(volver());
  };
  $('listas').replaceChildren(); poner('escuchando', { linea: 'Te escucho', texto: '¿Qué quieres saber?' });
  try { oido.start(); } catch (e) { clearInterval(pulso); oido = null; fallo(e); }
}

/* ---------- Controles ---------- */
const marcarCampo = () => cuerpo.classList.toggle('escribe', Boolean($('campo').value.trim()));
$('campo').addEventListener('input', marcarCampo);
$('pregunta').addEventListener('submit', e => { e.preventDefault(); preguntar($('campo').value); });
$('hablar').addEventListener('click', () => {
  const e = cuerpo.dataset.estado;
  if (e === 'escuchando') oido?.stop();
  else if (e === 'hablando') callar();
  else if ($('campo').value.trim()) preguntar($('campo').value);
  else if (e !== 'pensando') escuchar();
});
$('atajos').addEventListener('click', e => { const b = e.target.closest('button'); if (b) preguntar(b.dataset.pregunta); });
const pintarSonido = () => $('sonido').setAttribute('aria-pressed', conVoz);
$('sonido').addEventListener('click', () => { conVoz = !conVoz; guarda.poner('lucia-voz', conVoz ? 'si' : 'no'); pintarSonido(); if (!conVoz) callar(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { oido?.abort(); callar(); }
  else if (cuerpo.dataset.estado === 'listo' && Date.now() - leido > 120000) cargar().then(() => { if (cuerpo.dataset.estado === 'listo') inicio(); }).catch(fallo);
});
$('hoja').addEventListener('scroll', () => { cuerpo.style.setProperty('--sube', Math.min(1, $('hoja').scrollTop / (innerHeight * .4))); }, { passive: true });

async function arrancar() {
  poner('inicio', { texto: '' }); $('listas').replaceChildren();
  try { if (await abrirSesion()) inicio(); else pedirEntrada(); } catch (e) { fallo(e); }
}
pintarSonido(); altavoz?.getVoices();
(async () => {
  await Avatar.iniciar().catch(e => console.error('Avatar:', e));
  await Promise.all([espera(2600), 0]); await arrancar();
})();
