/* Cuentas · gestor de gastos e ingresos.
   Los datos viven solo en este iPhone (IndexedDB). Nada sale del dispositivo
   salvo la copia de seguridad que el usuario decide guardar. */
'use strict';
{
const VERSION = '1.0';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Formato español con punto de miles siempre (Intl no lo pone en números de 4 cifras)
const miles = (ent) => ent.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const nf = { format: (x) => { const [e, d] = Math.abs(x).toFixed(2).split('.'); return (x < 0 ? '-' : '') + miles(e) + ',' + d; } };
const nf0 = { format: (x) => (x < 0 ? '-' : '') + miles(String(Math.round(Math.abs(x)))) };
const eur = (x) => nf.format(x) + ' €';
const eur0 = (x) => nf0.format(Math.round(x)) + ' €';
const conSigno = (m) => (m.tipo === 'ingreso' ? '+' : '−') + eur(m.cantidad);
const parseCant = (v) => { const s = String(v ?? '').trim().replace(/\s|€/g, ''); if (!s) return NaN; const t = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s; return Math.round(Number(t) * 100) / 100; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- fechas ---------- */
const pad = (n) => String(n).padStart(2, '0');
const diaK = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const mesK = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const fecha = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d || 1); };
const hoy = () => diaK(new Date());
const mesActual = () => mesK(new Date());
const sumarMes = (m, n) => { const d = fecha(m); d.setMonth(d.getMonth() + n); return mesK(d); };
const ultimoDia = (m) => { const d = fecha(m); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); };
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const nombreMes = (m, conAnio = true) => { const d = fecha(m); return MESES[d.getMonth()] + (conAnio ? ' ' + d.getFullYear() : ''); };
const mesCorto = (m) => { const d = fecha(m); return MESES[d.getMonth()].slice(0, 3) + (d.getMonth() === 0 ? ' ' + String(d.getFullYear()).slice(2) : ''); };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function nombreDia(k) {
  const h = hoy(), d = fecha(k);
  if (k === h) return 'Hoy';
  const ay = new Date(); ay.setDate(ay.getDate() - 1);
  if (k === diaK(ay)) return 'Ayer';
  return cap(`${DIAS[d.getDay()]} ${d.getDate()}`);
}

/* ---------- categorías ---------- */
const CATS = {
  gasto: [['casa', 'Casa', 'home'], ['comida', 'Comida', 'cart'], ['transporte', 'Transporte', 'car'], ['suministros', 'Luz, agua, gas', 'flash'],
    ['ocio', 'Ocio', 'game-controller'], ['restaurantes', 'Restaurantes', 'restaurant'], ['salud', 'Salud', 'medkit'], ['compras', 'Compras', 'bag-handle'],
    ['suscripciones', 'Suscripciones', 'tv'], ['deporte', 'Deporte', 'football'], ['otros_g', 'Otros', 'ellipsis-horizontal']],
  ingreso: [['nomina', 'Nómina', 'briefcase'], ['extra', 'Extra', 'sparkles'], ['ventas', 'Ventas', 'pricetag'], ['regalos', 'Regalos', 'gift'],
    ['devoluciones', 'Devoluciones', 'return-down-back'], ['otros_i', 'Otros', 'ellipsis-horizontal']],
};
const catInfo = (tipo, id) => { const c = CATS[tipo].find((x) => x[0] === id) || CATS[tipo].at(-1); return { id: c[0], nombre: c[1], icono: c[2] }; };
const COLORES = ['#e5352b', '#ff9f0a', '#ffcc00', '#34c759', '#00c7be', '#30b0c7', '#007aff', '#5856d6', '#af52de', '#ff2d55', '#a2845e'];

/* ---------- almacenamiento ---------- */
const BD = {
  _db: null,
  abrir() {
    if (this._db) return Promise.resolve(this._db);
    return new Promise((ok, ko) => {
      const r = indexedDB.open('cuentas', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { this._db = r.result; ok(r.result); };
      r.onerror = () => ko(r.error);
    });
  },
  async get(k) {
    try { const db = await this.abrir(); return await new Promise((ok, ko) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => ok(q.result); q.onerror = () => ko(q.error); }); }
    catch { try { return JSON.parse(localStorage.getItem('cuentas.' + k)); } catch { return null; } }
  },
  async set(k, v) {
    try { const db = await this.abrir(); await new Promise((ok, ko) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = ok; t.onerror = () => ko(t.error); }); }
    catch { try { localStorage.setItem('cuentas.' + k, JSON.stringify(v)); } catch {} }
  },
};
const vacio = () => ({ v: 1, movs: [], recs: [], generados: {}, cierres: {}, ultimaCopia: null });
let E = vacio(), demo = false;
const clave = () => (demo ? 'demo' : 'estado');
const guardar = () => BD.set(clave(), E);

/* ---------- lógica de meses ---------- */
// Crea, una sola vez por mes, los movimientos de cada recurrente hasta el mes actual.
function generarRecurrentes() {
  const actual = mesActual();
  let n = 0;
  for (const r of E.recs) {
    if (!r.activo) continue;
    for (let m = r.desde; m <= actual; m = sumarMes(m, 1)) {
      const k = `${r.id}|${m}`;
      if (E.generados[k]) continue;
      E.generados[k] = true;
      E.movs.push({ id: uid(), tipo: r.tipo, nombre: r.nombre, cantidad: r.cantidad, cat: r.cat, fecha: `${m}-${pad(Math.min(r.dia, ultimoDia(m)))}`, rec: r.id });
      n++;
    }
  }
  return n;
}
const movsMes = (m) => E.movs.filter((x) => x.fecha.startsWith(m));
function totales(m) {
  const ms = movsMes(m);
  const ing = ms.filter((x) => x.tipo === 'ingreso').reduce((a, x) => a + x.cantidad, 0);
  const gas = ms.filter((x) => x.tipo === 'gasto').reduce((a, x) => a + x.cantidad, 0);
  return { ing, gas, ahorro: ing - gas, n: ms.length, movs: ms };
}
// Al empezar un mes, guarda el balance de los meses terminados que aún no tengan cierre.
function cerrarMeses() {
  const actual = mesActual();
  const meses = [...new Set(E.movs.map((x) => x.fecha.slice(0, 7)))].filter((m) => m < actual);
  let nuevo = null;
  for (const m of meses.sort()) {
    const t = totales(m), prev = E.cierres[m];
    E.cierres[m] = { ing: t.ing, gas: t.gas, ahorro: t.ahorro, n: t.n, cerrado: prev?.cerrado || new Date().toISOString(), visto: prev?.visto ?? false };
    if (!prev) nuevo = m;
  }
  return nuevo;
}
function primerMes() { const ms = E.movs.map((x) => x.fecha.slice(0, 7)).sort(); return ms[0] || mesActual(); }
function listaMeses() { const r = []; for (let m = mesActual(); m >= primerMes(); m = sumarMes(m, -1)) r.push(m); return r; }

/* ---------- gráficos ---------- */
const graficos = {};
function tema() { const o = matchMedia('(prefers-color-scheme: dark)').matches; return { o, txt: o ? '#98989f' : '#6e6e73', linea: o ? 'rgba(84,84,88,.45)' : 'rgba(60,60,67,.10)', fondo: o ? '#1c1c1e' : '#fff', ing: o ? '#30d158' : '#1fa84f', gas: o ? '#ff453a' : '#e5352b', ink: o ? '#fff' : '#000' }; }
function grafico(id, opt) {
  if (!window.echarts) return null;
  let g = graficos[id];
  if (!g) { g = echarts.init($(id)); graficos[id] = g; new ResizeObserver(() => g.resize()).observe($(id)); }
  g.setOption({ textStyle: { fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif' }, animationDuration: 600, ...opt }, true);
  return g;
}
function donut(id, movs, tipo) {
  const t = tema(), porCat = {};
  movs.filter((x) => x.tipo === tipo).forEach((x) => { porCat[x.cat] = (porCat[x.cat] || 0) + x.cantidad; });
  const datos = Object.entries(porCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => ({ name: catInfo(tipo, c).nombre, value: Math.round(v * 100) / 100 }));
  const total = datos.reduce((a, d) => a + d.value, 0);
  grafico(id, {
    color: tipo === 'ingreso' ? ['#1fa84f', '#34c759', '#00c7be', '#30b0c7', '#007aff', '#a2845e'] : COLORES,
    tooltip: { trigger: 'item', confine: true, formatter: (p) => `${esc(p.name)}<br><b>${eur(p.value)}</b> · ${p.percent} %` },
    legend: { orient: 'vertical', right: 0, top: 'middle', icon: 'circle', itemWidth: 9, itemHeight: 9, textStyle: { color: t.txt, fontSize: 12 },
      formatter: (n) => { const d = datos.find((x) => x.name === n); return `${n}  ${eur0(d.value)}`; } },
    title: { text: eur0(total), subtext: tipo === 'ingreso' ? 'ingresos' : 'gastos', left: '29%', top: '40%', textAlign: 'center',
      textStyle: { fontSize: 18, fontWeight: 700, color: t.ink }, subtextStyle: { fontSize: 12, color: t.txt } },
    series: [{ type: 'pie', radius: ['52%', '78%'], center: ['30%', '50%'], avoidLabelOverlap: true, label: { show: false }, padAngle: 2,
      itemStyle: { borderRadius: 6, borderColor: t.fondo, borderWidth: 2 }, data: datos }],
  });
  return datos.length;
}

/* ---------- filas de movimientos ---------- */
function filaMov(m) {
  const c = catInfo(m.tipo, m.cat), futuro = m.fecha > hoy();
  const etqs = m.rec ? '<ion-icon name="repeat" aria-label="Mensual" style="font-size:13px"></ion-icon>' : '';
  void futuro;
  return `<ion-item-sliding><ion-item button detail="false" class="mov ${m.tipo}" data-id="${esc(m.id)}">
    <div class="ico" slot="start"><ion-icon name="${c.icono}"></ion-icon></div>
    <ion-label><h3>${esc(m.nombre)}</h3><p>${esc(c.nombre)} · ${nombreDia(m.fecha).toLowerCase() === 'hoy' ? 'hoy' : fecha(m.fecha).getDate() + ' ' + MESES[fecha(m.fecha).getMonth()].slice(0, 3)} ${etqs}</p></ion-label>
    <div slot="end" class="imp num">${conSigno(m)}</div></ion-item>
    <ion-item-options side="end"><ion-item-option color="danger" data-del="${esc(m.id)}"><ion-icon slot="icon-only" name="trash"></ion-icon></ion-item-option></ion-item-options></ion-item-sliding>`;
}
function listaPorDias(movs) {
  const porDia = {};
  movs.forEach((m) => (porDia[m.fecha] ||= []).push(m));
  return Object.keys(porDia).sort().reverse().map((k) => {
    const ms = porDia[k], neto = ms.reduce((a, m) => a + (m.tipo === 'ingreso' ? m.cantidad : -m.cantidad), 0);
    return `<div class="dia-cab"><span>${k > hoy() ? 'Programado · ' : ''}${nombreDia(k)}</span><span class="num ${neto >= 0 ? 'ing' : 'gas'}">${neto >= 0 ? '+' : '−'}${eur(Math.abs(neto))}</span></div>
      <ion-list class="inset">${ms.map(filaMov).join('')}</ion-list>`;
  }).join('');
}
const ordenar = (ms) => [...ms].sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.creado || 0) - (a.creado || 0));

/* ---------- pintar ---------- */
function pintarInicio() {
  const m = mesActual(), t = totales(m);
  $('bMes').textContent = nombreMes(m);
  $('bSaldo').textContent = (t.ahorro < 0 ? '−' : '') + eur(Math.abs(t.ahorro));
  $('bLbl').textContent = t.ahorro >= 0 ? 'ahorrado este mes' : 'gastado de más este mes';
  $('bIng').textContent = eur(t.ing); $('bGas').textContent = eur(t.gas);
  requestAnimationFrame(() => { $('bBarra').style.width = (t.ing > 0 ? Math.min(t.gas / t.ing, 1) * 100 : t.gas > 0 ? 100 : 0).toFixed(1) + '%'; });
  const ult = ordenar(E.movs.filter((x) => x.fecha <= hoy())).slice(0, 5);
  $('ultimos').innerHTML = ult.length ? ult.map(filaMov).join('')
    : '<div class="vacio">Aún no hay movimientos.<br>Empieza con <b>Nuevo gasto</b> o <b>Nuevo ingreso</b>.</div>';
  const dias = E.ultimaCopia ? (Date.now() - new Date(E.ultimaCopia)) / 864e5 : Infinity;
  const av = $('avisoCopia');
  av.hidden = demo || E.movs.length < 15 || dias < 30;
  av.innerHTML = `<h2 style="margin:0 0 6px"><span><ion-icon name="cloud-upload-outline" color="primary"></ion-icon> Haz una copia de seguridad</span></h2><div class="sub">${E.ultimaCopia ? `La última fue hace ${Math.floor(dias)} días.` : 'Todavía no has guardado ninguna.'} Tus datos solo están en este iPhone.</div><ion-button size="small" fill="clear" id="avisoCopiaBtn" style="margin:6px 0 -6px -10px">Guardar copia ahora</ion-button>`;
  const tit = demo ? 'Cuentas · ejemplo' : 'Cuentas';
  $('tIni').textContent = tit; $('tIniG').textContent = tit;
}

function pintarMes() {
  const m = mesActual(), filtro = $('segMes').value || 'todos', t = totales(m);
  const tit = cap(nombreMes(m, false)); $('tMes').textContent = tit; $('tMesG').textContent = tit;
  const ms = ordenar(t.movs.filter((x) => filtro === 'todos' || x.tipo === filtro));
  const tipoDonut = filtro === 'ingreso' ? 'ingreso' : 'gasto';
  $('donutTit').textContent = tipoDonut === 'ingreso' ? 'De dónde viene el dinero' : 'En qué se va el dinero';
  const hay = t.movs.some((x) => x.tipo === tipoDonut);
  $('tarjDonut').hidden = !hay;
  if (hay) donut('figDonut', t.movs, tipoDonut);
  $('listaMes').innerHTML = ms.length ? listaPorDias(ms) : '<div class="vacio">No hay movimientos este mes.</div>';
}

let mesesVisibles = [];
function pintarHistorial() {
  const t = tema(), q = String($('buscar').value || '').trim().toLowerCase();
  const ult12 = Array.from({ length: 12 }, (_, i) => sumarMes(mesActual(), i - 11));
  mesesVisibles = ult12;
  const tot = ult12.map(totales);
  const g = grafico('figMeses', {
    grid: { left: 44, right: 8, top: 28, bottom: 24 },
    legend: { top: 0, left: 0, itemWidth: 10, itemHeight: 10, textStyle: { color: t.txt, fontSize: 11 } },
    tooltip: { trigger: 'axis', confine: true, valueFormatter: (v) => eur(v), backgroundColor: t.fondo, borderWidth: 0, textStyle: { color: t.ink } },
    xAxis: { type: 'category', data: ult12.map(mesCorto), axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: t.txt, fontSize: 11, hideOverlap: true } },
    yAxis: { type: 'value', splitLine: { lineStyle: { color: t.linea } }, axisLabel: { color: t.txt, fontSize: 11, formatter: (v) => (Math.abs(v) >= 1000 ? String(+(v / 1000).toFixed(1)).replace('.', ',') + 'k' : v) } },
    series: [
      { name: 'Ingresos', type: 'bar', data: tot.map((x) => +x.ing.toFixed(2)), itemStyle: { color: t.ing, borderRadius: [4, 4, 0, 0] }, barGap: '15%', barMaxWidth: 12 },
      { name: 'Gastos', type: 'bar', data: tot.map((x) => +x.gas.toFixed(2)), itemStyle: { color: t.gas, borderRadius: [4, 4, 0, 0] }, barMaxWidth: 12 },
      { name: 'Ahorro', type: 'line', data: tot.map((x) => +x.ahorro.toFixed(2)), smooth: true, symbolSize: 6, lineStyle: { width: 2.5, color: t.ink }, itemStyle: { color: t.ink } },
    ],
  });
  if (g && !g.__clic) { g.__clic = true; g.getZr().on('click', (e) => { const p = g.convertFromPixel({ seriesIndex: 0 }, [e.offsetX, e.offsetY]); const i = Math.round(p?.[0]); if (i >= 0 && i < 12) abrirMes(mesesVisibles[i]); }); }

  // resumen del año en curso
  const anio = mesActual().slice(0, 4), delAnio = listaMeses().filter((m) => m.startsWith(anio)).map(totales);
  const ai = delAnio.reduce((a, x) => a + x.ing, 0), ag = delAnio.reduce((a, x) => a + x.gas, 0);
  $('resumenAnual').innerHTML = `<h2>En ${anio}</h2><div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">
    <div><div class="sub">Ingresos</div><b class="num ing">${eur0(ai)}</b></div><div><div class="sub">Gastos</div><b class="num gas">${eur0(ag)}</b></div>
    <div><div class="sub">Ahorro</div><b class="num">${(ai - ag < 0 ? '−' : '') + eur0(Math.abs(ai - ag))}</b></div></div>`;

  // lista de meses (con buscador)
  const filas = listaMeses().map((m) => {
    const tt = totales(m);
    let coinc = 0;
    if (q) {
      const nombre = nombreMes(m).toLowerCase();
      coinc = tt.movs.filter((x) => x.nombre.toLowerCase().includes(q) || catInfo(x.tipo, x.cat).nombre.toLowerCase().includes(q)).length;
      if (!nombre.includes(q) && !coinc) return '';
    }
    const actual = m === mesActual();
    return `<ion-item button detail="true" data-mes="${m}"><ion-label><h2 style="font-weight:600">${cap(nombreMes(m))}${actual ? ' <span class="etq">En curso</span>' : ''}</h2>
      <p class="num"><span class="ing">+${eur0(tt.ing)}</span> · <span class="gas">−${eur0(tt.gas)}</span>${coinc ? ` · ${coinc} coincidencia${coinc > 1 ? 's' : ''}` : ''}</p></ion-label>
      <ion-note slot="end" class="num ${tt.ahorro >= 0 ? 'ing' : 'gas'}" style="font-size:16px;font-weight:600">${tt.ahorro >= 0 ? '+' : '−'}${eur0(Math.abs(tt.ahorro))}</ion-note></ion-item>`;
  }).join('');
  $('listaMeses').innerHTML = filas || `<div class="vacio">${q ? 'Nada coincide con la búsqueda.' : 'Aún no hay meses.'}</div>`;
}

function pintarRecurrentes() {
  const act = E.recs.filter((r) => r.activo);
  $('rIng').textContent = eur(act.filter((r) => r.tipo === 'ingreso').reduce((a, r) => a + r.cantidad, 0));
  $('rGas').textContent = eur(act.filter((r) => r.tipo === 'gasto').reduce((a, r) => a + r.cantidad, 0));
  const rs = [...E.recs].sort((a, b) => (b.activo - a.activo) || a.tipo.localeCompare(b.tipo) || a.dia - b.dia);
  $('listaRec').innerHTML = rs.length ? rs.map((r) => {
    const c = catInfo(r.tipo, r.cat);
    return `<ion-item-sliding><ion-item button detail="false" class="mov ${r.tipo}" data-rec="${esc(r.id)}" style="${r.activo ? '' : 'opacity:.55'}">
      <div class="ico" slot="start"><ion-icon name="${c.icono}"></ion-icon></div>
      <ion-label><h3>${esc(r.nombre)}</h3><p>Día ${r.dia} de cada mes · ${esc(c.nombre)} ${r.activo ? '' : '<span class="etq">Pausado</span>'}</p></ion-label>
      <div slot="end" class="imp num">${conSigno(r)}</div></ion-item>
      <ion-item-options side="end"><ion-item-option color="medium" data-pausa="${esc(r.id)}">${r.activo ? 'Pausar' : 'Reanudar'}</ion-item-option>
      <ion-item-option color="danger" data-delrec="${esc(r.id)}">Borrar</ion-item-option></ion-item-options></ion-item-sliding>`;
  }).join('') : '<div class="vacio">No tienes recurrentes.<br>Al añadir un gasto o ingreso, activa <b>"Se repite todos los meses"</b>.</div>';
  $('ultimaCopia').textContent = E.ultimaCopia ? 'Última: ' + new Date(E.ultimaCopia).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Nunca';
  $('lblDemo').textContent = demo ? 'Salir de los datos de ejemplo' : 'Probar con datos de ejemplo';
}
function pintarTodo() { pintarInicio(); pintarMes(); pintarHistorial(); pintarRecurrentes(); if (mesDet && detAbierto) pintarDetalle(); }

/* ---------- hoja de movimiento ---------- */
let edicion = null; // { tipo, mov?, rec? }
function abrirMov(tipo, mov = null, rec = null) {
  edicion = { tipo, mov, rec };
  const h = $('hojaMov'), src = mov || rec;
  h.classList.remove('gasto', 'ingreso'); h.classList.add(tipo);
  $('movTitulo').textContent = rec ? 'Editar recurrente' : mov ? (tipo === 'gasto' ? 'Editar gasto' : 'Editar ingreso') : (tipo === 'gasto' ? 'Nuevo gasto' : 'Nuevo ingreso');
  $('movSigno').textContent = tipo === 'gasto' ? 'Gasto' : 'Ingreso';
  $('movCant').value = src ? nf.format(src.cantidad).replace(/\./g, '') : '';
  $('movNombre').value = src?.nombre || '';
  $('movFecha').value = mov ? mov.fecha : rec ? `${mesActual()}-${pad(Math.min(rec.dia, ultimoDia(mesActual())))}` : hoy();
  $('movFecha').label = rec ? 'Día de cada mes' : 'Fecha';
  const r = mov?.rec ? E.recs.find((x) => x.id === mov.rec) : null;
  $('movRec').checked = rec ? true : !!(r && r.activo);
  $('movRec').disabled = !!rec;
  $('movRecTxt').hidden = !(mov && r);
  $('movRecTxt').textContent = 'Este cambio solo afecta a este mes. Para cambiar los próximos, edítalo en la pestaña Recurrentes.';
  $('movBorrarWrap').hidden = !mov;
  $('movError').textContent = '';
  pintarCats(src?.cat || CATS[tipo][0][0]);
  pintarSugs();
  h.present();
  if (!src) setTimeout(() => $('movCant').focus(), 450);
}
function pintarCats(sel) {
  $('movCats').innerHTML = CATS[edicion.tipo].map(([id, n, ic]) => `<button class="cat" data-cat="${id}" aria-pressed="${id === sel}"><ion-icon name="${ic}"></ion-icon>${n}</button>`).join('');
}
const catSel = () => $('movCats').querySelector('[aria-pressed=true]')?.dataset.cat;
function pintarSugs() {
  const q = String($('movNombre').value || '').trim().toLowerCase(), cuenta = {};
  E.movs.filter((m) => m.tipo === edicion.tipo).forEach((m) => { const k = m.nombre; cuenta[k] = cuenta[k] || { n: 0, u: m }; cuenta[k].n++; if (m.fecha >= cuenta[k].u.fecha) cuenta[k].u = m; });
  const sug = Object.entries(cuenta).filter(([k]) => !q || (k.toLowerCase().includes(q) && k.toLowerCase() !== q)).sort((a, b) => b[1].n - a[1].n).slice(0, 8);
  $('movSugs').innerHTML = edicion.rec ? '' : sug.map(([k, v]) => `<ion-chip data-sug="${esc(k)}" data-cat="${v.u.cat}" data-cant="${v.u.cantidad}"><ion-icon name="${catInfo(edicion.tipo, v.u.cat).icono}"></ion-icon><ion-label>${esc(k)}</ion-label></ion-chip>`).join('');
}
async function guardarMov() {
  const { tipo, mov, rec } = edicion;
  const cantidad = parseCant($('movCant').value), nombre = String($('movNombre').value || '').trim(), f = $('movFecha').value || hoy(), cat = catSel(), repetir = $('movRec').checked;
  if (!(cantidad > 0)) return ($('movError').textContent = 'Escribe la cantidad.');
  if (!nombre) return ($('movError').textContent = 'Escribe un concepto (por ejemplo, "Mercadona").');
  const dia = fecha(f).getDate();
  if (rec) { // editar plantilla recurrente: afecta a los meses siguientes y al de este mes
    Object.assign(rec, { nombre, cantidad, cat, dia });
    const inst = E.movs.find((x) => x.rec === rec.id && x.fecha.startsWith(mesActual()));
    if (inst) Object.assign(inst, { nombre, cantidad, cat, fecha: `${mesActual()}-${pad(Math.min(dia, ultimoDia(mesActual())))}` });
  } else if (mov) {
    Object.assign(mov, { nombre, cantidad, cat, fecha: f });
    const r = mov.rec ? E.recs.find((x) => x.id === mov.rec) : null;
    if (repetir && !(r && r.activo)) {
      if (r) { r.activo = true; r.desde = sumarMes(mesActual(), 1); } else nuevoRec(mov, tipo, nombre, cantidad, cat, dia, f);
    } else if (!repetir && r && r.activo) r.activo = false;
  } else {
    const m = { id: uid(), tipo, nombre, cantidad, cat, fecha: f, creado: Date.now() };
    E.movs.push(m);
    if (repetir) nuevoRec(m, tipo, nombre, cantidad, cat, dia, f);
  }
  generarRecurrentes();
  await guardar();
  $('hojaMov').dismiss();
  pintarTodo();
  toast(rec ? 'Recurrente actualizado' : mov ? 'Movimiento actualizado' : `${tipo === 'gasto' ? 'Gasto' : 'Ingreso'} guardado${repetir ? ' · se repetirá cada mes' : ''}`);
}
function nuevoRec(m, tipo, nombre, cantidad, cat, dia, f) {
  const r = { id: uid(), tipo, nombre, cantidad, cat, dia, desde: f.slice(0, 7), activo: true };
  E.recs.push(r); m.rec = r.id; E.generados[`${r.id}|${f.slice(0, 7)}`] = true;
}
async function borrarMov(id) {
  const m = E.movs.find((x) => x.id === id); if (!m) return;
  const si = await confirmar(`¿Borrar "${m.nombre}"?`, m.rec ? 'Solo se borra el de este mes; seguirá repitiéndose. Para que deje de repetirse, páusalo en Recurrentes.' : 'No se puede deshacer.', 'Borrar');
  if (!si) return false;
  E.movs = E.movs.filter((x) => x.id !== id);
  await guardar(); pintarTodo(); toast('Movimiento borrado');
  return true;
}

/* ---------- detalle de un mes ---------- */
let mesDet = null, detAbierto = false;
function abrirMes(m) { mesDet = m; pintarDetalle(); if (!detAbierto) { detAbierto = true; $('hojaMesDet').present(); } }
function pintarDetalle() {
  const m = mesDet, t = totales(m), pct = t.ing > 0 ? Math.round(t.ahorro / t.ing * 100) : null;
  $('detTitulo').textContent = cap(nombreMes(m));
  $('detResumen').innerHTML = `<div class="sub">${m === mesActual() ? 'Mes en curso' : 'Balance del mes'}</div>
    <div class="num ${t.ahorro >= 0 ? 'ing' : 'gas'}" style="font-size:38px;font-weight:700;letter-spacing:-1px">${t.ahorro >= 0 ? '+' : '−'}${eur(Math.abs(t.ahorro))}</div>
    <div class="sub">${t.ahorro >= 0 ? 'ahorrado' : 'gastado de más'}${pct != null ? ` · ${Math.abs(pct)} % de los ingresos` : ''}</div>
    <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:14px">
      <div><div class="sub">Ingresos</div><b class="num ing" style="font-size:19px">${eur(t.ing)}</b></div>
      <div><div class="sub">Gastos</div><b class="num gas" style="font-size:19px">${eur(t.gas)}</b></div></div>`;
  const hay = t.movs.some((x) => x.tipo === 'gasto');
  $('detDonutTarj').hidden = !hay;
  if (hay) setTimeout(() => donut('figDetDonut', t.movs, 'gasto'), 50);
  $('detLista').innerHTML = t.movs.length ? listaPorDias(ordenar(t.movs)) : '<div class="vacio">No hay movimientos en este mes.</div>';
  $('detSig').disabled = m >= mesActual();
}

/* ---------- utilidades de interfaz ---------- */
async function toast(msg, color = 'dark') {
  const t = document.createElement('ion-toast');
  Object.assign(t, { message: msg, duration: 2200, position: 'top', color });
  document.body.appendChild(t); await t.present(); t.addEventListener('didDismiss', () => t.remove());
}
function confirmar(header, message, boton) {
  return new Promise((ok) => {
    const a = document.createElement('ion-alert');
    Object.assign(a, { header, message, buttons: [{ text: 'Cancelar', role: 'cancel', handler: () => ok(false) }, { text: boton, role: 'destructive', handler: () => ok(true) }] });
    a.addEventListener('didDismiss', (e) => { if (e.detail.role === 'backdrop') ok(false); a.remove(); });
    document.body.appendChild(a); a.present();
  });
}

/* ---------- copia de seguridad ---------- */
async function exportar() {
  if (demo) return toast('Estás viendo datos de ejemplo: sal de ellos para guardar tu copia.', 'warning');
  const nombre = `cuentas-copia-${hoy()}.json`;
  const blob = new Blob([JSON.stringify({ app: 'cuentas', version: 1, fecha: new Date().toISOString(), datos: E })], { type: 'application/json' });
  const file = new File([blob], nombre, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: 'Copia de Cuentas' });
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre; document.body.appendChild(a); a.click(); a.remove(); }
    E.ultimaCopia = new Date().toISOString(); await guardar(); pintarTodo(); toast('Copia guardada', 'success');
  } catch (e) { if (e.name !== 'AbortError') toast('No se pudo guardar la copia.', 'danger'); }
}
async function importar(file) {
  try {
    const j = JSON.parse(await file.text());
    if (j.app !== 'cuentas' || !j.datos?.movs) throw new Error('formato');
    const si = await confirmar('¿Restaurar esta copia?', `Es del ${new Date(j.fecha).toLocaleDateString('es-ES')} y tiene ${j.datos.movs.length} movimientos. Sustituirá a los datos actuales de este iPhone.`, 'Restaurar');
    if (!si) return;
    demo = false; E = { ...vacio(), ...j.datos }; generarRecurrentes(); cerrarMeses(); await guardar(); pintarTodo(); toast('Copia restaurada', 'success');
  } catch { toast('Ese archivo no es una copia de Cuentas.', 'danger'); }
}

/* ---------- datos de ejemplo ---------- */
function datosEjemplo() {
  let s = 11; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const D = vacio(), act = mesActual(), ini = sumarMes(act, -8);
  const recs = [['ingreso', 'Nómina', 1850, 'nomina', 28], ['gasto', 'Hipoteca', 520, 'casa', 1], ['gasto', 'Luz', 58, 'suministros', 8], ['gasto', 'Internet y móvil', 45, 'suministros', 12],
    ['gasto', 'Gimnasio', 32, 'deporte', 3], ['gasto', 'Netflix', 13.99, 'suscripciones', 15], ['gasto', 'Seguro coche', 41, 'transporte', 5]];
  recs.forEach(([tipo, nombre, cantidad, cat, dia]) => D.recs.push({ id: uid(), tipo, nombre, cantidad, cat, dia, desde: ini, activo: true }));
  const sueltos = [['Mercadona', 'comida', 25, 90], ['Gasolina', 'transporte', 40, 70], ['Cena fuera', 'restaurantes', 25, 60], ['Amazon', 'compras', 10, 80], ['Cine', 'ocio', 12, 20], ['Farmacia', 'salud', 6, 25], ['Lidl', 'comida', 15, 45]];
  for (let m = ini; m <= act; m = sumarMes(m, 1)) {
    const ult = m === act ? new Date().getDate() : ultimoDia(m);
    for (let i = 0; i < 16; i++) {
      const [n, c, min, max] = sueltos[Math.floor(rnd() * sueltos.length)];
      D.movs.push({ id: uid(), tipo: 'gasto', nombre: n, cat: c, cantidad: Math.round((min + rnd() * (max - min)) * 100) / 100, fecha: `${m}-${pad(1 + Math.floor(rnd() * ult))}` });
    }
    if (rnd() < 0.35) D.movs.push({ id: uid(), tipo: 'ingreso', nombre: 'Venta Wallapop', cat: 'ventas', cantidad: Math.round(20 + rnd() * 80), fecha: `${m}-${pad(1 + Math.floor(rnd() * ult))}` });
  }
  return D;
}

/* ---------- arranque y eventos ---------- */
async function cargar() {
  demo = (await BD.get('modo')) === 'demo';
  E = { ...vacio(), ...((await BD.get(clave())) || (demo ? datosEjemplo() : vacio())) };
  generarRecurrentes();
  const nuevoCierre = cerrarMeses();
  await guardar();
  return nuevoCierre;
}
function mostrarCierre(m) {
  const c = E.cierres[m], bien = c.ahorro >= 0;
  $('cierreCont').innerHTML = `<div class="ic ${bien ? 'ing' : 'gas'}"><ion-icon name="${bien ? 'trophy' : 'trending-down'}"></ion-icon></div><h2>Resumen de ${nombreMes(m, false)}</h2>
    <div class="sub">${bien ? 'Has ahorrado' : 'Has gastado más de lo que ha entrado'}</div>
    <div class="cifra num ${bien ? 'ing' : 'gas'}">${bien ? '+' : '−'}${eur(Math.abs(c.ahorro))}</div>
    <div class="dos"><div><div class="sub">Ingresos</div><b class="num ing">${eur(c.ing)}</b></div><div><div class="sub">Gastos</div><b class="num gas">${eur(c.gas)}</b></div></div>
    <div class="sub">${cap(nombreMes(mesActual(), false))} empieza solo con tus ${E.recs.filter((r) => r.activo).length} recurrentes.</div>`;
  $('hojaCierre').dataset.cierre = m;
  $('hojaCierre').present();
}

async function iniciar() {
  await Promise.all(['ion-app', 'ion-tabs', 'ion-modal'].map((t) => customElements.whenDefined(t)));
  $('version').textContent = `Cuentas ${VERSION} · tus datos no salen de este iPhone`;
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  const cierre = await cargar();
  pintarTodo();
  const pendiente = cierre || Object.keys(E.cierres).sort().reverse().find((m) => m === sumarMes(mesActual(), -1) && !E.cierres[m].visto);
  if (pendiente && E.cierres[pendiente] && !E.cierres[pendiente].visto) setTimeout(() => mostrarCierre(pendiente), 600);

  $('btnGasto').onclick = () => abrirMov('gasto');
  $('btnIngreso').onclick = () => abrirMov('ingreso');
  $('verTodos').onclick = (e) => { e.preventDefault(); $('tabs').select('mes'); };
  $('movCancelar').onclick = () => $('hojaMov').dismiss();
  $('movGuardar').onclick = guardarMov;
  $('movCant').addEventListener('keyup', (e) => { if (e.key === 'Enter') $('movNombre').setFocus(); });
  $('movNombre').addEventListener('ionInput', pintarSugs);
  $('movSugs').addEventListener('click', (e) => {
    const c = e.target.closest('[data-sug]'); if (!c) return;
    $('movNombre').value = c.dataset.sug; pintarCats(c.dataset.cat);
    if (!parseCant($('movCant').value)) $('movCant').value = nf.format(+c.dataset.cant).replace(/\./g, '');
    pintarSugs();
  });
  $('movCats').addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (b) pintarCats(b.dataset.cat); });
  $('movBorrar').onclick = async () => { if (edicion?.mov && (await borrarMov(edicion.mov.id))) $('hojaMov').dismiss(); };

  // toques en listas (delegado)
  document.addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del]');
    if (del) { e.stopPropagation(); await borrarMov(del.dataset.del); del.closest('ion-item-sliding')?.close(); return; }
    const it = e.target.closest('[data-id]');
    if (it) { const m = E.movs.find((x) => x.id === it.dataset.id); if (m) abrirMov(m.tipo, m); return; }
    const rc = e.target.closest('[data-rec]');
    if (rc) { const r = E.recs.find((x) => x.id === rc.dataset.rec); if (r) abrirMov(r.tipo, null, r); return; }
    const pa = e.target.closest('[data-pausa]');
    if (pa) {
      const r = E.recs.find((x) => x.id === pa.dataset.pausa);
      r.activo = !r.activo;
      if (r.activo) r.desde = E.generados[`${r.id}|${mesActual()}`] ? sumarMes(mesActual(), 1) : mesActual();
      generarRecurrentes(); await guardar(); pintarTodo(); toast(r.activo ? 'Reanudado' : 'Pausado: no se añadirá en los próximos meses');
      return;
    }
    const dr = e.target.closest('[data-delrec]');
    if (dr) {
      const r = E.recs.find((x) => x.id === dr.dataset.delrec);
      const inst = E.movs.find((x) => x.rec === r.id && x.fecha.startsWith(mesActual()) && x.fecha > hoy());
      if (await confirmar(`¿Borrar "${r.nombre}" de recurrentes?`, `Dejará de añadirse cada mes. Los meses anteriores no cambian.${inst ? ' También se quita el de este mes, que aún no había llegado.' : ''}`, 'Borrar')) {
        E.recs = E.recs.filter((x) => x.id !== r.id); if (inst) E.movs = E.movs.filter((x) => x !== inst);
        await guardar(); pintarTodo(); toast('Recurrente borrado');
      } else dr.closest('ion-item-sliding')?.close();
      return;
    }
    const me = e.target.closest('[data-mes]');
    if (me) abrirMes(me.dataset.mes);
    if (e.target.closest('#avisoCopiaBtn')) exportar();
  });

  $('segMes').addEventListener('ionChange', pintarMes);
  $('buscar').addEventListener('ionInput', pintarHistorial);
  $('tabs').addEventListener('ionTabsDidChange', () => setTimeout(() => Object.values(graficos).forEach((g) => g.resize()), 60));
  $('detCerrar').onclick = () => $('hojaMesDet').dismiss();
  $('hojaMesDet').addEventListener('didDismiss', () => { detAbierto = false; });
  $('detAnt').onclick = () => { mesDet = sumarMes(mesDet, -1); pintarDetalle(); };
  $('detSig').onclick = () => { if (mesDet < mesActual()) { mesDet = sumarMes(mesDet, 1); pintarDetalle(); } };
  $('btnElegirMes').onclick = () => { $('elegirMes').max = mesActual(); $('elegirMes').min = primerMes(); $('elegirMes').value = mesActual(); $('hojaElegir').breakpoints = [0, 0.55]; $('hojaElegir').present(); };
  $('elegirOk').onclick = async () => { const v = String($('elegirMes').value || mesActual()).slice(0, 7); await $('hojaElegir').dismiss(); abrirMes(v); };
  $('cierreOk').onclick = async () => { const m = $('hojaCierre').dataset.cierre; E.cierres[m].visto = true; await guardar(); $('hojaCierre').dismiss(); };
  $('cierreVer').onclick = async () => { const m = $('hojaCierre').dataset.cierre; E.cierres[m].visto = true; await guardar(); await $('hojaCierre').dismiss(); abrirMes(m); };

  $('btnExportar').onclick = exportar;
  $('btnImportar').onclick = () => $('ficheroCopia').click();
  $('ficheroCopia').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) importar(f); e.target.value = ''; });
  $('btnDemo').onclick = async () => {
    demo = !demo; await BD.set('modo', demo ? 'demo' : 'real');
    if (demo) { E = datosEjemplo(); generarRecurrentes(); cerrarMeses(); Object.values(E.cierres).forEach((c) => (c.visto = true)); await guardar(); }
    else E = { ...vacio(), ...((await BD.get('estado')) || {}) }, generarRecurrentes(), cerrarMeses();
    pintarTodo(); $('tabs').select('inicio'); toast(demo ? 'Datos de ejemplo: tus datos reales siguen guardados aparte.' : 'De vuelta a tus datos');
  };
  $('btnBorrarTodo').onclick = async () => {
    if (!(await confirmar('¿Borrar todos tus datos?', 'Se borran todos los movimientos y recurrentes de este iPhone. Si no tienes copia, no se pueden recuperar.', 'Borrar todo'))) return;
    E = vacio(); await guardar(); pintarTodo(); toast('Datos borrados');
  };
  // si la app se queda abierta y cambia el mes, se recalcula al volver
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    const n = generarRecurrentes(), c = cerrarMeses();
    if (n || c) { await guardar(); pintarTodo(); if (c) mostrarCierre(c); }
  });
}

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => pintarTodo());
window.addEventListener('load', () => { const go = () => (window.echarts ? iniciar() : setTimeout(go, 50)); go(); });
window.__cuentas = { get E() { return E; }, generarRecurrentes, cerrarMeses, totales, parseCant };
}
