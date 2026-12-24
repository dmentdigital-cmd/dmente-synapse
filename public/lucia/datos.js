// Lo que Lucia sabe responder. Solo lee lo que Synapse ya entregó; no usa IA ni manda nada a otro servicio.
const Datos = (() => {
  const DOMINIOS = ['agency', 'projects', 'sales', 'marketing', 'technology', 'product', 'personal'];
  const DIA = 864e5, BOGOTA = 5 * 36e5, soloDia = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const limpio = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

  /* ---------- Fechas: Colombia no cambia de hora ---------- */
  const instante = v => { if (!v) return NaN; return new Date(soloDia(v) ? `${v}T00:00:00-05:00` : v).getTime(); };
  const clave = ms => Number.isFinite(ms) ? new Date(ms - BOGOTA).toISOString().slice(0, 10) : null;
  const claveDe = v => clave(instante(v));
  const mas = (k, n) => new Date(Date.parse(`${k}T12:00:00Z`) + n * DIA).toISOString().slice(0, 10);
  const semana = k => new Date(`${k}T12:00:00Z`).getUTCDay();
  const vencida = (v, ahora) => { const f = instante(v) + (soloDia(v) ? DIA : 0); return Number.isFinite(f) && f < ahora; };
  const hora = v => {
    if (!v || soloDia(v) || !Number.isFinite(instante(v))) return '';
    const d = new Date(instante(v) - BOGOTA), h = d.getUTCHours(), m = String(d.getUTCMinutes()).padStart(2, '0');
    return `${h % 12 || 12}:${m} ${h < 12 ? 'a. m.' : 'p. m.'}`;
  };
  const fecha = k => `${DIAS[semana(k)]} ${Number(k.slice(8))} de ${MESES[Number(k.slice(5, 7)) - 1]}`;

  /* ---------- Tu día: las mismas reglas de Jarvis en el computador ---------- */
  function preparar(agenda, proyectos, ahora = Date.now()) {
    const reservado = o => /confidencial/i.test(JSON.stringify(o));
    const nombres = new Map(), vetados = new Set();
    for (const p of proyectos) (!DOMINIOS.includes(p.domain) || reservado(p) ? vetados.add(p.id) : nombres.set(p.id, p.name));
    const hoy = clave(ahora);
    const tareas = agenda.filter(x => DOMINIOS.includes(x.domain) && !vetados.has(x.projectId) && !['done', 'cancelled'].includes(x.status) && !reservado(x)).map(x => {
      const inicio = claveDe(x.startsAt), fin = claveDe(x.dueAt), vencido = vencida(x.dueAt, ahora), cuando = x.startsAt || x.dueAt;
      return {
        titulo: x.title, proyecto: nombres.get(x.projectId) || '', idProyecto: x.projectId, siguiente: x.nextAction || '',
        inicio, fin, cuando, hora: hora(cuando), dia: claveDe(cuando), vencido, bloqueado: x.status === 'blocked', aprobar: x.status === 'waiting_approval',
        urgente: x.eisenhower?.quadrant === 'Q1' || x.priority === 'urgent', enCurso: x.status === 'in_progress',
        peso: (x.status === 'blocked' ? 100 : 0) + (vencido ? 50 : 0) + (x.status === 'waiting_approval' ? 20 : 0),
        orden: Number.isFinite(instante(cuando)) ? instante(cuando) : Infinity
      };
    });
    const porFecha = (a, b) => (a.orden === b.orden ? 0 : a.orden - b.orden);
    const en = k => tareas.filter(x => (x.inicio && x.fin && x.inicio <= x.fin ? x.inicio <= k && x.fin >= k : (x.inicio || x.fin) === k)).sort(porFecha);
    const dehoy = en(hoy), es = new Set(dehoy);
    const atencion = tareas.filter(x => !es.has(x) && x.peso).sort((a, b) => b.peso - a.peso || porFecha(a, b));
    return {
      hoy, en, tareas, dehoy, atencion,
      urgentes: tareas.filter(x => !es.has(x) && !x.peso && x.urgente).sort(porFecha),
      proyectos: proyectos.filter(p => nombres.has(p.id) && ['en_curso', 'propuesta', 'pausado'].includes(p.status))
    };
  }

  /* ---------- Frases ---------- */
  const n = (c, uno, varios) => `${c === 1 ? (/a$/.test(uno.split(' ')[0]) ? 'una' : 'un') : c} ${c === 1 ? uno : varios}`;
  const corto = (t, max = 90) => { t = t.replace(/\s+/g, ' ').trim().replace(/[.;,:]+$/, ''); return t.length <= max ? t : `${t.slice(0, max).replace(/\s+\S*$/, '')}…`; };
  const union = l => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} y ${l[l.length - 1]}`;
  const primeras = (lista, max = 3) => lista.slice(0, max).map(x => `${x.hora && x.decirHora ? `A las ${x.hora}, ` : ''}${corto(x.titulo)}.`).join('\n');
  const conHora = l => l.map(x => ({ ...x, decirHora: true }));
  const r = (texto, titulo = '', lista = []) => ({ texto, titulo, lista });
  const deLista = (lista, uno, varios, titulo, nada) => lista.length
    ? r(`Tienes ${n(lista.length, uno, varios)}. ${lista.length > 3 ? 'Empieza por:' : ''}\n${primeras(lista)}`, titulo, lista) : r(nada);

  function resumen(d) {
    const l = [d.dehoy.length ? `Hoy tienes ${n(d.dehoy.length, 'cosa programada', 'cosas programadas')}.\n${primeras(conHora(d.dehoy))}` : 'No tienes nada programado para hoy.'];
    if (d.atencion.length) {
      const v = d.atencion.filter(x => x.vencido).length, b = d.atencion.filter(x => x.bloqueado).length, a = d.atencion.filter(x => x.aprobar).length;
      l.push(`${n(d.atencion.length, 'tarea necesita', 'tareas necesitan')} tu atención: ${union([v && `${v} por fecha vencida`, b && `${b} ${b === 1 ? 'bloqueo' : 'bloqueos'}`, a && `${a} por aprobar`].filter(Boolean))}.`.replace(/^u/, 'U'));
      l.push(`Lo primero: ${corto(d.atencion[0].titulo)}.`);
    } else if (d.urgentes.length) l.push(`Lo más importante: ${corto(d.urgentes[0].titulo)}.`);
    else if (!d.dehoy.length) l.push('Tampoco hay nada vencido ni bloqueado.');
    return r(l.join('\n'), '', []);
  }
  function deDia(d, k, nombre) {
    const l = d.en(k);
    return l.length ? r(`${nombre} tienes ${n(l.length, 'cosa programada', 'cosas programadas')}.\n${primeras(conHora(l))}`, fecha(k), l) : r(`No tienes nada programado para ${nombre.toLowerCase()}.`);
  }
  function deProyecto(d, p) {
    const suyas = d.tareas.filter(x => x.idProyecto === p.id).sort((a, b) => b.peso - a.peso || a.orden - b.orden), l = [];
    l.push(`${corto(p.name)} ${{ en_curso: 'está en curso', propuesta: 'está en propuesta', pausado: 'está en pausa' }[p.status]}${p.progress ? ` y va en ${Math.round(p.progress)} por ciento` : ''}.`);
    if (p.health === 'rojo' || p.health === 'amarillo') l.push(`Semáforo en ${p.health}${p.healthReasons?.length ? `: ${union(p.healthReasons)}` : ''}.`);
    if (p.nextAction) l.push(`Lo que sigue: ${corto(p.nextAction, 140)}.`);
    if (p.nextMilestone) { const k = claveDe(p.nextMilestone.dueAt); const tarde = k && k < d.hoy;
      l.push(`${tarde ? 'Hito atrasado' : 'Próximo hito'}: ${corto(p.nextMilestone.title)}${k ? `, ${tarde ? 'era' : 'es'} para el ${fecha(k)}` : ''}.`); }
    if (!suyas.length) l.push('No tiene tareas abiertas.');
    return r(l.join('\n'), suyas.length ? 'Tareas del proyecto' : '', suyas);
  }

  const VACIAS = new Set('que tengo tienes tiene hay como esta este estan van va mis del los las una uno por para con sobre cual cuales cuando donde quiero saber dime dame muestra muestrame busca buscar proyecto proyectos cliente tarea tareas pendiente pendientes lucia hola algo todo todos hoy manana semana synapse sistema digital agencia estado sigue falta favor necesito ultimo nuevo hacer hago debo puedes sus ella ellos cosa cosas'.split(' '));
  const claves = t => limpio(t).split(' ').filter(p => p.length > 2 && !VACIAS.has(p));

  function responder(pregunta, d) {
    const t = limpio(pregunta), hay = (...x) => x.some(e => e.test(t));
    if (!t) return r('No te escuché bien. ¿Me lo repites?');
    if (hay(/confidencial/)) return r('No consulto contenido confidencial desde aquí.');
    if (hay(/^(lucia )?(crea|crear|agendame|agenda (una?|el|la|a)\b|anota|registra|agrega|borra|elimina|cierra|marca|cambia|mueve|manda|envia|recuerdame|programa|apunta)\b/))
      return r('Por ahora solo puedo consultar. No creo ni cambio nada en Synapse.');

    // Un proyecto por su nombre. Pesan más las palabras que solo tiene un proyecto.
    const palabras = claves(t), bolsa = d.proyectos.map(p => ({ p, w: new Set(claves(p.name)) }));
    const puntos = bolsa.map(({ p, w }) => ({ p, v: palabras.filter(x => w.has(x)).reduce((s, x) => s + 1 / bolsa.filter(b => b.w.has(x)).length, 0) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
    if (puntos.length) {
      const empate = puntos.filter(x => x.v === puntos[0].v);
      if (empate.length === 1) return deProyecto(d, puntos[0].p);
      if (empate.length <= 4) return r(`Encontré ${empate.length} proyectos: ${union(empate.map(x => corto(x.p.name, 60)))}. ¿Cuál quieres?`);
    }
    if (hay(/\b(salud|medic\w*|familia\w*|finanzas|banco|plata|dinero)\b/)) return r('Salud, familia y finanzas quedan fuera de lo que consulto.');

    const estado = f => d.tareas.filter(f).sort((a, b) => b.peso - a.peso || a.orden - b.orden);
    if (hay(/vencid|atrasad|retras/)) return deLista(estado(x => x.vencido), 'tarea vencida', 'tareas vencidas', 'Vencido', 'No tienes nada vencido.');
    if (hay(/bloque|trabad|frenad/)) return deLista(estado(x => x.bloqueado), 'tarea bloqueada', 'tareas bloqueadas', 'Bloqueado', 'No hay tareas bloqueadas.');
    if (hay(/aprob/)) return deLista(estado(x => x.aprobar), 'tarea por aprobar', 'tareas por aprobar', 'Por aprobar', 'No tienes nada por aprobar.');
    if (hay(/urgen|importan|priorid|primero/)) return deLista(estado(x => x.urgente), 'tarea urgente', 'tareas urgentes', 'Urgente e importante', 'No hay nada marcado como urgente.');
    if (hay(/pasado manana/)) return deDia(d, mas(d.hoy, 2), 'Pasado mañana');
    if (hay(/\bsemana\b/)) {
      const l = d.tareas.filter(x => x.dia && x.dia >= d.hoy && x.dia <= mas(d.hoy, 6)).sort((a, b) => a.orden - b.orden);
      return deLista(l, 'cosa en los próximos siete días', 'cosas en los próximos siete días', 'Próximos siete días', 'No tienes nada programado en los próximos siete días.');
    }
    if (hay(/\bmanana\b/) && !hay(/\b(esta|la|buena) manana\b/)) return deDia(d, mas(d.hoy, 1), 'Mañana');
    const dia = DIAS.findIndex(x => hay(new RegExp(`\\b${limpio(x)}\\b`)));
    if (dia >= 0) { const k = mas(d.hoy, (dia - semana(d.hoy) + 7) % 7); return deDia(d, k, `El ${fecha(k)}`); }
    if (hay(/proyecto/)) {
      if (!d.proyectos.length) return r('No veo proyectos activos.');
      const rojo = d.proyectos.filter(p => p.health === 'rojo'), ama = d.proyectos.filter(p => p.health === 'amarillo');
      const l = [`Tienes ${n(d.proyectos.length, 'proyecto activo', 'proyectos activos')}: ${rojo.length} en rojo, ${ama.length} en amarillo y ${d.proyectos.filter(p => p.health === 'verde').length} en verde.`];
      if (rojo.length) l.push(`${rojo.length > 3 ? 'En rojo, por ejemplo' : 'En rojo'}: ${union(rojo.slice(0, 3).map(p => corto(p.name, 60)))}.`);
      const orden = { rojo: 0, amarillo: 1, verde: 2 };
      return r(l.join('\n'), 'Proyectos activos', [...d.proyectos].sort((a, b) => (orden[a.health] ?? 3) - (orden[b.health] ?? 3)).map(p => ({ titulo: p.name, semaforo: p.health, proyecto: union(p.healthReasons || []), siguiente: p.nextAction || '' })));
    }
    if (hay(/atencion/)) return deLista(d.atencion, 'tarea que necesita tu atención', 'tareas que necesitan tu atención', 'Necesita tu atención', 'Nada necesita tu atención ahora.');
    if (hay(/\b(hoy|dia|(esta|la) manana|resumen|agenda|hola|buen[ao]s|novedades)\b/)) return resumen(d);
    if (hay(/pendiente|tarea|cuant|falta|hacer/) && !palabras.some(p => !/^(cuant|pendient|tarea)/.test(p))) return r(`Tienes ${n(d.tareas.length, 'tarea abierta', 'tareas abiertas')} y ${d.atencion.length} ${d.atencion.length === 1 ? 'necesita' : 'necesitan'} tu atención.`, 'Tareas abiertas', estado(() => true));

    const hallado = d.tareas.map(x => ({ x, v: palabras.filter(p => limpio(`${x.titulo} ${x.proyecto}`).split(' ').some(q => q === p || (p.length > 4 && q.startsWith(p.slice(0, -1))))).length })).filter(o => o.v).sort((a, b) => b.v - a.v || b.x.peso - a.x.peso);
    if (hallado.length) { const mejor = hallado.filter(o => o.v === hallado[0].v).map(o => o.x); return r(`Encontré ${n(mejor.length, 'tarea', 'tareas')} sobre eso.\n${primeras(mejor)}`, 'Encontré esto', mejor); }
    return r('No encontré eso en Synapse. Puedes preguntarme por tu día, por lo vencido, por lo bloqueado o por un proyecto con su nombre.');
  }
  return { preparar, responder, resumen, fecha, clave };
})();
if (typeof module !== 'undefined') module.exports = Datos;
