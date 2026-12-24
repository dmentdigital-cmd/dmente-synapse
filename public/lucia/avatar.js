// Avatar de Jarvis Lucia: personaje ilustrado que respira, parpadea, mira, escucha, piensa y habla.
const Avatar = (() => {
  const N = 18000, AN = 1024, AL = 1536;   // partículas y tamaño de las ilustraciones
  const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lienzo = document.getElementById('avatar');
  const fondo = document.getElementById('circuito');
  const ctx = fondo.getContext('2d');
  const gl = lienzo.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
  const s = { estado: 'inicio', nivel: 0, boca: 0, mic: 0, morfo: 1, arranque: 0, solido: 0, cerebro: 0, escucha: 0, voz: 0, mira: [0, 0], cabeza: [0, 0], poseA: 0, poseB: 0, corte: 1 };
  const len = Math.hypot;
  let semilla = 7;
  const azar = () => { semilla = (semilla * 16807) % 2147483647; return semilla / 2147483647; };

  function puntosLogo(img) {
    const L = 512, c = document.createElement('canvas'); c.width = c.height = L;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 290, 160, 450, 450, 0, 0, L, L);
    const px = g.getImageData(0, 0, L, L).data, lista = [];
    for (let y = 0; y < 482; y++) for (let x = 0; x < L; x++) {
      const v = px[(y * L + x) * 4 + 1];
      if (v > 138) lista.push(x, y);
    }
    const out = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const k = Math.floor(azar() * lista.length / 2) * 2;
      const x = ((lista[k] + azar()) / L - .497) * 2.35, y = -((lista[k + 1] + azar()) / L - .47) * 2.35;
      const r = Math.min(1, len(x, y) / 1.12);
      out.set([x, y + .02, Math.sqrt(1 - r * r) * .42 - .12 + (azar() - .5) * .05], i * 3);
    }
    return out;
  }

  // Puntos repartidos sobre la ilustración, con su color.
  function puntosFigura(img) {
    const w = AN / 4, h = AL / 4, c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data, lista = [];
    for (let i = 0; i < w * h; i++) if (px[i * 4 + 3] > 150) lista.push(i);
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const k = lista[Math.floor(azar() * lista.length)];
      pos.set([(k % w + azar()) * 4, (Math.floor(k / w) + azar()) * 4, azar()], i * 3);
      col.set([px[k * 4] / 255, px[k * 4 + 1] / 255, px[k * 4 + 2] / 255], i * 3);
    }
    return { pos, col };
  }

  /* ---------- WebGL ---------- */
  // Las coordenadas son píxeles de la ilustración (1024 x 1536).
  const COMUN = `#version 300 es
  precision highp float; precision highp int;
  uniform float t, boca, mic, escucha, voz, aspecto, escala, arranque, solido, cerebro, morfo, parpadeo, corte, alto, flota;
  uniform vec2 centro, giro, mira; uniform vec3 nubeCentro;
  uniform int poseA, poseB;
  float cuad(float v){ return v*v; }
  vec4 aPantalla(vec2 p){ vec2 q = (p - vec2(512., 768.)) / 1536. * escala; return vec4(centro.x + q.x/aspecto, centro.y - q.y + flota, 0., 1.); }`;
  const VS = COMUN + `
  layout(location=0) in vec2 aUv; out vec2 uv;
  void main(){
    vec2 p = aUv * vec2(1024., 1536.), c = p; float lado = p.x < 497. ? -1. : 1., dx = abs(p.x - 497.);
    float cabeza = 1. - smoothstep(400., 530., p.y);
    float coleta = smoothstep(165., 250., dx) * smoothstep(90., 420., p.y) * (1. - smoothstep(880., 1000., p.y));
    float w = max(cabeza, coleta * .55);
    // inclinación de la cabeza alrededor del cuello
    float a = giro.x * .075 + sin(t*.8) * .008; vec2 r = p - vec2(497., 470.);
    c += (mat2(cos(a), sin(a), -sin(a), cos(a)) * r - r) * w;
    // giro con profundidad: el rostro se desplaza más que el contorno
    float rostro = exp(-cuad(dx/150.) - cuad((p.y-355.)/125.));
    c += vec2(giro.x * 17., -giro.y * 12.) * rostro + vec2(giro.x * 5., 0.) * cabeza;
    // cabello: onda que crece hacia las puntas y llega con retraso
    float punta = coleta * smoothstep(180., 860., p.y);
    c.x += (sin(t*1.35 - p.y*.0055 + lado*.6) * 13. + sin(t*2.3 - p.y*.011) * 4. - giro.x * 24.) * punta;
    c.y += sin(t*1.7 - p.y*.004 + lado) * 5. * punta;
    // respiración
    float alza = 1. - smoothstep(520., 1240., p.y), resp = sin(t*1.9);
    c.y -= resp * 4. * alza; c.x += (p.x - 497.) * .010 * resp * exp(-cuad((p.y-600.)/110.));
    // manos al hablar
    float mano = smoothstep(120., 330., dx) * exp(-cuad((p.y-720.)/95.)) * (poseB == 0 ? corte : 0.);
    c.y += (sin(t*2.6 + lado*1.1) * 13. * voz + sin(t*1.3 + lado) * 3.) * mano;
    c.y -= boca * 5. * cabeza;
    // borde del abrigo
    float falda = smoothstep(880., 1260., p.y) * smoothstep(95., 260., dx) ;
    c.x += (sin(t*1.15 + lado*.7) * 9. - giro.x * 8.) * falda; c.y += sin(t*1.6 + lado) * 3. * falda;
    uv = aUv; gl_Position = aPantalla(c);
  }`;
  const FS = COMUN + `
  in vec2 uv; out vec4 sale;
  uniform sampler2D t0, t1, t2, tg;
  float ruido(vec2 p){ return fract(sin(dot(floor(p), vec2(12.98, 78.23))) * 43758.5); }
  vec4 toma(int k, vec2 u){ return k == 0 ? texture(t0, u) : k == 1 ? texture(t1, u) : texture(t2, u); }
  float halo(int k, vec2 u){ return k == 0 ? textureLod(t0, u, 4.6).a : k == 1 ? textureLod(t1, u, 4.6).a : textureLod(t2, u, 4.6).a; }
  vec4 encima(vec4 a, vec4 b, float k){ return mix(a, vec4(b.rgb/max(b.a,.001), 1.) * a.a, b.a * k); }
  void main(){
    vec2 p = uv * vec2(1024., 1536.);
    // cambio de pose con una línea de luz que baja
    float linea = corte * 1700. - 80. + (ruido(p/vec2(9.,5.)) - .5) * 46.;
    bool nueva = corte >= 1. || p.y < linea; int k = nueva ? poseB : poseA;
    vec2 u = uv;
    if (k != 1) { // las pupilas siguen el cursor
      float ojo = max(smoothstep(1., .55, length((p - vec2(432., 334.))/vec2(36., 42.))), smoothstep(1., .55, length((p - vec2(571., 341.))/vec2(36., 42.))));
      u -= mira * vec2(6., 4.) * ojo * (1.-parpadeo) / vec2(1024., 1536.);
    }
    vec4 c = toma(k, u);
    vec2 g = (p - vec2(340., 270.)) / vec2(320., 360.);
    if (g.x > .0 && g.x < 1. && g.y > 0. && g.y < .5) {
      c = encima(c, texture(tg, g), parpadeo);
      if (k == 0 && boca > .05) {
        float abre = mix(.34, 1.06, smoothstep(.05, .85, boca)), ancho = mix(.82, 1.02, smoothstep(.05,.7,boca));
        vec2 q = vec2(497. + (p.x-497.)/ancho, 401. + (p.y-401.)/abre);
        vec2 gq = (clamp(q, vec2(446., 372.), vec2(548., 448.)) - vec2(340., 270.)) / vec2(320., 360.);
        vec4 b = texture(tg, vec2(gq.x, gq.y + .5)), m = texture(tg, vec2(g.x, g.y + .5));
        c = mix(c, vec4(b.rgb/max(b.a,.05), 1.) * c.a, min(m.a, step(.05, b.a)) * smoothstep(.05,.12,boca));
      }
    }
    // luces del traje
    float dx = abs(p.x - 497.);
    float traje = max(smoothstep(900., 960., p.y), smoothstep(455., 480., p.y) * smoothstep(185., 160., dx));
    float cian = smoothstep(.28, .62, min(c.g, c.b) - c.r) * traje;
    float pulso = pow(.5 + .5*sin(p.y*.011 - t*3.2), 5.);
    vec3 acento = mix(vec3(.17,.92,.82), vec3(.88,.25,.98), escucha);
    c.rgb += acento * cian * (pulso*.45 + voz*boca*.7 + mic*.8);
    float emblema = exp(-cuad(length(p - vec2(495.,560.))/62.));
    c.rgb += acento * emblema * (.10 + .55*boca + .7*mic) * c.a * (poseB == 0 ? 1. : .5);
    // luz de contorno y halo
    float h = halo(k, uv), dentro = c.a * (1. - smoothstep(.55, .98, h));
    c.rgb += acento * dentro * .30;
    float orilla = smoothstep(0., 30., min(min(p.x, 1024.-p.x), min(p.y, 1536.-p.y)));
    vec3 aura = acento * h * (1. - c.a) * (.20 + .10*sin(t*1.9) + .35*mic + .25*boca) * orilla;
    // aparición: la luz sube y la figura queda sólida
    float sube = 1580. - solido * 1700. + (ruido(p/vec2(7.,4.)) - .5) * 90.;
    float vis = solido >= 1. ? 1. : step(sube, p.y);
    float borde = (solido < 1. ? exp(-abs(p.y - sube)/16.) * step(.01, solido) : 0.) + (corte < 1. ? exp(-abs(p.y - linea)/11.) : 0.);
    sale = vec4((c.rgb + aura) * vis + acento * borde * max(c.a, h*.4) * 1.1, c.a * vis);
  }`;
  const VP = COMUN + `
  layout(location=0) in vec3 aPos; layout(location=1) in vec3 aCol; layout(location=2) in vec3 aLogo; out vec4 vColor;
  uniform float modo;
  mat3 ry(float a){ float c=cos(a), s=sin(a); return mat3(c,0.,-s, 0.,1.,0., s,0.,c); }
  void main(){
    float az = aPos.z, pulso = pow(.5+.5*sin(abs(aLogo.x)*9. + abs(aLogo.y)*3. - t*5.2), 6.);
    vec3 l = ry(sin(t*.7)*.5) * aLogo * (1. + .02*sin(t*2.4));
    float per = 3.6/(3.6 - l.z);
    vec2 nube = nubeCentro.xy + vec2(l.x/aspecto, l.y) * per * nubeCentro.z;
    vec4 figura = aPantalla(aPos.xy);
    vec3 cl = mix(vec3(.03,.61,.63), vec3(.35,1.,.9), clamp(pulso + .25*step(0.,aLogo.x), 0., 1.)); float bl = .5 + pulso;
    float m, brillo; vec2 pos; vec3 col;
    if (modo < .5) { // arranque: el cerebro se convierte en Lucia
      m = smoothstep(0., 1., clamp(morfo*1.5 - az*.5, 0., 1.));
      float viaje = sin(3.14159*m), ang = az*6.28 + t*1.5;
      pos = mix(figura.xy, nube, m) + vec2(cos(ang)/aspecto, sin(ang)) * viaje * (.05 + az*.22);
      float a = smoothstep(0., 1., clamp(arranque*1.6 - az*.6, 0., 1.));
      pos = mix(vec2(cos(az*91.+t*.2), sin(az*57.)) * (1.3+az), pos, a);
      col = mix(aCol + .12, cl, m); brillo = mix(.85, bl, m) * (.15+.85*a) * (1. - smoothstep(.55, 1., solido));
    } else {         // pensar: las ideas suben desde el emblema y forman el cerebro
      m = smoothstep(0., 1., clamp(cerebro*1.7 - az*.7, 0., 1.));
      vec2 origen = aPantalla(vec2(495., 300.)).xy; float viaje = sin(3.14159*m), ang = az*40. + t*2.;
      pos = mix(origen, nube, m) + vec2(cos(ang)/aspecto, sin(ang)) * viaje * (.03 + az*.10);
      col = cl; brillo = bl * smoothstep(0., .25, m);
    }
    gl_Position = vec4(pos, 0., 1.); gl_PointSize = clamp(alto*.0025, 1.3, 7.); vColor = vec4(col, clamp(brillo, 0., 1.));
  }`;
  const FP = `#version 300 es
  precision mediump float; in vec4 vColor; out vec4 sale;
  void main(){ float a = smoothstep(.5, .1, length(gl_PointCoord - .5)) * vColor.a; sale = vec4(vColor.rgb * a, 0.); }`;

  let figura = null, puntos = null, indices = 0;
  function programa(vs, fs) {
    const prog = gl.createProgram();
    for (const [tipo, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const sh = gl.createShader(tipo); gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(prog, sh);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    return { prog, u: new Proxy({}, { get: (o, k) => k in o ? o[k] : o[k] = gl.getUniformLocation(prog, k) }) };
  }
  function atributos(lista) {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    lista.forEach(([datos, n], i) => { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, datos, gl.STATIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 0, 0); });
    return vao;
  }
  function preparar(imagenes, logo) {
    figura = programa(VS, FS); puntos = programa(VP, FP);
    const CX = 48, CY = 72, malla = [], idx = [];
    for (let y = 0; y <= CY; y++) for (let x = 0; x <= CX; x++) malla.push(x / CX, y / CY);
    for (let y = 0; y < CY; y++) for (let x = 0; x < CX; x++) { const a = y * (CX + 1) + x, b = a + CX + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    figura.vao = atributos([[new Float32Array(malla), 2]]); indices = idx.length;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    const p = puntosFigura(imagenes[0]); puntos.vao = atributos([[p.pos, 3], [p.col, 3], [puntosLogo(logo), 3]]);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.useProgram(figura.prog);
    imagenes.forEach((img, i) => {
      gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, i === 3 ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR);
      for (const e of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, e, gl.CLAMP_TO_EDGE);
      gl.uniform1i(figura.u[['t0', 't1', 't2', 'tg'][i]], i);
    });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /* ---------- Pistas de circuito, con el trazo del logo ---------- */
  let ancho = innerWidth, alto = innerHeight, dpr = 1, centro = [ancho * .7, alto * .5], radio = 200, talla = 600, pistas = [], base;
  function medir() {
    dpr = Math.min(devicePixelRatio || 1, 2); ancho = innerWidth; alto = innerHeight;
    for (const c of [lienzo, fondo]) { c.width = ancho * dpr; c.height = alto * dpr; }
    const angosto = ancho <= 900 || ancho <= alto;
    // En el celular se ve de cerca; en pantallas anchas, de cuerpo entero a la derecha.
    talla = angosto ? Math.min(ancho * 1.75, alto * .82) : Math.min(alto * .88, ancho * .52);
    centro = angosto ? [ancho * .5, 48 + talla * .5] : [ancho * .72, alto * .515];
    radio = talla * .3;
    trazar();
  }
  function trazar() {
    semilla = 11; pistas = [];
    const total = 54, m = document.querySelector('main').getBoundingClientRect(), limite = m.width < ancho ? m.right + 28 : 0;
    for (let i = 0; i < total; i++) {
      const a = (i + .5) / total * Math.PI * 2;
      const cx = Math.cos(a), cy = Math.sin(a);
      if (cy > .72) continue;
      let x = centro[0] + cx * radio * 1.22, y = centro[1] + cy * radio * 1.42;
      const p = [[x, y]], sx = Math.sign(cx) || 1, sy = Math.sign(cy) || 1;
      const horizontal = Math.abs(cx) > .5;
      let largo = radio * (.35 + azar() * 1.15);
      if (cx < 0 && horizontal) largo = Math.min(largo, (x - limite) / 1.36);
      if (largo < 24) continue;
      const t1 = largo * (.25 + azar() * .3), q = largo * (.12 + azar() * .22);
      if (horizontal) x += sx * t1; else y += sy * t1; p.push([x, y]);
      x += sx * q; y += sy * q; p.push([x, y]);
      const t2 = largo - t1; if (horizontal) x += sx * t2; else y += sy * t2 * .5; p.push([x, y]);
      if (p.some(q => q[1] < 92)) continue;
      let l = 0; const tramos = p.slice(1).map((b, k) => { const d = len(b[0] - p[k][0], b[1] - p[k][1]); l += d; return d; });
      pistas.push({ p, l, tramos, fase: azar(), vel: .7 + azar() * .7 });
    }
    base = document.createElement('canvas'); base.width = fondo.width; base.height = fondo.height;
    const g = base.getContext('2d'); g.scale(dpr, dpr); g.lineWidth = 1.6; g.lineJoin = 'round';
    for (const { p } of pistas) {
      const fin = p[p.length - 1];
      const gr = g.createLinearGradient(p[0][0], p[0][1], fin[0], fin[1]);
      gr.addColorStop(0, 'rgba(8,156,160,0)'); gr.addColorStop(.35, 'rgba(8,156,160,.42)'); gr.addColorStop(1, 'rgba(8,156,160,.42)');
      g.strokeStyle = gr; g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke();
      g.strokeStyle = 'rgba(43,235,210,.5)'; g.beginPath(); g.arc(fin[0], fin[1], 4.2, 0, 7); g.fillStyle = '#061421'; g.fill(); g.stroke();
    }
  }
  const enPista = (k, d) => {
    for (let i = 0; i < k.tramos.length; i++) {
      if (d <= k.tramos[i]) { const f = d / k.tramos[i], a = k.p[i], b = k.p[i + 1]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; }
      d -= k.tramos[i];
    }
    return k.p[k.p.length - 1];
  };
  let avance = 0;
  function dibujarPistas(dt) {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, fondo.width, fondo.height);
    ctx.globalAlpha = Math.min(1, s.arranque * 1.2); ctx.drawImage(base, 0, 0); ctx.globalAlpha = 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Escuchar: la luz entra. Hablar y pensar: la luz sale.
    const vel = { escuchando: -.55 - s.mic * .7, pensando: .75, hablando: .3 + s.boca * 1.1 }[s.estado] ?? .13;
    avance += vel * dt;
    const cola = s.estado === 'pensando' ? .42 : .26;
    const color = s.estado === 'escuchando' ? '224,64,251' : '43,235,210';
    ctx.lineCap = 'round';
    for (const k of pistas) {
      const f = (((avance * k.vel + k.fase) % 1) + 1) % 1 * (1 + cola);
      const trozos = 9;
      for (let i = 0; i < trozos; i++) {
        const u = vel >= 0 ? f - cola * i / trozos : f - cola + cola * i / trozos;
        const v = u - cola / trozos * (vel >= 0 ? 1 : -1);
        const a = Math.max(0, Math.min(1, Math.min(u, v))), b = Math.max(0, Math.min(1, Math.max(u, v)));
        if (b <= a) continue;
        const [x1, y1] = enPista(k, a * k.l), [x2, y2] = enPista(k, b * k.l);
        ctx.strokeStyle = `rgba(${color},${(1 - i / trozos) * .85 * Math.min(1, b * 3)})`; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      }
      if (f > .96 && f < 1.2 && vel > 0) {
        const fin = k.p[k.p.length - 1];
        ctx.fillStyle = `rgba(${color},${1 - (f - .96) / .24})`; ctx.beginPath(); ctx.arc(fin[0], fin[1], 4.2, 0, 7); ctx.fill();
      }
    }
  }

  /* ---------- Plataforma, ondas y chispas ---------- */
  const chispas = Array.from({ length: 46 }, () => [azar(), azar(), azar()]);
  let conos = [];
  function hacerConos() { // luz difusa de la plataforma, dibujada una sola vez
    conos = ['43,235,210', '224,64,251'].map(tinte => {
      const c = document.createElement('canvas'), L = 300; c.width = c.height = L; const g = c.getContext('2d');
      const a = g.createLinearGradient(0, L * .875, 0, 0); a.addColorStop(0, `rgba(${tinte},.3)`); a.addColorStop(1, `rgba(${tinte},0)`);
      g.filter = 'blur(13px)'; g.fillStyle = a; g.beginPath(); g.moveTo(L * .3, L * .87); g.lineTo(L * .16, 0); g.lineTo(L * .84, 0); g.lineTo(L * .7, L * .87); g.fill();
      return c;
    });
  }
  function dibujarEscena() {
    const [x, y0] = centro, y = y0 + talla * .462, v = Math.min(1, s.arranque * 1.3), tinte = s.escucha > .5 ? '224,64,251' : '43,235,210';
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = v;
    ctx.drawImage(conos[s.escucha > .5 ? 1 : 0], x - talla * .6, y - talla * 1.05, talla * 1.2, talla * 1.2);
    // plataforma
    let g; ctx.translate(x, y); ctx.scale(1, .2);
    g = ctx.createRadialGradient(0, 0, 0, 0, 0, talla * .36); g.addColorStop(0, `rgba(${tinte},.55)`); g.addColorStop(.6, `rgba(${tinte},.13)`); g.addColorStop(1, `rgba(${tinte},0)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, talla * .36, 0, 7); ctx.fill();
    for (const [r, tr, vel, an, al] of [[.31, 0, 0, 3, .75], [.27, .05, .5, 9, .4], [.22, 0, 0, 2, .5], [.18, .11, -.8, 6, .55], [.345, .02, -.25, 5, .3]]) {
      ctx.strokeStyle = `rgba(${tinte},${al})`; ctx.lineWidth = an; ctx.setLineDash(tr ? [talla * tr, talla * tr * .6] : []); ctx.lineDashOffset = -t * vel * 60;
      ctx.beginPath(); ctx.arc(0, 0, talla * r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.setLineDash([]);
    const fuerza = Math.max(s.voz * (.25 + s.boca), s.escucha * (.25 + s.mic));
    if (fuerza > .02) for (let i = 0; i < 3; i++) { const f = (t * .55 + i / 3) % 1; ctx.strokeStyle = `rgba(${tinte},${(1 - f) * fuerza})`; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(0, 0, talla * (.31 + f * .24), 0, 7); ctx.stroke(); }
    ctx.restore();
    // ecualizador circular al escuchar y hablar
    const activa = Math.max(s.voz, s.escucha), nivel = Math.max(s.boca, s.mic);
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    if (activa > .02) for (let i = 0; i < 96; i++) {
      const a = i / 96 * Math.PI * 2, onda = .5 + .5 * Math.sin(i * 1.7 + t * 7) * Math.sin(i * .6 - t * 4.3), l = talla * (.006 + .075 * nivel * onda), r = talla * .37;
      ctx.strokeStyle = `rgba(${tinte},${activa * (.3 + .6 * nivel * onda)})`; ctx.lineWidth = Math.max(2, talla * .0045);
      ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r, y0 - talla * .06 + Math.sin(a) * r); ctx.lineTo(x + Math.cos(a) * (r + l), y0 - talla * .06 + Math.sin(a) * (r + l)); ctx.stroke();
    }
    for (const [a, b, c] of chispas) {
      const f = (b + t * (.03 + c * .06)) % 1, px = x + (a - .5) * talla * .85 + Math.sin(t * .8 + c * 20) * 12;
      ctx.fillStyle = `rgba(${c > .85 ? '224,64,251' : '43,235,210'},${Math.sin(f * Math.PI) * .75 * v})`; ctx.beginPath(); ctx.arc(px, y - f * talla * .98, talla * (.0012 + c * .0024), 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  /* ---------- Animación ---------- */
  const raton = [0, 0];
  addEventListener('pointermove', e => { raton[0] = (e.clientX - centro[0]) / ancho; raton[1] = (e.clientY - centro[1] + talla * .27) / alto; });
  let previo = 0, t = 0, sigParpadeo = 2.5;
  const hacia = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt)), limita = v => Math.max(-1, Math.min(1, v));
  const lineal = (a, b, paso) => a + Math.sign(b - a) * Math.min(Math.abs(b - a), paso);
  function cuadro(ahora) {
    const dt = Math.min(.05, (ahora - previo) / 1000 || .016); previo = ahora;
    paso(dt); requestAnimationFrame(cuadro);
  }
  function paso(dt) {
    t += quieto ? dt * .25 : dt;
    s.arranque = Math.min(1, s.arranque + dt / 1.5);
    // Al abrir: cerebro del logo, luego partículas con forma de Lucia y al final la figura sólida.
    if (s.arranque >= 1) s.morfo = lineal(s.morfo, 0, dt / 1.1);
    if (s.morfo <= .25) s.solido = lineal(s.solido, 1, dt / 1.2);
    const pose = { pensando: 1, escuchando: 2 }[s.estado] || 0;
    if (pose !== s.poseB && s.corte >= 1 && s.solido >= 1) { s.poseA = s.poseB; s.poseB = pose; s.corte = 0; }
    s.corte = Math.min(1, s.corte + dt / .6);
    s.cerebro = lineal(s.cerebro, s.estado === 'pensando' && s.solido >= 1 ? 1 : 0, dt / 1.3);
    s.boca = hacia(s.boca, s.estado === 'hablando' ? s.nivel : 0, 24, dt);
    s.mic = hacia(s.mic, s.estado === 'escuchando' ? s.nivel : 0, 12, dt);
    s.escucha = hacia(s.escucha, s.estado === 'escuchando' ? 1 : 0, 4, dt);
    s.voz = hacia(s.voz, s.estado === 'hablando' ? 1 : 0, 4, dt);
    const inclina = { escuchando: [-.35, 0], pensando: [.25 + Math.sin(t * .6) * .25, .1], hablando: [Math.sin(t * 1.3) * .5, Math.sin(t * 2.1) * .25] }[s.estado] || [Math.sin(t * .45) * .3, Math.sin(t * .6) * .15];
    s.cabeza[0] = hacia(s.cabeza[0], limita(inclina[0] + raton[0] * 1.5), 3.2, dt);
    s.cabeza[1] = hacia(s.cabeza[1], limita(inclina[1] - raton[1] * 1.3), 3.2, dt);
    s.mira[0] = hacia(s.mira[0], limita(raton[0] * 2.6), 9, dt); s.mira[1] = hacia(s.mira[1], limita(raton[1] * 2.6), 9, dt);
    let parpadeo = 0;
    if (t > sigParpadeo) { const f = (t - sigParpadeo) / .24; parpadeo = Math.min(1, 2.2 * (1 - Math.abs(f * 2 - 1))); if (f >= 1) { parpadeo = 0; sigParpadeo = t + (Math.random() < .2 ? .25 : 2 + Math.random() * 3.5); } }
    dibujarPistas(quieto ? dt * .25 : dt); dibujarEscena();
    if (!figura) return;
    const px = centro[0] / ancho * 2 - 1, py = 1 - centro[1] / alto * 2, esc = talla * 2 / alto;
    const angosto = ancho <= 900 || ancho <= alto, rn = talla * (angosto ? .075 : .125);
    const nx = Math.min(centro[0] + talla * .46, ancho - rn * 1.2 - 16), ny = angosto ? centro[1] + talla * .03 : Math.max(centro[1] - talla * .33, rn * 1.2 + 84);
    const lejos = [nx / ancho * 2 - 1, 1 - ny / alto * 2, rn * 2 / alto];
    const valores = {
      t, boca: s.boca, mic: s.mic, escucha: s.escucha, voz: s.voz, aspecto: ancho / alto, escala: esc, arranque: 1 - Math.pow(1 - s.arranque, 3),
      solido: s.solido, cerebro: s.cerebro, morfo: s.morfo, parpadeo, corte: s.corte, alto: alto * dpr, flota: (Math.sin(t * 1.25) * .006 + .008) * esc
    };
    const pon = (q, nube) => {
      gl.useProgram(q.prog); gl.bindVertexArray(q.vao);
      for (const k in valores) gl.uniform1f(q.u[k], valores[k]);
      gl.uniform2f(q.u.centro, px, py); gl.uniform2f(q.u.giro, s.cabeza[0], s.cabeza[1]); gl.uniform2f(q.u.mira, s.mira[0], s.mira[1]);
      gl.uniform3f(q.u.nubeCentro, ...nube); gl.uniform1i(q.u.poseA, s.poseA); gl.uniform1i(q.u.poseB, s.poseB);
    };
    gl.viewport(0, 0, lienzo.width, lienzo.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (s.solido > 0) { pon(figura, lejos); gl.drawElements(gl.TRIANGLES, indices, gl.UNSIGNED_SHORT, 0); }
    if (s.solido < 1) { pon(puntos, [px, py, esc * .27]); gl.uniform1f(puntos.u.modo, 0); gl.drawArrays(gl.POINTS, 0, N); }
    if (s.cerebro > 0) { pon(puntos, lejos); gl.uniform1f(puntos.u.modo, 1); gl.drawArrays(gl.POINTS, 0, N / 2); }
  }

  async function iniciar() {
    hacerConos(); medir(); addEventListener('resize', medir);
    const carga = async n => { const i = new Image(); i.src = (window.ARCHIVOS || {})[n] || `/lucia/${n}`; await i.decode(); return i; };
    const [logo, ...figuras] = await Promise.all(['logo.jpg', 'lucia.webp', 'piensa.webp', 'escucha.webp', 'gestos.webp'].map(carga));
    if (gl) preparar(figuras, logo);
    requestAnimationFrame(cuadro);
  }
  return { iniciar, medir, paso, estado: v => { s.estado = v; }, nivel: v => { s.nivel = v; }, s };
})();
