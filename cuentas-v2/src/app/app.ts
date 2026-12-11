/* Cuentas · gestor de gastos e ingresos (v2).
   La pantalla es la de la v1. Los datos ya no están en un objeto en memoria:
   viven en SQLite, dentro de un Web Worker, y se piden con `cuentas.*`. Nada
   sale del dispositivo salvo la copia de seguridad que el usuario decide guardar. */
import { abrirCuentas, type Cuentas } from '../navegador/cliente.ts';
import type { Categoria, Movimiento, Recurrente, ResumenMes, Tipo, Totales } from '../datos/repositorio.ts';
import { aCentimos } from '../datos/formato.ts';

const VERSION = '2.0';
/* eslint-disable @typescript-eslint/no-explicit-any */
type El = any; // componentes de Ionic: propiedades dinámicas
const $ = (id: string): El => document.getElementById(id);
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
declare const echarts: any;

/* ---------- formato (importes en céntimos) ---------- */
const miles = (ent: string) => ent.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const num2 = (cent: number) => { const [e, d] = (Math.abs(cent) / 100).toFixed(2).split('.'); return (cent < 0 ? '-' : '') + miles(e) + ',' + d; };
const eur = (cent: number) => num2(cent) + ' €';
const eur0 = (cent: number) => (cent < 0 ? '-' : '') + miles(String(Math.round(Math.abs(cent) / 100))) + ' €';
const conSigno = (m: { tipo: Tipo; importe_cent: number }) => (m.tipo === 'ingreso' ? '+' : '−') + eur(m.importe_cent);
const parseCant = (v: unknown): number => { try { const s = String(v ?? '').trim(); return s ? aCentimos(s) : NaN; } catch { return NaN; } };
const signo = (cent: number) => (cent >= 0 ? '+' : '−') + eur(Math.abs(cent));

/* ---------- fechas ---------- */
const pad = (n: number) => String(n).padStart(2, '0');
const diaK = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const mesK = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const fecha = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d || 1); };
const hoy = () => diaK(new Date());
const mesActual = () => mesK(new Date());
const sumarMes = (m: string, n: number) => { const d = fecha(m); d.setMonth(d.getMonth() + n); return mesK(d); };
const ultimoDia = (m: string) => { const d = fecha(m); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); };
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const nombreMes = (m: string, conAnio = true) => { const d = fecha(m); return MESES[d.getMonth()] + (conAnio ? ' ' + d.getFullYear() : ''); };
const mesCorto = (m: string) => { const d = fecha(m); return MESES[d.getMonth()].slice(0, 3) + (d.getMonth() === 0 ? ' ' + String(d.getFullYear()).slice(2) : ''); };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
function nombreDia(k: string) {
  if (k === hoy()) return 'Hoy';
  const ay = new Date(); ay.setDate(ay.getDate() - 1);
  if (k === diaK(ay)) return 'Ayer';
  const d = fecha(k);
  return cap(`${DIAS[d.getDay()]} ${d.getDate()}`);
}

/* ---------- estado de la pantalla ---------- */
let cuentas: Cuentas;
let demo = false;
let CATS: Record<Tipo, Categoria[]> = { gasto: [], ingreso: [] };
const catInfo = (tipo: Tipo, id: string) => CATS[tipo].find((c) => c.id === id) || CATS[tipo].at(-1)!;
const COLORES = ['#e5352b', '#ff9f0a', '#ffcc00', '#34c759', '#00c7be', '#30b0c7', '#007aff', '#5856d6', '#af52de', '#ff2d55', '#a2845e'];
let recs: Recurrente[] = [];
const movsVisibles = new Map<string, Movimiento>(); // los pintados ahora, para abrirlos al tocar

/* ---------- gráficos ---------- */
const graficos: Record<string, any> = {};
function tema() { const o = matchMedia('(prefers-color-scheme: dark)').matches; return { o, txt: o ? '#98989f' : '#6e6e73', linea: o ? 'rgba(84,84,88,.45)' : 'rgba(60,60,67,.10)', fondo: o ? '#1c1c1e' : '#fff', ing: o ? '#30d158' : '#1fa84f', gas: o ? '#ff453a' : '#e5352b', ink: o ? '#fff' : '#000' }; }
function grafico(id: string, opt: object) {
  if (!(window as any).echarts) return null;
  let g = graficos[id];
  if (!g) { g = echarts.init($(id)); graficos[id] = g; new ResizeObserver(() => g.resize()).observe($(id)); }
  g.setOption({ textStyle: { fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif' }, animationDuration: 600, ...opt }, true);
  return g;
}
function donut(id: string, movs: Movimiento[], tipo: Tipo) {
  const t = tema(), porCat: Record<string, number> = {};
  movs.filter((x) => x.tipo === tipo).forEach((x) => { porCat[x.categoria_id] = (porCat[x.categoria_id] || 0) + x.importe_cent; });
  const datos = Object.entries(porCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => ({ name: catInfo(tipo, c).nombre, value: v / 100 }));
  const total = Object.values(porCat).reduce((a, v) => a + v, 0);
  grafico(id, {
    color: tipo === 'ingreso' ? ['#1fa84f', '#34c759', '#00c7be', '#30b0c7', '#007aff', '#a2845e'] : COLORES,
    tooltip: { trigger: 'item', confine: true, formatter: (p: any) => `${esc(p.name)}<br><b>${eur(Math.round(p.value * 100))}</b> · ${p.percent} %` },
    legend: { orient: 'vertical', right: 0, top: 'middle', icon: 'circle', itemWidth: 9, itemHeight: 9, textStyle: { color: t.txt, fontSize: 12 },
      formatter: (n: string) => { const d = datos.find((x) => x.name === n)!; return `${n}  ${eur0(Math.round(d.value * 100))}`; } },
    title: { text: eur0(total), subtext: tipo === 'ingreso' ? 'ingresos' : 'gastos', left: '29%', top: '40%', textAlign: 'center',
      textStyle: { fontSize: 18, fontWeight: 700, color: t.ink }, subtextStyle: { fontSize: 12, color: t.txt } },
    series: [{ type: 'pie', radius: ['52%', '78%'], center: ['30%', '50%'], avoidLabelOverlap: true, label: { show: false }, padAngle: 2,
      itemStyle: { borderRadius: 6, borderColor: t.fondo, borderWidth: 2 }, data: datos }],
  });
}

/* ---------- filas de movimientos ---------- */
function filaMov(m: Movimiento) {
  movsVisibles.set(m.id, m);
  const c = catInfo(m.tipo, m.categoria_id), f = fecha(m.fecha);
  const etqs = m.recurrente_id ? '<ion-icon name="repeat" aria-label="Mensual" style="font-size:13px"></ion-icon>' : '';
  return `<ion-item-sliding><ion-item button detail="false" class="mov ${m.tipo}" data-id="${esc(m.id)}">
    <div class="ico" slot="start"><ion-icon name="${c.icono}"></ion-icon></div>
    <ion-label><h3>${esc(m.nombre)}</h3><p>${esc(c.nombre)} · ${m.fecha === hoy() ? 'hoy' : f.getDate() + ' ' + MESES[f.getMonth()].slice(0, 3)} ${etqs}</p></ion-label>
    <div slot="end" class="imp num">${conSigno(m)}</div></ion-item>
    <ion-item-options side="end"><ion-item-option color="danger" data-del="${esc(m.id)}"><ion-icon slot="icon-only" name="trash"></ion-icon></ion-item-option></ion-item-options></ion-item-sliding>`;
}
function listaPorDias(movs: Movimiento[]) {
  const porDia: Record<string, Movimiento[]> = {};
  movs.forEach((m) => (porDia[m.fecha] ||= []).push(m));
  return Object.keys(porDia).sort().reverse().map((k) => {
    const ms = porDia[k], neto = ms.reduce((a, m) => a + (m.tipo === 'ingreso' ? m.importe_cent : -m.importe_cent), 0);
    return `<div class="dia-cab"><span>${k > hoy() ? 'Programado · ' : ''}${nombreDia(k)}</span><span class="num ${neto >= 0 ? 'ing' : 'gas'}">${signo(neto)}</span></div>
      <ion-list class="inset">${ms.map(filaMov).join('')}</ion-list>`;
  }).join('');
}

/* ---------- pintar ---------- */
async function pintarInicio() {
  const m = mesActual();
  const [r, ult, stats, ultimaCopia] = await Promise.all([cuentas.resumenMes(m), cuentas.ultimos(5, hoy()), cuentas.estadisticas(), cuentas.ajuste('ultima_copia')]);
  const h = r.hasta_hoy;
  $('bMes').textContent = nombreMes(m);
  $('bSaldo').textContent = (h.ahorro_cent < 0 ? '−' : '') + eur(Math.abs(h.ahorro_cent));
  $('bLbl').textContent = h.ahorro_cent >= 0 ? 'ahorrado hasta hoy' : 'gastado de más hasta hoy';
  $('bIng').textContent = eur(h.ingresos_cent); $('bGas').textContent = eur(h.gastos_cent);
  requestAnimationFrame(() => { $('bBarra').style.width = (h.ingresos_cent > 0 ? Math.min(h.gastos_cent / h.ingresos_cent, 1) * 100 : h.gastos_cent > 0 ? 100 : 0).toFixed(1) + '%'; });
  // Lo que falta por llegar este mes: recurrentes y movimientos programados.
  const p = r.pendiente;
  $('bPrev').hidden = p.n === 0;
  $('bPrev').innerHTML = `Previsto a fin de mes: <b>${signo(r.ahorro_cent)}</b> · faltan ${[p.ingresos_cent ? '+' + eur(p.ingresos_cent) : '', p.gastos_cent ? '−' + eur(p.gastos_cent) : ''].filter(Boolean).join(' y ')}`;
  $('ultimos').innerHTML = ult.length ? ult.map(filaMov).join('')
    : '<div class="vacio">Aún no hay movimientos.<br>Empieza con <b>Nuevo gasto</b> o <b>Nuevo ingreso</b>.</div>';
  const dias = ultimaCopia ? (Date.now() - new Date(ultimaCopia).getTime()) / 864e5 : Infinity;
  const av = $('avisoCopia');
  av.hidden = demo || stats.movimientos < 15 || dias < 30;
  av.innerHTML = `<h2 style="margin:0 0 6px"><span><ion-icon name="cloud-upload-outline" color="primary"></ion-icon> Haz una copia de seguridad</span></h2><div class="sub">${ultimaCopia ? `La última fue hace ${Math.floor(dias)} días.` : 'Todavía no has guardado ninguna.'} Tus datos solo están en este iPhone.</div><ion-button size="small" fill="clear" id="avisoCopiaBtn" style="margin:6px 0 -6px -10px">Guardar copia ahora</ion-button>`;
  const tit = demo ? 'Cuentas · ejemplo' : 'Cuentas';
  $('tIni').textContent = tit; $('tIniG').textContent = tit;
}

async function pintarMes() {
  const m = mesActual(), filtro = $('segMes').value || 'todos';
  const movs = await cuentas.movimientosMes(m);
  const tit = cap(nombreMes(m, false)); $('tMes').textContent = tit; $('tMesG').textContent = tit;
  const ms = movs.filter((x) => filtro === 'todos' || x.tipo === filtro);
  const tipoDonut: Tipo = filtro === 'ingreso' ? 'ingreso' : 'gasto';
  $('donutTit').textContent = tipoDonut === 'ingreso' ? 'De dónde viene el dinero' : 'En qué se va el dinero';
  const hay = movs.some((x) => x.tipo === tipoDonut);
  $('tarjDonut').hidden = !hay;
  if (hay) donut('figDonut', movs, tipoDonut);
  $('listaMes').innerHTML = ms.length ? listaPorDias(ms) : '<div class="vacio">No hay movimientos este mes.</div>';
}

let mesesVisibles: string[] = [], primerMes = mesActual();
async function pintarHistorial() {
  const t = tema(), q = String($('buscar').value || '').trim().toLowerCase(), actual = mesActual();
  const [h12, todos, anio, coinc] = await Promise.all([
    cuentas.historial(12), cuentas.totalesMeses(), cuentas.resumenAnio(Number(actual.slice(0, 4))), q ? cuentas.coincidencias(q) : Promise.resolve([])]);
  mesesVisibles = h12.map((x) => x.mes);
  const g = grafico('figMeses', {
    grid: { left: 44, right: 8, top: 28, bottom: 24 },
    legend: { top: 0, left: 0, itemWidth: 10, itemHeight: 10, textStyle: { color: t.txt, fontSize: 11 } },
    tooltip: { trigger: 'axis', confine: true, valueFormatter: (v: number) => eur(Math.round(v * 100)), backgroundColor: t.fondo, borderWidth: 0, textStyle: { color: t.ink } },
    xAxis: { type: 'category', data: h12.map((x) => mesCorto(x.mes)), axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: t.txt, fontSize: 11, hideOverlap: true } },
    yAxis: { type: 'value', splitLine: { lineStyle: { color: t.linea } }, axisLabel: { color: t.txt, fontSize: 11, formatter: (v: number) => (Math.abs(v) >= 1000 ? String(+(v / 1000).toFixed(1)).replace('.', ',') + 'k' : v) } },
    series: [
      { name: 'Ingresos', type: 'bar', data: h12.map((x) => x.ingresos_cent / 100), itemStyle: { color: t.ing, borderRadius: [4, 4, 0, 0] }, barGap: '15%', barMaxWidth: 12 },
      { name: 'Gastos', type: 'bar', data: h12.map((x) => x.gastos_cent / 100), itemStyle: { color: t.gas, borderRadius: [4, 4, 0, 0] }, barMaxWidth: 12 },
      { name: 'Ahorro', type: 'line', data: h12.map((x) => x.ahorro_cent / 100), smooth: true, symbolSize: 6, lineStyle: { width: 2.5, color: t.ink }, itemStyle: { color: t.ink } },
    ],
  });
  if (g && !g.__clic) { g.__clic = true; g.getZr().on('click', (e: any) => { const p = g.convertFromPixel({ seriesIndex: 0 }, [e.offsetX, e.offsetY]); const i = Math.round(p?.[0]); if (i >= 0 && i < 12) abrirMes(mesesVisibles[i]); }); }

  $('resumenAnual').innerHTML = `<h2>En ${actual.slice(0, 4)}</h2><div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">
    <div><div class="sub">Ingresos</div><b class="num ing">${eur0(anio.ingresos_cent)}</b></div><div><div class="sub">Gastos</div><b class="num gas">${eur0(anio.gastos_cent)}</b></div>
    <div><div class="sub">Ahorro</div><b class="num">${(anio.ahorro_cent < 0 ? '−' : '') + eur0(Math.abs(anio.ahorro_cent))}</b></div></div>`;

  // lista de todos los meses, también los que no tienen movimientos
  const porMes = new Map(todos.map((x) => [x.mes, x]));
  const nCoinc = new Map(coinc.map((x) => [x.mes, x.n]));
  primerMes = todos.at(-1)?.mes ?? actual;
  const vacio: Totales = { ingresos_cent: 0, gastos_cent: 0, ahorro_cent: 0, n: 0 };
  const filas: string[] = [];
  for (let m = actual; m >= primerMes; m = sumarMes(m, -1)) {
    const tt = porMes.get(m) ?? vacio, n = nCoinc.get(m) ?? 0;
    if (q && !nombreMes(m).toLowerCase().includes(q) && !n) continue;
    filas.push(`<ion-item button detail="true" data-mes="${m}"><ion-label><h2 style="font-weight:600">${cap(nombreMes(m))}${m === actual ? ' <span class="etq">En curso</span>' : ''}</h2>
      <p class="num"><span class="ing">+${eur0(tt.ingresos_cent)}</span> · <span class="gas">−${eur0(tt.gastos_cent)}</span>${n ? ` · ${n} coincidencia${n > 1 ? 's' : ''}` : ''}</p></ion-label>
      <ion-note slot="end" class="num ${tt.ahorro_cent >= 0 ? 'ing' : 'gas'}" style="font-size:16px;font-weight:600">${tt.ahorro_cent >= 0 ? '+' : '−'}${eur0(Math.abs(tt.ahorro_cent))}</ion-note></ion-item>`);
  }
  $('listaMeses').innerHTML = filas.join('') || `<div class="vacio">${q ? 'Nada coincide con la búsqueda.' : 'Aún no hay meses.'}</div>`;
}

async function pintarRecurrentes() {
  const [lista, ultimaCopia, info] = await Promise.all([cuentas.recurrentes(), cuentas.ajuste('ultima_copia'), cuentas.info()]);
  recs = lista;
  const act = recs.filter((r) => r.activo);
  $('rIng').textContent = eur(act.filter((r) => r.tipo === 'ingreso').reduce((a, r) => a + r.importe_cent, 0));
  $('rGas').textContent = eur(act.filter((r) => r.tipo === 'gasto').reduce((a, r) => a + r.importe_cent, 0));
  $('listaRec').innerHTML = recs.length ? recs.map((r) => {
    const c = catInfo(r.tipo, r.categoria_id);
    return `<ion-item-sliding><ion-item button detail="false" class="mov ${r.tipo}" data-rec="${esc(r.id)}" style="${r.activo ? '' : 'opacity:.55'}">
      <div class="ico" slot="start"><ion-icon name="${c.icono}"></ion-icon></div>
      <ion-label><h3>${esc(r.nombre)}</h3><p>Día ${r.dia} de cada mes · ${esc(c.nombre)} ${r.activo ? '' : '<span class="etq">Pausado</span>'}</p></ion-label>
      <div slot="end" class="imp num">${conSigno(r)}</div></ion-item>
      <ion-item-options side="end"><ion-item-option color="medium" data-pausa="${esc(r.id)}">${r.activo ? 'Pausar' : 'Reanudar'}</ion-item-option>
      <ion-item-option color="danger" data-delrec="${esc(r.id)}">Borrar</ion-item-option></ion-item-options></ion-item-sliding>`;
  }).join('') : '<div class="vacio">No tienes recurrentes.<br>Al añadir un gasto o ingreso, activa <b>"Se repite todos los meses"</b>.</div>';
  $('ultimaCopia').textContent = ultimaCopia ? 'Última: ' + new Date(ultimaCopia).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Nunca';
  $('lblDemo').textContent = demo ? 'Salir de los datos de ejemplo' : 'Probar con datos de ejemplo';
  const kb = info.bytes / 1024;
  $('version').innerHTML = `Cuentas ${VERSION} · tus datos no salen de este iPhone<br>SQLite ${esc(info.sqlite)} · ${info.modo === 'opfs' ? 'archivo local' : 'IndexedDB'} · ${kb < 1024 ? Math.round(kb) + ' KB' : (kb / 1024).toFixed(1).replace('.', ',') + ' MB'}`;
}

let pintando: Promise<void> | null = null, otraVez = false;
/** Repinta todo. Si llega otra petición mientras pinta, repite una vez al acabar. */
async function pintarTodo(): Promise<void> {
  if (pintando) { otraVez = true; return pintando; }
  pintando = (async () => {
    do {
      otraVez = false;
      movsVisibles.clear();
      await Promise.all([pintarInicio(), pintarMes(), pintarHistorial(), pintarRecurrentes(), mesDet && detAbierto ? pintarDetalle() : null]);
    } while (otraVez);
  })().finally(() => { pintando = null; });
  return pintando;
}

/* ---------- avisos y deshacer ---------- */
async function toast(msg: string, color = 'dark', deshacer = false) {
  document.querySelectorAll('ion-toast').forEach((t: El) => t.dismiss());
  const t: El = document.createElement('ion-toast');
  Object.assign(t, { message: msg, duration: deshacer ? 4500 : 2200, position: 'top', color });
  if (deshacer) t.buttons = [{ text: 'Deshacer', handler: () => { void deshacerUltimo(); } }];
  document.body.appendChild(t); await t.present(); t.addEventListener('didDismiss', () => t.remove());
}
async function deshacerUltimo() {
  try {
    if (await cuentas.deshacer()) { await pintarTodo(); toast('Deshecho'); }
  } catch (e) { toast((e as Error).message, 'danger'); }
}
function confirmar(header: string, message: string, boton: string): Promise<boolean> {
  return new Promise((ok) => {
    const a: El = document.createElement('ion-alert');
    Object.assign(a, { header, message, buttons: [{ text: 'Cancelar', role: 'cancel', handler: () => ok(false) }, { text: boton, role: 'destructive', handler: () => ok(true) }] });
    a.addEventListener('didDismiss', (e: any) => { if (e.detail.role === 'backdrop') ok(false); a.remove(); });
    document.body.appendChild(a); a.present();
  });
}
/** Ejecuta un cambio; si falla, lo avisa y devuelve false. */
async function intentar(fn: () => Promise<unknown>): Promise<boolean> {
  try { await fn(); return true; } catch (e) { toast((e as Error).message, 'danger'); return false; }
}

/* ---------- hoja de movimiento ---------- */
let edicion: { tipo: Tipo; mov: Movimiento | null; rec: Recurrente | null } | null = null;
let sugerencias: { nombre: string; categoria_id: string; importe_cent: number; veces: number }[] = [];
async function abrirMov(tipo: Tipo, mov: Movimiento | null = null, rec: Recurrente | null = null) {
  edicion = { tipo, mov, rec };
  const h = $('hojaMov'), src = mov || rec;
  h.classList.remove('gasto', 'ingreso'); h.classList.add(tipo);
  $('movTitulo').textContent = rec ? 'Editar recurrente' : mov ? (tipo === 'gasto' ? 'Editar gasto' : 'Editar ingreso') : (tipo === 'gasto' ? 'Nuevo gasto' : 'Nuevo ingreso');
  $('movSigno').textContent = tipo === 'gasto' ? 'Gasto' : 'Ingreso';
  $('movCant').value = src ? num2(src.importe_cent).replace(/\./g, '') : '';
  $('movNombre').value = src?.nombre || '';
  $('movFecha').value = mov ? mov.fecha : rec ? `${mesActual()}-${pad(Math.min(rec.dia, ultimoDia(mesActual())))}` : hoy();
  $('movFecha').label = rec ? 'Día de cada mes' : 'Fecha';
  const r = mov?.recurrente_id ? recs.find((x) => x.id === mov.recurrente_id) : null;
  $('movRec').checked = rec ? true : !!(r && r.activo);
  $('movRec').disabled = !!rec;
  $('movRecTxt').hidden = !(mov && r);
  $('movRecTxt').textContent = 'Este cambio solo afecta a este mes. Para cambiar los próximos, edítalo en la pestaña Recurrentes.';
  $('movBorrarWrap').hidden = !mov;
  $('movError').textContent = '';
  $('movHist').hidden = true;
  pintarCats(src?.categoria_id || CATS[tipo][0].id);
  sugerencias = rec ? [] : await cuentas.sugerencias(tipo, 200);
  pintarSugs();
  h.present();
  if (!src) setTimeout(() => $('movCant').focus(), 450);
  if (mov) pintarHistorialMov(mov.id);
}
/** Historial de cambios del movimiento, sacado del libro de eventos. */
async function pintarHistorialMov(id: string) {
  const ev = await cuentas.historialDe('movimiento', id);
  if (!ev.length) return;
  const f = (ts: string) => new Date(ts).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
  const creado = ev.at(-1)!, cambios = ev.filter((e) => e.accion === 'cambiar').length;
  const origen = creado.origen === 'recurrente' ? 'Añadido solo (recurrente)' : creado.origen === 'importacion' ? 'Traído de la versión anterior' : 'Creado';
  $('movHist').textContent = `${origen} el ${f(creado.ts)}${cambios ? ` · ${cambios} cambio${cambios > 1 ? 's' : ''}, el último el ${f(ev[0].ts)}` : ''}`;
  $('movHist').hidden = false;
}
function pintarCats(sel: string) {
  $('movCats').innerHTML = CATS[edicion!.tipo].map((c) => `<button class="cat" data-cat="${c.id}" aria-pressed="${c.id === sel}"><ion-icon name="${c.icono}"></ion-icon>${esc(c.nombre)}</button>`).join('');
}
const catSel = (): string => $('movCats').querySelector('[aria-pressed=true]')?.dataset.cat;
function pintarSugs() {
  const q = String($('movNombre').value || '').trim().toLowerCase();
  const sug = sugerencias.filter((s) => !q || (s.nombre.toLowerCase().includes(q) && s.nombre.toLowerCase() !== q)).slice(0, 8);
  $('movSugs').innerHTML = sug.map((s) => `<ion-chip data-sug="${esc(s.nombre)}" data-cat="${s.categoria_id}" data-cant="${s.importe_cent}"><ion-icon name="${catInfo(edicion!.tipo, s.categoria_id).icono}"></ion-icon><ion-label>${esc(s.nombre)}</ion-label></ion-chip>`).join('');
}
async function guardarMov() {
  const { tipo, mov, rec } = edicion!;
  const importe_cent = parseCant($('movCant').value), nombre = String($('movNombre').value || '').trim(), f: string = $('movFecha').value || hoy(), categoria_id = catSel(), repetir = !!$('movRec').checked;
  if (!(importe_cent > 0)) return ($('movError').textContent = 'Escribe la cantidad.');
  if (!nombre) return ($('movError').textContent = 'Escribe un concepto (por ejemplo, "Mercadona").');
  const dia = fecha(f).getDate();
  try {
    if (rec) await cuentas.cambiarRecurrente(rec.id, { nombre, importe_cent, categoria_id, dia }, { aEsteMes: true });
    else if (mov) await cuentas.editarMovimiento(mov.id, { nombre, importe_cent, categoria_id, fecha: f }, repetir);
    else if (repetir) await cuentas.crearRecurrente({ tipo, nombre, importe_cent, categoria_id, dia, desde: f.slice(0, 7) });
    else await cuentas.crearMovimiento({ tipo, nombre, importe_cent, categoria_id, fecha: f });
  } catch (e) { $('movError').textContent = (e as Error).message; return; }
  $('hojaMov').dismiss();
  await pintarTodo();
  toast(rec ? 'Recurrente actualizado' : mov ? 'Movimiento actualizado' : `${tipo === 'gasto' ? 'Gasto' : 'Ingreso'} guardado${repetir ? ' · se repetirá cada mes' : ''}`, 'dark', true);
}
async function borrarMov(id: string): Promise<boolean> {
  const m = movsVisibles.get(id);
  if (!m) return false;
  if (!(await intentar(() => cuentas.borrarMovimiento(id)))) return false;
  await pintarTodo();
  toast(m.recurrente_id ? `"${m.nombre}" borrado de este mes · seguirá repitiéndose` : `"${m.nombre}" borrado`, 'dark', true);
  return true;
}

/* ---------- detalle de un mes ---------- */
let mesDet: string | null = null, detAbierto = false;
async function abrirMes(m: string) { mesDet = m; await pintarDetalle(); if (!detAbierto) { detAbierto = true; $('hojaMesDet').present(); } }
async function pintarDetalle() {
  const m = mesDet!;
  const [t, movs] = await Promise.all([cuentas.resumenMes(m), cuentas.movimientosMes(m)]);
  const pct = t.ingresos_cent > 0 ? Math.round(t.ahorro_cent / t.ingresos_cent * 100) : null;
  $('detTitulo').textContent = cap(nombreMes(m));
  $('detResumen').innerHTML = `<div class="sub">${m === mesActual() ? 'Mes en curso' : 'Balance del mes'}</div>
    <div class="num ${t.ahorro_cent >= 0 ? 'ing' : 'gas'}" style="font-size:38px;font-weight:700;letter-spacing:-1px">${signo(t.ahorro_cent)}</div>
    <div class="sub">${t.ahorro_cent >= 0 ? 'ahorrado' : 'gastado de más'}${pct != null ? ` · ${Math.abs(pct)} % de los ingresos` : ''}${m === mesActual() && t.pendiente.n ? ' · previsto' : ''}</div>
    <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:14px">
      <div><div class="sub">Ingresos</div><b class="num ing" style="font-size:19px">${eur(t.ingresos_cent)}</b></div>
      <div><div class="sub">Gastos</div><b class="num gas" style="font-size:19px">${eur(t.gastos_cent)}</b></div></div>`;
  const hay = movs.some((x) => x.tipo === 'gasto');
  $('detDonutTarj').hidden = !hay;
  if (hay) setTimeout(() => donut('figDetDonut', movs, 'gasto'), 50);
  $('detLista').innerHTML = movs.length ? listaPorDias(movs) : '<div class="vacio">No hay movimientos en este mes.</div>';
  $('detSig').disabled = m >= mesActual();
}

/* ---------- copia de seguridad ---------- */
async function exportar() {
  if (demo) return toast('Estás viendo datos de ejemplo: sal de ellos para guardar tu copia.', 'warning');
  const nombre = `cuentas-copia-${hoy()}.sqlite`;
  const bytes = await cuentas.exportar();
  const blob = new Blob([bytes as BlobPart], { type: 'application/vnd.sqlite3' });
  const file = new File([blob], nombre, { type: 'application/vnd.sqlite3' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: 'Copia de Cuentas' });
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre; document.body.appendChild(a); a.click(); a.remove(); }
    await cuentas.fijarAjuste('ultima_copia', new Date().toISOString()); await pintarTodo(); toast('Copia guardada', 'success');
  } catch (e) { if ((e as Error).name !== 'AbortError') toast('No se pudo guardar la copia.', 'danger'); }
}
async function importar(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const esJson = file.name.toLowerCase().endsWith('.json') || bytes[0] === 0x7b; // '{'
  const si = await confirmar('¿Restaurar esta copia?', `${esJson ? 'Es una copia de la versión anterior. ' : ''}Sustituirá a los datos actuales de este iPhone. Lo que hay ahora se guarda aparte por si acaso.`, 'Restaurar');
  if (!si) return;
  try {
    if (esJson) {
      const inf = await cuentas.restaurarJsonV1(new TextDecoder().decode(bytes));
      toast(`Copia restaurada: ${inf.movimientos} movimientos${inf.avisos.length ? ` (${inf.avisos.length} corregidos)` : ''}`, 'success');
    } else {
      await cuentas.restaurar(bytes);
      toast('Copia restaurada', 'success');
    }
    demo = false; localStorage.setItem('cuentas.v2.modo', 'real');
    await pintarTodo();
  } catch (e) { toast((e as Error).message, 'danger'); }
}

/* ---------- cierre de mes ---------- */
async function mostrarCierre(m: string) {
  const c: ResumenMes = await cuentas.resumenMes(m), bien = c.ahorro_cent >= 0;
  $('cierreCont').innerHTML = `<div class="ic ${bien ? 'ing' : 'gas'}"><ion-icon name="${bien ? 'trophy' : 'trending-down'}"></ion-icon></div><h2>Resumen de ${nombreMes(m, false)}</h2>
    <div class="sub">${bien ? 'Has ahorrado' : 'Has gastado más de lo que ha entrado'}</div>
    <div class="cifra num ${bien ? 'ing' : 'gas'}">${signo(c.ahorro_cent)}</div>
    <div class="dos"><div><div class="sub">Ingresos</div><b class="num ing">${eur(c.ingresos_cent)}</b></div><div><div class="sub">Gastos</div><b class="num gas">${eur(c.gastos_cent)}</b></div></div>
    <div class="sub">${cap(nombreMes(mesActual(), false))} empieza solo con tus ${recs.filter((r) => r.activo).length} recurrentes.</div>`;
  $('hojaCierre').dataset.cierre = m;
  $('hojaCierre').present();
}

/* ---------- arranque y eventos ---------- */
async function iniciar() {
  await Promise.all(['ion-app', 'ion-tabs', 'ion-modal'].map((t) => customElements.whenDefined(t)));
  const { cuentas: c, arranque } = await abrirCuentas({ demo: localStorage.getItem('cuentas.v2.modo') === 'demo' });
  cuentas = c; demo = arranque.demo;
  const cats = await cuentas.categorias();
  CATS = { gasto: cats.filter((x) => x.tipo === 'gasto'), ingreso: cats.filter((x) => x.tipo === 'ingreso') };
  await pintarTodo();
  if (arranque.importacion) toast(`Datos traídos de la versión anterior: ${arranque.importacion.movimientos} movimientos y ${arranque.importacion.recurrentes} recurrentes`, 'success');
  const pendiente = demo ? null : await cuentas.cierrePendiente();
  if (pendiente) setTimeout(() => mostrarCierre(pendiente.mes), 600);

  $('btnGasto').onclick = () => abrirMov('gasto');
  $('btnIngreso').onclick = () => abrirMov('ingreso');
  $('verTodos').onclick = (e: Event) => { e.preventDefault(); $('tabs').select('mes'); };
  $('movCancelar').onclick = () => $('hojaMov').dismiss();
  $('movGuardar').onclick = guardarMov;
  $('movCant').addEventListener('keyup', (e: KeyboardEvent) => { if (e.key === 'Enter') $('movNombre').setFocus(); });
  $('movNombre').addEventListener('ionInput', pintarSugs);
  $('movSugs').addEventListener('click', (e: Event) => {
    const ch = (e.target as HTMLElement).closest<HTMLElement>('[data-sug]'); if (!ch) return;
    $('movNombre').value = ch.dataset.sug; pintarCats(ch.dataset.cat!);
    if (!parseCant($('movCant').value)) $('movCant').value = num2(Number(ch.dataset.cant)).replace(/\./g, '');
    pintarSugs();
  });
  $('movCats').addEventListener('click', (e: Event) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-cat]'); if (b) pintarCats(b.dataset.cat!); });
  $('movBorrar').onclick = async () => { if (edicion?.mov && (await borrarMov(edicion.mov.id))) $('hojaMov').dismiss(); };

  // toques en listas (delegado)
  document.addEventListener('click', async (e) => {
    const el = e.target as HTMLElement;
    const del = el.closest<HTMLElement>('[data-del]');
    if (del) { e.stopPropagation(); (del.closest('ion-item-sliding') as El)?.close(); await borrarMov(del.dataset.del!); return; }
    const it = el.closest<HTMLElement>('[data-id]');
    if (it) { const m = movsVisibles.get(it.dataset.id!); if (m) abrirMov(m.tipo, m); return; }
    const rc = el.closest<HTMLElement>('[data-rec]');
    if (rc) { const r = recs.find((x) => x.id === rc.dataset.rec); if (r) abrirMov(r.tipo, null, r); return; }
    const pa = el.closest<HTMLElement>('[data-pausa]');
    if (pa) {
      const r = recs.find((x) => x.id === pa.dataset.pausa)!;
      if (await intentar(() => cuentas.cambiarRecurrente(r.id, { activo: r.activo ? 0 : 1 }))) {
        await pintarTodo(); toast(r.activo ? 'Pausado: no se añadirá en los próximos meses' : 'Reanudado', 'dark', true);
      }
      return;
    }
    const dr = el.closest<HTMLElement>('[data-delrec]');
    if (dr) {
      const r = recs.find((x) => x.id === dr.dataset.delrec)!;
      const inst = await cuentas.instanciaPendiente(r.id);
      if (await confirmar(`¿Borrar "${r.nombre}" de recurrentes?`, `Dejará de añadirse cada mes. Los meses anteriores no cambian.${inst ? ' También se quita el de este mes, que aún no había llegado.' : ''}`, 'Borrar')) {
        if (await intentar(() => cuentas.borrarRecurrente(r.id))) { await pintarTodo(); toast('Recurrente borrado', 'dark', true); }
      } else (dr.closest('ion-item-sliding') as El)?.close();
      return;
    }
    const me = el.closest<HTMLElement>('[data-mes]');
    if (me) abrirMes(me.dataset.mes!);
    if (el.closest('#avisoCopiaBtn')) exportar();
  });

  $('segMes').addEventListener('ionChange', pintarMes);
  $('buscar').addEventListener('ionInput', pintarHistorial);
  $('tabs').addEventListener('ionTabsDidChange', () => setTimeout(() => Object.values(graficos).forEach((g) => g.resize()), 60));
  $('detCerrar').onclick = () => $('hojaMesDet').dismiss();
  $('hojaMesDet').addEventListener('didDismiss', () => { detAbierto = false; });
  $('detAnt').onclick = () => { mesDet = sumarMes(mesDet!, -1); pintarDetalle(); };
  $('detSig').onclick = () => { if (mesDet! < mesActual()) { mesDet = sumarMes(mesDet!, 1); pintarDetalle(); } };
  $('btnElegirMes').onclick = () => { $('elegirMes').max = mesActual(); $('elegirMes').min = primerMes; $('elegirMes').value = mesActual(); $('hojaElegir').breakpoints = [0, 0.55]; $('hojaElegir').present(); };
  $('elegirOk').onclick = async () => { const v = String($('elegirMes').value || mesActual()).slice(0, 7); await $('hojaElegir').dismiss(); abrirMes(v); };
  $('cierreOk').onclick = async () => { await cuentas.marcarCierreVisto($('hojaCierre').dataset.cierre); $('hojaCierre').dismiss(); };
  $('cierreVer').onclick = async () => { const m = $('hojaCierre').dataset.cierre; await cuentas.marcarCierreVisto(m); await $('hojaCierre').dismiss(); abrirMes(m); };

  $('btnExportar').onclick = exportar;
  $('btnImportar').onclick = () => $('ficheroCopia').click();
  $('ficheroCopia').addEventListener('change', (e: Event) => { const inp = e.target as HTMLInputElement; const f = inp.files?.[0]; if (f) importar(f); inp.value = ''; });
  $('btnDemo').onclick = async () => {
    demo = await cuentas.modoDemo(!demo);
    localStorage.setItem('cuentas.v2.modo', demo ? 'demo' : 'real');
    await pintarTodo(); $('tabs').select('inicio');
    toast(demo ? 'Datos de ejemplo: tus datos reales siguen guardados aparte.' : 'De vuelta a tus datos');
  };
  $('btnComprobar').onclick = async () => {
    const [libro, s] = await Promise.all([cuentas.comprobarLibro(), cuentas.estadisticas()]);
    toast(libro.ok ? `Todo correcto: ${s.movimientos} movimientos y ${s.eventos} cambios registrados cuadran.` : `Hay ${libro.diferencias.length} diferencias. Restaura una copia o escríbeme.`, libro.ok ? 'success' : 'danger');
  };
  $('btnBorrarTodo').onclick = async () => {
    if (demo) return toast('Estás viendo datos de ejemplo: sal de ellos primero.', 'warning');
    if (!(await confirmar('¿Borrar todos tus datos?', 'Se borran todos los movimientos y recurrentes de este iPhone, también los de la versión anterior. Si no tienes copia, no se pueden recuperar.', 'Borrar todo'))) return;
    await cuentas.borrarTodo(); try { localStorage.removeItem('cuentas.estado'); } catch { /* nada */ }
    await pintarTodo(); toast('Datos borrados');
  };
  // si la app se queda abierta y cambia el mes, se recalcula al volver
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || demo) return;
    const { generados, mesCerrado } = await cuentas.ponerAlDia();
    if (generados || mesCerrado) { await pintarTodo(); if (mesCerrado) mostrarCierre(mesCerrado); }
  });
}

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (cuentas) pintarTodo(); });
const arrancar = () => ((window as any).echarts ? iniciar().catch((e) => { document.body.insertAdjacentHTML('beforeend', `<p style="padding:20px;color:#e5352b">No se pudo abrir la base de datos: ${esc((e as Error).message)}</p>`); }) : setTimeout(arrancar, 50));
if (document.readyState === 'complete') arrancar(); else window.addEventListener('load', arrancar);
(window as any).__cuentas = { get cuentas() { return cuentas; } };
