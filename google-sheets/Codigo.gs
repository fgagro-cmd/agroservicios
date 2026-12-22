/**
 * AgroServicios · receptor para Google Sheets
 *
 * Recibe de la app el estado completo y lo refleja en estas pestañas:
 *   Resumen            -> cifras del parque y de los trabajos externos del año
 *   Maquinaria         -> máquinas activas con amortización calculada
 *   Vendidas           -> máquinas vendidas y resultado de la venta
 *   Mantenimientos     -> gastos, revisiones y estado del aviso
 *   Horas              -> cada parte de horas de máquina (desde 1.4.0)
 *   Trabajos externos  -> trabajos a terceros con importe, beneficio y cobro
 *   Tareas             -> tareas pendientes de Organización (desde 1.3.0), por semana
 *   Tareas hechas      -> tareas terminadas: semana prevista, día real y si fue en plazo
 *   _copia             -> copia común de tus aparatos y de lo que apuntas por voz (oculta; no tocar). En C1, el número de revisión
 *
 * IMPORTANTE: las demás pestañas son un espejo. La app reescribe estas pestañas en cada envío,
 * así que no escribas dentro de ellas. Para tus cálculos copia los datos a otra pestaña u otro archivo.
 *
 * Desde la 1.3.0 las tareas con fecha se copian al calendario de Google «AgroServicios» (un evento de todo el día
 * en su fecha límite, con aviso la víspera a las 8:00). Manda la app: lo que cambies a mano en Calendar se rehace.
 * Permiso: ejecuta una vez «autorizarCalendario» desde el editor.
 *
 * Desde la 1.4.0:
 *   - La app baja la copia, la junta con lo suyo y la sube (acciones bajar y subir, con número de revisión).
 *   - Puerta para una IA (Muse, Claude…) con su propia clave CLAVE_IA: apunta horas, trabajos, mantenimientos y tareas, y
 *     responde consultas. No puede borrar, ni bajar o subir la copia, ni ver lo que costaron tus máquinas.
 *     La clave va en la dirección (…/exec?clave=…) porque un script de Google no puede leer cabeceras.
 *     Para cortarle el paso: cambia CLAVE_IA y publica una nueva versión. Tus aparatos no se enteran.
 */

const CLAVE = 'CAMBIA-ESTA-CLAVE'; // debe ser idéntica a la que escribes en la app (Ajustes)
const CLAVE_IA = 'CAMBIA-ESTA-OTRA-CLAVE'; // solo para la IA: distinta de la de arriba y de la del Organizador, 16 letras y números o más. Sin cambiar, la puerta está cerrada

const PERMITIDAS = ['Resumen', 'Maquinaria', 'Vendidas', 'Mantenimientos', 'Horas', 'Trabajos externos', 'Tareas', 'Tareas hechas'];
const CAL_NOMBRE = 'AgroServicios';
const CAL_AVISO_MIN = 960; // 16 h antes de las 00:00 del día = la víspera a las 8:00
const PRIO_ICONO = { Alta: '🔴', Media: '🟠', Baja: '🟢' };
const CAT_ICONO = { 'Mantenimiento': '🔧', 'Trámites': '📋', 'Labores': '🚜', 'Reparaciones y compras': '🛠️' };
const COPIA = '_copia';

function doGet() {
  return salida({ ok: true, mensaje: 'AgroServicios: receptor activo' });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  let bloqueado = false;
  try {
    lock.waitLock(25000);
    bloqueado = true;
    let req = null;
    try { req = JSON.parse(e.postData.contents); } catch (_) { req = null; }
    const dir = (e && e.parameter) || {};
    if (dir.clave !== undefined || (req && req.clave === CLAVE_IA)) return salida(puertaIA(dir, req));
    if (!req) return salida({ ok: false, error: 'petición no válida' });
    if (req.clave !== CLAVE) return salida({ ok: false, error: 'clave' });
    if (req.accion === 'ping') return salida({ ok: true });
    if (req.accion === 'bajar') return salida(bajar());
    if (req.accion === 'subir') return salida(subir(req));
    if (req.accion === 'sincronizar') { // apps de antes de la 1.4.0: si ya hay copia común, la machacarían
      if (leerRev() > 0) return salida({ ok: false, error: 'Actualiza AgroServicios en este aparato: ciérrala y ábrela con conexión' });
      return salida(sincronizar(req, 0));
    }
    if (req.accion === 'estado') return salida(leerEstado());
    return salida({ ok: false, error: 'accion desconocida' });
  } catch (err) {
    return salida({ ok: false, error: String((err && err.message) || err) });
  } finally {
    if (bloqueado) { try { lock.releaseLock(); } catch (_) { /* nada */ } }
  }
}

function salida(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function hoja(nombre) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(nombre) || ss.insertSheet(nombre);
}

function aFecha(iso) {
  const tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  return Utilities.parseDate(String(iso), tz, 'yyyy-MM-dd');
}

function escribirTabla(t) {
  const cab = t.cabecera;
  const filas = (t.filas || []).map(function (r) {
    const x = r.slice();
    (t.fechas || []).forEach(function (i) { if (x[i]) x[i] = aFecha(x[i]); });
    return x;
  });
  const sh = hoja(t.nombre);
  sh.clear();
  sh.getRange(1, 1, 1, cab.length).setValues([cab])
    .setFontWeight('bold').setBackground('#8a4f12').setFontColor('#ffffff');
  sh.setFrozenRows(1);
  if (filas.length) {
    sh.getRange(2, 1, filas.length, cab.length).setValues(filas);
    (t.formatos || []).forEach(function (f, i) { if (f) sh.getRange(2, i + 1, filas.length, 1).setNumberFormat(f); });
    if (t.nombre === 'Resumen') {
      sh.getRange(2, 2, filas.length, 1).setNumberFormat('#,##0.00');
      sh.getRange(2, 2).setNumberFormat('0'); // nº de máquinas
      const ff = t.formatosFila || {};
      Object.keys(ff).forEach(function (k) { sh.getRange(Number(k) + 2, 2).setNumberFormat(ff[k]); });
    }
  }
  sh.autoResizeColumns(1, cab.length);
  return filas.length;
}

function leerRev() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(COPIA);
  return sh ? Number(sh.getRange(1, 3).getValue()) || 0 : 0;
}
function bajar() {
  const c = leerEstado();
  return { ok: true, estado: c.ok ? c.estado : '', fecha: c.fecha || '', rev: leerRev() };
}
/* Sube la copia si nadie ha subido otra desde que se bajó; si no, devuelve la nueva para volver a juntar. */
function subir(req) {
  const rev = leerRev();
  if ((Number(req.base) || 0) !== rev) { const b = bajar(); return { ok: false, conflicto: true, estado: b.estado, fecha: b.fecha, rev: rev }; }
  let est = null;
  try { est = JSON.parse(req.estado); } catch (_) { est = null; }
  if (!est || !Array.isArray(est.maquinas) || !Array.isArray(est.partes)) return { ok: false, error: 'La copia que se envía no es válida' };
  return sincronizar(req, rev + 1);
}

function sincronizar(req, rev) {
  const tablas = (req.tablas || []).filter(function (t) { return t && PERMITIDAS.indexOf(t.nombre) > -1 && Array.isArray(t.cabecera); });
  const res = {};
  tablas.forEach(function (t) { res[t.nombre] = escribirTabla(t); });
  guardarCopia(String(req.estado || ''), new Date().toISOString(), rev);
  const out = { ok: true, rev: rev, filas: res, fecha: new Date().toISOString() };
  // El calendario va el último y aparte: si falla (por ejemplo, falta el permiso), la hoja ya está guardada
  if (Array.isArray(req.cal)) {
    try { out.calendario = sincronizarCalendario(req.cal); }
    catch (err) { out.calendario = { ok: false, error: String((err && err.message) || err) }; }
  }
  return out;
}

/* ---------- Calendario «AgroServicios» ---------- */
function calendarioAgro() {
  const propios = CalendarApp.getCalendarsByName(CAL_NOMBRE).filter(function (c) { return c.isOwnedByMe(); });
  if (propios.length) return propios[0];
  return CalendarApp.createCalendar(CAL_NOMBRE, { timeZone: Session.getScriptTimeZone(), summary: 'Tareas de maquinaria de la app AgroServicios (las escribe la app; no edites aquí)' });
}

function textoEvento(t) {
  const l = ['Categoría: ' + t.cat];
  if (t.maquina) l.push('Máquina: ' + t.maquina);
  if (t.cliente) l.push('Cliente: ' + t.cliente);
  l.push('Prioridad: ' + t.prioridad);
  if (t.horas > 0) l.push('Horas previstas: ' + t.horas + ' h');
  l.push('');
  l.push('Escrito por AgroServicios. No lo cambies aquí: manda la app.');
  l.push('[ag:' + t.id + ']');
  return l.join('\n');
}

function tituloEvento(t) {
  return (PRIO_ICONO[t.prioridad] || '') + ' ' + (CAT_ICONO[t.cat] || '') + ' ' + t.texto + (t.maquina ? ' · ' + t.maquina : '') + (t.cliente ? ' · ' + t.cliente : '');
}

function sincronizarCalendario(tareas) {
  const cal = calendarioAgro();
  const zona = Session.getScriptTimeZone();
  const ahora = Date.now();
  const existentes = {};
  cal.getEvents(new Date(ahora - 730 * 864e5), new Date(ahora + 730 * 864e5)).forEach(function (ev) {
    const m = /\[ag:([^\]]+)\]/.exec(ev.getDescription() || '');
    if (m) (existentes[m[1]] = existentes[m[1]] || []).push(ev);
  });
  const quiero = {};
  let creados = 0, cambiados = 0, borrados = 0;
  const crear = function (titulo, dia, desc) {
    const ev = cal.createAllDayEvent(titulo, dia, { description: desc });
    ev.removeAllReminders();
    ev.addPopupReminder(CAL_AVISO_MIN);
  };
  tareas.forEach(function (t) {
    if (!t || !t.id || !t.limite) return;
    quiero[t.id] = true;
    const titulo = tituloEvento(t), desc = textoEvento(t);
    const dia = Utilities.parseDate(String(t.limite), zona, 'yyyy-MM-dd');
    const evs = existentes[t.id] || [];
    evs.slice(1).forEach(function (x) { x.deleteEvent(); borrados++; });
    if (!evs.length) { crear(titulo, dia, desc); creados++; return; }
    const ev = evs[0];
    let tocado = false;
    if (ev.getTitle() !== titulo) { ev.setTitle(titulo); tocado = true; }
    if (ev.getDescription() !== desc) { ev.setDescription(desc); tocado = true; }
    const mismoDia = ev.isAllDayEvent() && Utilities.formatDate(ev.getAllDayStartDate(), zona, 'yyyy-MM-dd') === t.limite;
    if (!mismoDia) {
      if (ev.isAllDayEvent()) ev.setAllDayDate(dia); else { ev.deleteEvent(); crear(titulo, dia, desc); }
      tocado = true;
    }
    if (tocado) cambiados++;
  });
  Object.keys(existentes).forEach(function (id) {
    if (!quiero[id]) existentes[id].forEach(function (ev) { ev.deleteEvent(); borrados++; });
  });
  return { ok: true, eventos: Object.keys(quiero).length, creados: creados, cambiados: cambiados, borrados: borrados };
}

/* Ejecútala una vez desde el editor (▶) para dar el permiso de Calendar y crear el calendario «AgroServicios». */
function autorizarCalendario() {
  const c = calendarioAgro();
  Logger.log('Calendario listo: ' + c.getName());
}

function guardarCopia(estado, fecha, rev) {
  const sh = hoja(COPIA);
  sh.clear();
  sh.getRange(1, 1, 1, 3).setValues([['Copia automática de AgroServicios (no editar ni borrar)', fecha, rev || '']]);
  const trozos = [];
  for (let i = 0; i < estado.length; i += 40000) trozos.push([estado.substr(i, 40000)]);
  if (trozos.length) {
    const rng = sh.getRange(2, 1, trozos.length, 1);
    rng.setNumberFormat('@'); // texto plano: que Sheets no interprete los trozos como números o fórmulas
    rng.setValues(trozos);
  }
  sh.hideSheet();
}

function leerEstado() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(COPIA);
  if (!sh || sh.getLastRow() < 2) return { ok: false, error: 'sin copia' };
  const n = sh.getLastRow() - 1;
  const trozos = sh.getRange(2, 1, n, 1).getValues().map(function (r) { return String(r[0]); });
  const f = sh.getRange(1, 2).getValue();
  return { ok: true, estado: trozos.join(''), fecha: f instanceof Date ? f.toISOString() : String(f) };
}

/* ---------- Puerta para una IA (desde 1.4.0) ---------- */
const IA_TIPOS_MANT = ['Revisión general', 'Cambio de aceite', 'Filtros', 'Reparación', 'Mejora', 'Neumáticos', 'Otros'];
const IA_CATS = ['Mantenimiento', 'Trámites', 'Labores', 'Reparaciones y compras'];
const IA_PRIO = ['Alta', 'Media', 'Baja'];
const IA_REPETIR = { 'no': '', 'mes': '1', '3 meses': '3', '6 meses': '6', 'año': '12' };

function iaAbierta() { return /^[A-Za-z0-9]{16,}$/.test(CLAVE_IA) && CLAVE_IA !== CLAVE; }

function puertaIA(dir, cuerpo) {
  if (!iaAbierta()) return { ok: false, error: 'La puerta para la IA está cerrada: falta poner CLAVE_IA en el script (16 letras y números o más, distinta de CLAVE)' };
  if ((dir.clave !== undefined ? dir.clave : cuerpo.clave) !== CLAVE_IA) return { ok: false, error: 'clave' };
  const req = Object.assign({}, dir, cuerpo && typeof cuerpo === 'object' ? cuerpo : {});
  const acciones = { probar: iaProbar, maquinas: iaMaquinas, horas: iaHoras, partes: iaPartes, trabajo: iaTrabajo, trabajos: iaTrabajos, deudas: iaDeudas, cobrar: iaCobrar,
    mantenimiento: iaMant, mantenimientos: iaMants, tarea: iaTarea, tareas: iaTareas, terminar: iaTerminar, corregir: iaCorregir };
  const accion = String(req.accion || '');
  if (!Object.prototype.hasOwnProperty.call(acciones, accion)) return { ok: false, error: 'Acción desconocida. Puedes usar: ' + Object.keys(acciones).join(', ') };
  const c = leerEstado();
  let est = null;
  try { est = JSON.parse(c.estado); } catch (_) { est = null; }
  if (!est || !Array.isArray(est.maquinas) || !Array.isArray(est.trabajos)) return { ok: false, error: 'La copia de AgroServicios no se puede leer: abre la app con conexión y repite' };
  if (!(est.v >= 4) || !Array.isArray(est.partes) || !est.sello) return { ok: false, error: 'Falta abrir AgroServicios 1.4.0 en el móvil con conexión una vez' };
  est.borrados = est.borrados || {};
  try { return acciones[accion](est, req); }
  catch (err) { if (err && err.ia) return Object.assign({ ok: false, guardado: false, error: err.message }, err.mas || {}); throw err; }
}

function iaError(texto, mas) { const e = new Error(texto); e.ia = true; e.mas = mas; return e; }
function iaLlano(x) { return String(x === null || x === undefined ? '' : x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); }
function iaVacio(x) { return x === null || x === undefined || x === '' || x === 'null'; }
function iaR(n) { return Math.round((n + 1e-9) * 100) / 100; }
function iaSi(x) { return x === true || /^(true|si|1)$/.test(iaLlano(x)); }
function iaHoy() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function iaId() { return 'ia-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function iaTexto(x, max) { return String(iaVacio(x) ? '' : x).replace(/\s+/g, ' ').trim().slice(0, max || 200); }

function iaGuardar(est) {
  est.ia = true; // la app, al verlo, pone al día las pestañas y el calendario
  const rev = leerRev() + 1;
  guardarCopia(JSON.stringify(est), new Date().toISOString(), rev);
  return rev;
}
/* Pone la hora del cambio, siempre mayor que la que tuviera. */
function iaSello(est, k) { est.sello[k] = Math.max(Date.now(), (Number(est.sello[k]) || 0) + 1, (Number(est.borrados[k]) || 0) + 1); delete est.borrados[k]; }
function iaBorrado(est, k) { est.borrados[k] = Math.max(Date.now(), (Number(est.sello[k]) || 0) + 1); delete est.sello[k]; }

function iaDia(v, nombre) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v));
  const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
  if (!d || +m[1] < 2020 || +m[1] > 2099 || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) throw iaError('No entiendo la ' + nombre + ' «' + v + '». Usa AAAA-MM-DD. Hoy es ' + iaHoy());
  return String(v);
}
/* Fecha de algo ya hecho: por defecto hoy, y nunca futura. */
function iaPasada(v) {
  if (iaVacio(v)) return iaHoy();
  const d = iaDia(v, 'fecha');
  if (d > iaHoy()) throw iaError('La fecha ' + d + ' aún no ha llegado. Hoy es ' + iaHoy());
  return d;
}
function iaSumar(iso, dias) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10); }
function iaDomingo(iso) { return iaSumar(iso, (7 - new Date(iso + 'T12:00:00Z').getUTCDay()) % 7); }
function iaMeses(iso, n) {
  const p = iso.split('-').map(Number), ult = new Date(Date.UTC(p[0], p[1] - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(p[0], p[1] - 1 + n, Math.min(p[2], ult))).toISOString().slice(0, 10);
}
/* Número con coma o punto. obligatorio: true si no puede faltar. */
function iaNum(v, nombre, min, max, obligatorio) {
  if (iaVacio(v)) { if (obligatorio) throw iaError('Falta: ' + nombre); return null; }
  const t = String(v).replace(/\s|€|h$/g, '').replace(',', '.');
  const n = /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
  if (isNaN(n) || n < min || n > max) throw iaError('No es válido: ' + nombre + ' = «' + v + '» (entre ' + min + ' y ' + max + ')');
  return iaR(n);
}

/* --- Máquinas --- */
function iaActivas(est) { return est.maquinas.filter(function (m) { return !m.vendida; }); }
function iaTotal(est, m) { return iaR((Number(m.h0) || 0) + est.partes.reduce(function (s, p) { return s + (p.maq === m.id ? Number(p.horas) || 0 : 0); }, 0)); }
function iaHorometro(est, m) { return iaR(iaTotal(est, m) + (Number(m.horoOff) || 0)); }
function iaNombreMaq(est, id) { const m = est.maquinas.filter(function (x) { return x.id === id; })[0]; return m ? m.nombre : ''; }
/* Busca una máquina por id o por cómo se dice («same 100», «la desbrozadora»). Si hay varias, no elige: pregunta. */
function iaMaquina(est, dicho, entre) {
  const xs = entre || iaActivas(est), n = iaLlano(dicho);
  const porId = xs.filter(function (m) { return m.id === dicho || iaLlano(m.nombre) === n; });
  if (porId.length === 1) return porId[0];
  const pal = n.split(/[^a-z0-9]+/).filter(function (w) { return w && ['el', 'la', 'los', 'las', 'de', 'del', 'con', 'un', 'una', 'mi', 'y', 'litros', 'l'].indexOf(w) < 0; });
  const busca = function (f) { return pal.length ? xs.filter(function (m) { const ps = iaLlano(m.nombre).split(/[^a-z0-9]+/); return pal.every(function (w) { return ps.some(function (p) { return f(p, w); }); }); }) : []; };
  let c = busca(function (p, w) { return p === w; });
  if (!c.length) c = busca(function (p, w) { return w.length > 2 && (p.indexOf(w) === 0 || (p.length > 3 && w.indexOf(p) === 0)); });
  if (c.length === 1) return c[0];
  if (c.length > 1) throw iaError('«' + dicho + '» puede ser varias máquinas: pregúntale a Francis cuál', { opciones: c.map(function (m) { return m.nombre; }) });
  throw iaError('No conozco la máquina «' + dicho + '»', { opciones: xs.map(function (m) { return m.nombre; }) });
}
function iaAvisos(est, m) {
  const av = Number((est.settings || {}).avisoH) || 20, h = iaHorometro(est, m);
  return est.mants.filter(function (k) {
    return k.maq === m.id && k.proxH !== null && k.proxH !== undefined && !est.mants.some(function (o) { return o.id !== k.id && o.maq === k.maq && o.tipo === k.tipo && (o.fecha > k.fecha || (o.fecha === k.fecha && o.ts > k.ts)); });
  }).map(function (k) { const q = iaR(k.proxH - h); return { tipo: k.tipo, a_las_horas: k.proxH, faltan: q, estado: q <= 0 ? 'Pasado' : q <= av ? 'Próximo' : 'Al día' }; });
}

function iaProbar(est) {
  return { ok: true, mensaje: 'AgroServicios conectado', hoy: iaHoy(), maquinas: iaActivas(est).map(function (m) { return m.nombre; }), trabajos: est.trabajos.length, tareas_pendientes: est.tareas.length };
}
function iaMaquinas(est) {
  return { ok: true, maquinas: iaActivas(est).map(function (m) { return { nombre: m.nombre, clase: m.clase, horas: iaTotal(est, m), horometro: iaHorometro(est, m), avisos: iaAvisos(est, m) }; }) };
}

/* Horas de una o varias máquinas. Con un apero hace falta saber el tractor (o sin_tractor). */
function iaHoras(est, req) {
  const horas = iaNum(req.horas, 'horas', 0.05, 24, true), fecha = iaPasada(req.fecha), nota = iaTexto(req.nota);
  let nom = iaVacio(req.maquinas) ? req.maquina : req.maquinas;
  if (typeof nom === 'string') nom = nom.split(/[,;+]/);
  nom = (Array.isArray(nom) ? nom : []).map(function (x) { return String(x).trim(); }).filter(Boolean);
  if (!nom.length && iaVacio(req.tractor)) throw iaError('Falta la máquina');
  const ms = nom.map(function (x) { return iaMaquina(est, x); });
  const tractores = iaActivas(est).filter(function (m) { return m.clase === 'tractor'; });
  if (!iaVacio(req.tractor)) ms.push(iaMaquina(est, req.tractor, tractores));
  const uni = ms.filter(function (m, i) { return ms.indexOf(m) === i; });
  const aperos = uni.filter(function (m) { return m.clase === 'apero'; });
  if (aperos.length && tractores.length && !uni.some(function (m) { return m.clase === 'tractor'; }) && !iaSi(req.sin_tractor))
    throw iaError('Pregúntale a Francis con qué tractor ha usado «' + aperos[0].nombre + '» y repite con "tractor", o con "sin_tractor": true si no quiere sumárselo', { opciones: tractores.map(function (m) { return m.nombre; }) });
  if (!iaSi(req.otra)) {
    // Repetida = todas las máquinas de la petición, con las mismas horas, día y nota, hace menos de 15 minutos.
    // Si solo coincide el tractor (1 h de gradas y 1 h de pala con el mismo), son trabajos distintos.
    const igual = uni.filter(function (m) { return est.partes.some(function (p) { return p.maq === m.id && p.fecha === fecha && p.horas === horas && (p.nota || '') === nota && p.via === 'ia' && Date.now() - p.ts < 15 * 60000; }); });
    if (igual.length === uni.length) return { ok: true, repetida: true, mensaje: 'Eso ya se apuntó hace un momento: no se ha duplicado. Si son otras horas, repite con "otra": true', maquinas: igual.map(function (m) { return m.nombre; }) };
  }
  const out = uni.map(function (m) {
    const p = { id: iaId(), ts: Date.now(), maq: m.id, fecha: fecha, horas: horas, nota: nota, via: 'ia' };
    est.partes.push(p); iaSello(est, 'p|' + p.id);
    return { id: p.id, maquina: m.nombre, horas: horas, total: iaTotal(est, m), avisos: iaAvisos(est, m).filter(function (a) { return a.estado !== 'Al día'; }) };
  });
  return { ok: true, mensaje: 'Horas apuntadas', fecha: fecha, rev: iaGuardar(est), apuntado: out };
}
function iaEntre(req) { return { d: iaVacio(req.desde) ? '' : iaDia(req.desde, 'fecha «desde»'), h: iaVacio(req.hasta) ? '9999' : iaDia(req.hasta, 'fecha «hasta»') }; }
function iaPartes(est, req) {
  const e = iaEntre(req), m = iaVacio(req.maquina) ? null : iaMaquina(est, req.maquina);
  const xs = est.partes.filter(function (p) { return p.fecha >= e.d && p.fecha <= e.h && (!m || p.maq === m.id); }).sort(function (a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : b.ts - a.ts; });
  const tot = {};
  xs.forEach(function (p) { const n = iaNombreMaq(est, p.maq); tot[n] = iaR((tot[n] || 0) + p.horas); });
  return { ok: true, total_por_maquina: tot, partes: xs.slice(0, 40).map(function (p) { return { id: p.id, fecha: p.fecha, maquina: iaNombreMaq(est, p.maq), horas: p.horas, nota: p.nota || '' }; }) };
}

/* --- Trabajos externos --- */
function iaClientes(est) {
  const v = {};
  est.hechas.concat(est.tareas, est.trabajos).forEach(function (t) { if (t.cliente) v[iaLlano(t.cliente)] = { nombre: t.cliente, mid: t.mid || (v[iaLlano(t.cliente)] || {}).mid || '' }; });
  return Object.keys(v).map(function (k) { return v[k]; });
}
function iaCliente(est, dicho, nuevo) {
  const n = iaLlano(dicho);
  if (!n) throw iaError('Falta el cliente');
  const xs = iaClientes(est), ex = xs.filter(function (c) { return iaLlano(c.nombre) === n; });
  if (ex.length) return ex[0];
  const pal = n.split(/\s+/), c = xs.filter(function (x) { const ps = iaLlano(x.nombre).split(/\s+/); return pal.every(function (w) { return ps.indexOf(w) > -1; }); });
  if (nuevo) return { nombre: iaTexto(dicho, 80), mid: '' };
  if (c.length === 1) return c[0];
  if (c.length > 1) throw iaError('«' + dicho + '» puede ser varios clientes: pregúntale a Francis cuál', { opciones: c.map(function (x) { return x.nombre; }) });
  throw iaError('No hay ningún trabajo de «' + dicho + '». Pregúntale a Francis si es uno de estos o es nuevo; si es nuevo, repite con "nuevo": true', { opciones: xs.map(function (x) { return x.nombre; }) });
}
function iaImporte(t) { return iaR(t.horas * t.precioH); }
function iaVerT(t) {
  const imp = iaImporte(t), ben = iaR(imp - iaR(t.horas * t.amortH) - (t.otros || 0));
  return { id: t.id, fecha: t.fecha, cliente: t.cliente, descripcion: t.desc || '', horas: t.horas, precio_hora: t.precioH, amortizacion_hora: t.amortH, otros_gastos: t.otros || 0, importe: imp, beneficio: ben, cobrado: !!t.cobrado };
}
function iaUltimo(est, cli) { return est.trabajos.filter(function (t) { return iaLlano(t.cliente) === iaLlano(cli.nombre); }).sort(function (a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : b.ts - a.ts; })[0]; }
function iaTrabajo(est, req) {
  const tar = iaVacio(req.tarea) ? null : iaBuscarTarea(est, req.tarea);
  const cli = iaCliente(est, iaVacio(req.cliente) && tar ? tar.cliente : req.cliente, iaSi(req.nuevo)), ult = iaUltimo(est, cli);
  const horas = iaNum(req.horas, 'horas', 0.05, 500, true);
  if (iaVacio(req.precio)) throw iaError('Falta el precio por hora (sin IVA). Pregúntaselo a Francis' + (ult ? '; la última vez con ' + cli.nombre + ' fueron ' + ult.precioH + ' €/h (' + ult.fecha + ')' : ''));
  const t = { id: iaId(), ts: Date.now(), fecha: iaPasada(req.fecha), cliente: cli.nombre, mid: cli.mid, desc: iaTexto(req.descripcion) || (tar ? tar.texto : ''), horas: horas, precioH: iaNum(req.precio, 'precio por hora', 0, 1000, true),
    amortH: iaNum(req.amortizacion, 'amortización por hora', 0, 1000) || 0, otros: iaNum(req.otros, 'otros gastos', 0, 100000) || 0, cobrado: iaSi(req.cobrado), via: 'ia' };
  if (!iaSi(req.otra)) {
    const igual = est.trabajos.filter(function (x) { return x.fecha === t.fecha && iaLlano(x.cliente) === iaLlano(t.cliente) && x.horas === t.horas && iaLlano(x.desc) === iaLlano(t.desc); })[0];
    if (igual) return { ok: true, repetida: true, mensaje: 'Ese trabajo ya estaba apuntado: no se ha duplicado. Si es otro, repite con "otra": true', trabajo: iaVerT(igual) };
  }
  est.trabajos.push(t); iaSello(est, 't|' + t.id);
  const cal = tar ? iaCerrar(est, tar, t.fecha) : null;
  const out = { ok: true, mensaje: 'Trabajo apuntado' + (tar ? ' y tarea cerrada' : ''), rev: iaGuardar(est), trabajo: iaVerT(t) };
  if (cal) out.calendario = cal();
  if (!cli.mid) out.aviso = 'Cliente sin enlazar con el maestro: Francis lo enlaza en la app (Ajustes → Maestros → Revisar sin enlazar)';
  if (iaVacio(req.amortizacion) && iaVacio(req.otros)) out.pregunta = 'Está sin amortización ni otros gastos. ¿Quiere añadirlos?' + (ult && (ult.amortH || ult.otros) ? ' La última vez: ' + ult.amortH + ' €/h y ' + (ult.otros || 0) + ' €.' : '') + ' Se añaden con "corregir".';
  return out;
}
function iaTrabajos(est, req) {
  const e = iaEntre(req), cli = iaVacio(req.cliente) ? null : iaCliente(est, req.cliente);
  const xs = est.trabajos.filter(function (t) { return t.fecha >= e.d && t.fecha <= e.h && (!cli || iaLlano(t.cliente) === iaLlano(cli.nombre)) && (!iaSi(req.pendientes) || !t.cobrado); }).sort(function (a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : b.ts - a.ts; });
  const v = xs.map(iaVerT), suma = function (k, f) { return iaR(v.filter(f || Boolean).reduce(function (s, x) { return s + x[k]; }, 0)); };
  return { ok: true, numero: v.length, horas: suma('horas'), importe: suma('importe'), beneficio: suma('beneficio'), pendiente_de_cobro: suma('importe', function (x) { return !x.cobrado; }), trabajos: v.slice(0, 40) };
}
function iaDeudas(est) {
  const d = {};
  est.trabajos.filter(function (t) { return !t.cobrado; }).forEach(function (t) { const x = d[t.cliente] = d[t.cliente] || { cliente: t.cliente, debe: 0, trabajos: 0 }; x.debe = iaR(x.debe + iaImporte(t)); x.trabajos++; });
  const xs = Object.keys(d).map(function (k) { return d[k]; }).sort(function (a, b) { return b.debe - a.debe; });
  return { ok: true, total: iaR(xs.reduce(function (s, x) { return s + x.debe; }, 0)), clientes: xs };
}
/* Marca cobrado un trabajo (id) o todos los pendientes de un cliente (cliente y todos). Con "cobrado": false, lo deja pendiente. */
function iaCobrar(est, req) {
  const val = iaVacio(req.cobrado) ? true : iaSi(req.cobrado);
  let xs;
  if (!iaVacio(req.id)) {
    xs = est.trabajos.filter(function (t) { return t.id === req.id; });
    if (!xs.length) throw iaError('No encuentro un trabajo con ese id. Pide "trabajos"');
  } else {
    const cli = iaCliente(est, req.cliente);
    if (!val) throw iaError('Para dejarlo pendiente hace falta el id del trabajo');
    xs = est.trabajos.filter(function (t) { return iaLlano(t.cliente) === iaLlano(cli.nombre) && !t.cobrado; });
    if (!xs.length) return { ok: true, mensaje: cli.nombre + ' no tiene trabajos pendientes de cobro' };
    if (xs.length > 1 && !iaSi(req.todos)) throw iaError(cli.nombre + ' tiene ' + xs.length + ' trabajos sin cobrar: pregúntale a Francis si son todos ("todos": true) o cuál (id)', { opciones: xs.map(iaVerT) });
  }
  xs.forEach(function (t) { t.cobrado = val; iaSello(est, 't|' + t.id); });
  return { ok: true, mensaje: val ? 'Cobrado' : 'Pendiente de cobro', importe: iaR(xs.reduce(function (s, t) { return s + iaImporte(t); }, 0)), rev: iaGuardar(est), trabajos: xs.map(iaVerT) };
}

/* --- Mantenimientos y gastos --- */
function iaTipoMant(v) {
  const n = iaLlano(v), x = IA_TIPOS_MANT.filter(function (t) { return iaLlano(t) === n; })[0];
  if (!x) throw iaError((n ? 'No existe el tipo «' + v + '»' : 'Falta el tipo'), { opciones: IA_TIPOS_MANT });
  return x;
}
function iaVerK(est, k) { return { id: k.id, fecha: k.fecha, maquina: iaNombreMaq(est, k.maq), tipo: k.tipo, descripcion: k.desc || '', coste: k.coste || 0, horometro: k.horo, proximo_a_las_horas: k.proxH, taller: k.taller || '' }; }
function iaMant(est, req) {
  const tar = iaVacio(req.tarea) ? null : iaBuscarTarea(est, req.tarea);
  const m = iaVacio(req.maquina) && tar && tar.maq ? iaMaquina(est, tar.maq) : iaVacio(req.maquina) ? null : iaMaquina(est, req.maquina);
  if (!m) throw iaError('Falta la máquina');
  const tipo = iaTipoMant(iaVacio(req.tipo) && tar ? (tar.cat === 'Reparaciones y compras' ? 'Reparación' : tar.mantTipo) : req.tipo), fecha = iaPasada(req.fecha);
  if (iaVacio(req.coste)) throw iaError('Falta el coste en € (0 si no ha costado nada). Pregúntaselo a Francis');
  const lectura = iaNum(req.horometro, 'horómetro', 0, 100000), horo = lectura === null ? iaHorometro(est, m) : lectura;
  const cada = iaNum(req.cada, 'próximo cada (h)', 1, 10000);
  const k = { id: iaId(), ts: Date.now(), fecha: fecha, maq: m.id, tipo: tipo, horo: horo, desc: iaTexto(req.descripcion) || (tar ? tar.texto : ''), coste: iaNum(req.coste, 'coste', 0, 100000, true), proxH: cada === null ? null : iaR(horo + cada), taller: iaTexto(req.taller, 80), notas: '', via: 'ia' };
  if (!iaSi(req.otra)) {
    const igual = est.mants.filter(function (x) { return x.maq === k.maq && x.tipo === k.tipo && x.fecha === k.fecha && (x.coste || 0) === k.coste; })[0];
    if (igual) return { ok: true, repetida: true, mensaje: 'Eso ya estaba apuntado: no se ha duplicado. Si es otro, repite con "otra": true', mantenimiento: iaVerK(est, igual) };
  }
  est.mants.push(k); iaSello(est, 'k|' + k.id);
  if (lectura !== null && fecha === iaHoy()) { m.horoOff = iaR(lectura - iaTotal(est, m)); iaSello(est, 'm|' + m.id); }
  const cal = tar ? iaCerrar(est, tar, fecha) : null;
  const out = { ok: true, mensaje: 'Mantenimiento apuntado' + (tar ? ' y tarea cerrada' : ''), rev: iaGuardar(est), mantenimiento: iaVerK(est, k) };
  if (cal) out.calendario = cal();
  return out;
}
function iaMants(est, req) {
  const m = iaVacio(req.maquina) ? null : iaMaquina(est, req.maquina);
  const av = [];
  iaActivas(est).forEach(function (x) { if (!m || x === m) iaAvisos(est, x).forEach(function (a) { av.push(Object.assign({ maquina: x.nombre }, a)); }); });
  const xs = est.mants.filter(function (k) { return !m || k.maq === m.id; }).sort(function (a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : b.ts - a.ts; });
  return { ok: true, avisos: av, mantenimientos: xs.slice(0, 30).map(function (k) { return iaVerK(est, k); }) };
}

/* --- Tareas de Organización --- */
function iaBuscarTarea(est, id) {
  const t = est.tareas.filter(function (x) { return x.id === id; })[0];
  if (!t) throw iaError('No encuentro una tarea pendiente con ese id. Pide "tareas" y usa el id que salga');
  return t;
}
function iaVerO(est, t) { return { id: t.id, categoria: t.cat, tarea: t.texto, maquina: iaNombreMaq(est, t.maq), cliente: t.cliente || '', fecha_limite: t.limite || null, prioridad: t.prioridad, horas_previstas: t.horas || 0, se_repite: !!t.repetir }; }
function iaLimite(req) { // "semana": un día cualquiera de esa semana → su domingo; "fecha": ese día exacto
  if (!iaVacio(req.fecha)) return iaDia(req.fecha, 'fecha');
  return iaDomingo(iaVacio(req.semana) ? iaHoy() : iaDia(req.semana, 'semana'));
}
function iaPrio(v) { const x = IA_PRIO.filter(function (p) { return iaLlano(p) === iaLlano(v); })[0]; if (!x) throw iaError('Prioridad no válida: Alta, Media o Baja'); return x; }
/* Deja el evento de una tarea como toca, sin mirar los demás. Si falla, la app lo arregla al abrirse. */
function iaEvento(est, id, t) {
  try {
    const cal = calendarioAgro(), ahora = Date.now();
    cal.getEvents(new Date(ahora - 730 * 864e5), new Date(ahora + 730 * 864e5)).forEach(function (ev) { if ((ev.getDescription() || '').indexOf('[ag:' + id + ']') > -1) ev.deleteEvent(); });
    if (!t || !t.limite) return true;
    const x = { id: t.id, cat: t.cat, prioridad: t.prioridad, texto: t.texto, maquina: iaNombreMaq(est, t.maq), cliente: t.cliente || '', horas: t.horas || 0 };
    const ev = cal.createAllDayEvent(tituloEvento(x), Utilities.parseDate(t.limite, Session.getScriptTimeZone(), 'yyyy-MM-dd'), { description: textoEvento(x) });
    ev.removeAllReminders(); ev.addPopupReminder(CAL_AVISO_MIN);
    return true;
  } catch (_) { return false; }
}
function iaTarea(est, req) {
  const texto = iaTexto(req.tarea || req.texto);
  if (!texto) throw iaError('Falta la tarea');
  const cat = IA_CATS.filter(function (c) { return iaLlano(c) === iaLlano(req.categoria); })[0];
  if (!cat) throw iaError(iaVacio(req.categoria) ? 'Falta la categoría' : 'No existe la categoría «' + req.categoria + '»', { opciones: IA_CATS });
  const maq = iaVacio(req.maquina) ? null : iaMaquina(est, req.maquina);
  if (!maq && (cat === 'Mantenimiento' || cat === 'Reparaciones y compras')) throw iaError('En «' + cat + '» hace falta la máquina', { opciones: iaActivas(est).map(function (m) { return m.nombre; }) });
  const cli = cat === 'Labores' && !iaVacio(req.cliente) ? iaCliente(est, req.cliente, iaSi(req.nuevo)) : { nombre: '', mid: '' };
  const rep = iaVacio(req.repetir) ? 'no' : iaLlano(req.repetir).replace(/^cada /, '').replace('ano', 'año').replace('1 mes', 'mes').replace('1 año', 'año');
  if (!Object.prototype.hasOwnProperty.call(IA_REPETIR, rep)) throw iaError('Repetir puede ser: mes, 3 meses, 6 meses o año');
  const t = { id: iaId(), ts: Date.now(), creada: iaHoy(), cat: cat, texto: texto, maq: maq ? maq.id : '', cliente: cli.nombre, mid: cli.mid, limite: iaLimite(req), prioridad: iaVacio(req.prioridad) ? 'Media' : iaPrio(req.prioridad),
    horas: iaNum(req.horas, 'horas previstas', 0, 500) || 0, repetir: IA_REPETIR[rep], mant: null, mantTipo: '', via: 'ia' };
  const igual = est.tareas.filter(function (x) { return iaLlano(x.texto) === iaLlano(t.texto) && x.maq === t.maq && x.limite === t.limite; })[0];
  if (igual) return { ok: true, repetida: true, mensaje: 'Esa tarea ya estaba apuntada: no se ha duplicado', tarea: iaVerO(est, igual) };
  est.tareas.push(t); iaSello(est, 'o|' + t.id);
  const rev = iaGuardar(est);
  return { ok: true, mensaje: 'Tarea apuntada', rev: rev, calendario: iaEvento(est, t.id, t), tarea: iaVerO(est, t) };
}
function iaTareas(est) {
  const xs = est.tareas.slice().sort(function (a, b) { return (a.limite || '9') < (b.limite || '9') ? -1 : 1; });
  return { ok: true, hoy: iaHoy(), domingo_de_esta_semana: iaDomingo(iaHoy()), tareas: xs.map(function (t) { return iaVerO(est, t); }) };
}
/* Pasa la tarea a hechas y, si se repite, crea la siguiente (igual que la app). Devuelve qué hacer en el calendario después de guardar. */
function iaCerrar(est, t, dia) {
  est.tareas = est.tareas.filter(function (x) { return x.id !== t.id; }); iaBorrado(est, 'o|' + t.id);
  est.hechas.push({ id: t.id, cat: t.cat, texto: t.texto, maq: t.maq || '', cliente: t.cliente || '', mid: t.mid || '', prioridad: t.prioridad, limite: t.limite || '', horas: t.horas || 0, creada: t.creada || '', hecha: dia }); iaSello(est, 'h|' + t.id);
  let sig = null;
  if (t.repetir) {
    const lim = iaMeses(t.limite || dia, Number(t.repetir)), id = t.id.split('~')[0] + '~' + lim;
    if (!est.tareas.some(function (x) { return x.id === id; })) { sig = Object.assign({}, t, { id: id, ts: Date.now(), creada: iaHoy(), mant: null, limite: lim }); est.tareas.push(sig); iaSello(est, 'o|' + id); }
  }
  return function () { const a = iaEvento(est, t.id, null); return sig ? iaEvento(est, sig.id, sig) && a : a; };
}
function iaTerminar(est, req) {
  const t = iaBuscarTarea(est, req.id), dia = iaPasada(req.fecha);
  if (t.cat !== 'Trámites' && !iaSi(req.solo_cerrar)) throw iaError('Es de «' + t.cat + '»: pregúntale a Francis si quiere anotar ' + (t.cat === 'Labores' ? 'el trabajo (acción "trabajo" con "tarea": "' + t.id + '")' : 'el mantenimiento o gasto (acción "mantenimiento" con "tarea": "' + t.id + '")') + '. Si solo quiere cerrarla, repite con "solo_cerrar": true');
  const cal = iaCerrar(est, t, dia), rev = iaGuardar(est);
  const sig = est.tareas.filter(function (x) { return x.id.split('~')[0] === t.id.split('~')[0]; })[0];
  const out = { ok: true, mensaje: 'Tarea hecha', rev: rev, calendario: cal(), tarea: iaVerO(est, t) };
  if (sig) out.siguiente = sig.limite;
  return out;
}

/* Corrige algo ya apuntado (horas, trabajo, mantenimiento o tarea) por su id. Solo los campos que vengan. */
function iaCorregir(est, req) {
  const en = function (col) { return (est[col] || []).filter(function (x) { return x.id === req.id; })[0]; };
  const tiene = function (k) { return !iaVacio(req[k]); };
  let x, n = 0;
  const pon = function (k, v) { x[k] = v; n++; };
  let out;
  if ((x = en('partes'))) {
    if (tiene('horas')) pon('horas', iaNum(req.horas, 'horas', 0.05, 24, true));
    if (tiene('fecha')) pon('fecha', iaPasada(req.fecha));
    if (tiene('maquina')) pon('maq', iaMaquina(est, req.maquina).id);
    if (req.nota !== undefined) pon('nota', iaTexto(req.nota));
    iaSello(est, 'p|' + x.id);
    out = { parte: { id: x.id, fecha: x.fecha, maquina: iaNombreMaq(est, x.maq), horas: x.horas, nota: x.nota || '' } };
  } else if ((x = en('trabajos'))) {
    if (tiene('horas')) pon('horas', iaNum(req.horas, 'horas', 0.05, 500, true));
    if (tiene('precio')) pon('precioH', iaNum(req.precio, 'precio por hora', 0, 1000, true));
    if (tiene('amortizacion')) pon('amortH', iaNum(req.amortizacion, 'amortización por hora', 0, 1000, true));
    if (tiene('otros')) pon('otros', iaNum(req.otros, 'otros gastos', 0, 100000, true));
    if (tiene('fecha')) pon('fecha', iaPasada(req.fecha));
    if (tiene('descripcion')) pon('desc', iaTexto(req.descripcion));
    if (tiene('cliente')) { const c = iaCliente(est, req.cliente, iaSi(req.nuevo)); pon('cliente', c.nombre); x.mid = c.mid; }
    iaSello(est, 't|' + x.id);
    out = { trabajo: iaVerT(x) };
  } else if ((x = en('mants'))) {
    if (tiene('coste')) pon('coste', iaNum(req.coste, 'coste', 0, 100000, true));
    if (tiene('fecha')) pon('fecha', iaPasada(req.fecha));
    if (tiene('tipo')) pon('tipo', iaTipoMant(req.tipo));
    if (tiene('descripcion')) pon('desc', iaTexto(req.descripcion));
    if (tiene('taller')) pon('taller', iaTexto(req.taller, 80));
    iaSello(est, 'k|' + x.id);
    out = { mantenimiento: iaVerK(est, x) };
  } else if ((x = en('tareas'))) {
    if (tiene('tarea')) pon('texto', iaTexto(req.tarea));
    if (tiene('fecha') || tiene('semana')) pon('limite', iaLimite(req));
    if (tiene('prioridad')) pon('prioridad', iaPrio(req.prioridad));
    if (tiene('horas')) pon('horas', iaNum(req.horas, 'horas previstas', 0, 500, true));
    iaSello(est, 'o|' + x.id);
    out = { tarea: iaVerO(est, x) };
  } else throw iaError('No encuentro nada con ese id');
  if (!n) throw iaError('No has dicho qué corregir');
  out = Object.assign({ ok: true, mensaje: 'Corregido', rev: iaGuardar(est) }, out);
  if (out.tarea) out.calendario = iaEvento(est, x.id, x);
  return out;
}
