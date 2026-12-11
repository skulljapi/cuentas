/// <reference lib="webworker" />
// Web Worker con la base de datos. La pantalla nunca espera a SQLite: le pide
// las cosas al Worker por mensajes (ver cliente.ts).
//
// Almacenamiento:
//  - 'opfs': archivo /cuentas.sqlite en el almacenamiento privado del navegador
//    (OPFS), con el VFS "SAH pool" oficial de SQLite. No necesita cabeceras
//    COOP/COEP, así que funciona en GitHub Pages. Safari 16.4 o posterior.
//  - 'indexeddb' (plan B): base de datos en memoria que se guarda entera en
//    IndexedDB después de cada cambio. Para navegadores sin OPFS.
//
// Los datos de ejemplo van en otra base (/demo.sqlite o en memoria): nunca se
// mezclan con los reales.
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { dbWasm, type Oo1Db } from './dbWasm.ts';
import { Repositorio } from '../datos/repositorio.ts';
import { importarV1, type InformeImportacion } from '../datos/importarV1.ts';
import { crearDatosEjemplo } from '../datos/ejemplo.ts';
import { versionDe, VERSION_ESQUEMA } from '../datos/esquema.ts';

const ARCHIVO = '/cuentas.sqlite';
const DEMO = '/demo.sqlite';
const SEGURIDAD = '/antes-de-restaurar.sqlite';
const IDB = 'cuentas-v2';

type Modo = 'opfs' | 'indexeddb';
type Nativa = Oo1Db & { pointer: number };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sqlite3 = any;

let sqlite3: Sqlite3;
let pool: Sqlite3 | null = null;
let nativa: Nativa;
let repo: Repositorio;
let modo: Modo;
let demo = false;

// ------------------------------------------------------------- IndexedDB
function idb<T>(nombre: string, fn: (s: IDBObjectStore) => IDBRequest<T>, escribir = false): Promise<T | undefined> {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(nombre, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onerror = () => ko(r.error);
    r.onsuccess = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('kv')) { db.close(); ok(undefined); return; }
      const t = db.transaction('kv', escribir ? 'readwrite' : 'readonly');
      const q = fn(t.objectStore('kv'));
      t.oncomplete = () => { db.close(); ok(q.result); };
      t.onerror = () => { db.close(); ko(t.error); };
    };
  });
}

// ------------------------------------------------------------ apertura
function deserializar(bytes: Uint8Array): Nativa {
  const db = new sqlite3.oo1.DB(':memory:');
  const p = sqlite3.wasm.allocFromTypedArray(bytes);
  const c = sqlite3.capi;
  db.checkRc(c.sqlite3_deserialize(db.pointer, 'main', p, bytes.byteLength, bytes.byteLength,
    c.SQLITE_DESERIALIZE_FREEONCLOSE | c.SQLITE_DESERIALIZE_RESIZEABLE));
  return db;
}

function usar(db: Nativa) {
  nativa = db;
  nativa.exec({ sql: 'PRAGMA foreign_keys = ON;' });
  repo = new Repositorio(dbWasm(nativa)); // aplica las migraciones que falten
}

async function abrirReal(soloIndexedDB = false): Promise<void> {
  if (!modo) {
    try {
      if (soloIndexedDB) throw new Error('OPFS desactivado a mano');
      pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'cuentas', initialCapacity: 8 });
      modo = 'opfs';
    } catch {
      pool = null;
      modo = 'indexeddb';
    }
  }
  if (modo === 'opfs') usar(new pool.OpfsSAHPoolDb(ARCHIVO));
  else {
    const bytes = await idb<Uint8Array>(IDB, (s) => s.get('cuentas.sqlite'));
    usar(bytes ? deserializar(bytes) : new sqlite3.oo1.DB(':memory:'));
  }
}

const cambios = () => sqlite3.capi.sqlite3_total_changes(nativa.pointer) as number;
const exportarActual = (): Uint8Array => sqlite3.capi.sqlite3_js_db_export(nativa.pointer);

async function persistir() {
  if (modo === 'indexeddb' && !demo) await idb(IDB, (s) => s.put(exportarActual(), 'cuentas.sqlite'), true);
}

// ----------------------------------------------------------- datos de ejemplo
async function modoDemo(activar: boolean) {
  if (activar === demo) return;
  nativa.close();
  if (activar) {
    demo = true;
    if (pool) { pool.unlink(DEMO); usar(new pool.OpfsSAHPoolDb(DEMO)); }
    else usar(new sqlite3.oo1.DB(':memory:'));
    crearDatosEjemplo(repo);
  } else {
    demo = false;
    if (pool) pool.unlink(DEMO);
    await abrirReal();
    repo.ponerAlDia();
  }
}

// ------------------------------------------------------- copia y restauración
/** Comprueba una copia .sqlite antes de usarla. */
function validarCopia(bytes: Uint8Array) {
  if (bytes.byteLength < 512 || new TextDecoder().decode(bytes.subarray(0, 15)) !== 'SQLite format 3') {
    throw new Error('Ese archivo no es una copia de Cuentas');
  }
  const prueba = deserializar(bytes.slice());
  try {
    const db = dbWasm(prueba);
    const integ = db.all<{ integrity_check: string }>('PRAGMA integrity_check')[0]?.integrity_check;
    if (integ !== 'ok') throw new Error('La copia está dañada');
    const v = versionDe(db);
    if (v < 1 || !db.all("SELECT 1 FROM sqlite_master WHERE name = 'movimiento'").length) {
      throw new Error('Ese archivo no es una copia de Cuentas');
    }
    if (v > VERSION_ESQUEMA) throw new Error('Esta copia es de una versión más nueva de la app. Actualízala primero.');
  } finally { prueba.close(); }
}

async function restaurar(bytes: Uint8Array) {
  validarCopia(bytes);
  if (demo) await modoDemo(false);
  if (modo === 'opfs') {
    await pool.importDb(SEGURIDAD, pool.exportFile(ARCHIVO)); // lo que había, por si acaso
    nativa.close();
    await pool.importDb(ARCHIVO, bytes);
    usar(new pool.OpfsSAHPoolDb(ARCHIVO));
  } else {
    await idb(IDB, (s) => s.put(exportarActual(), 'antes-de-restaurar'), true);
    nativa.close();
    usar(deserializar(bytes));
  }
  repo.fijarAjuste('importado_v1', repo.ajuste('importado_v1') ?? 'restaurado');
  const r = repo.ponerAlDia();
  await persistir();
  return r;
}

/** Restaura una copia JSON de la v1: la convierte a SQLite aparte y la restaura. */
async function restaurarJsonV1(texto: string): Promise<InformeImportacion> {
  const mem: Nativa = new sqlite3.oo1.DB(':memory:');
  try {
    const r = new Repositorio(dbWasm(mem));
    const informe = importarV1(r, texto);
    await restaurar(exportarDe(mem));
    return informe;
  } finally { mem.close(); }
}
const exportarDe = (db: Nativa): Uint8Array => sqlite3.capi.sqlite3_js_db_export(db.pointer);

async function borrarTodo() {
  if (demo) throw new Error('Sal de los datos de ejemplo antes de borrar tus datos');
  nativa.close();
  if (pool) {
    pool.unlink(ARCHIVO); pool.unlink(SEGURIDAD);
    usar(new pool.OpfsSAHPoolDb(ARCHIVO));
  } else {
    await idb(IDB, (s) => s.clear(), true);
    usar(new sqlite3.oo1.DB(':memory:'));
  }
  // También los datos que quedaban de la v1, para que no se vuelvan a importar.
  try { indexedDB.deleteDatabase('cuentas'); } catch { /* nada */ }
  repo.fijarAjuste('importado_v1', 'borrado');
  await persistir();
}

// ----------------------------------------------- importación desde la v1
async function estadoV1(respaldoLocalStorage: string | null): Promise<unknown> {
  try {
    const e = await idb<unknown>('cuentas', (s) => s.get('estado'));
    if (e) return e;
  } catch { /* sin IndexedDB de la v1 */ }
  return respaldoLocalStorage ? JSON.parse(respaldoLocalStorage) : null;
}

// ------------------------------------------------------------ mensajes
const METODOS_REPO = new Set([
  'categorias', 'crearMovimiento', 'cambiarMovimiento', 'editarMovimiento', 'borrarMovimiento',
  'crearRecurrente', 'cambiarRecurrente', 'borrarRecurrente', 'recurrentes', 'instanciaPendiente',
  'ponerAlDia', 'marcarCierreVisto', 'cierrePendiente', 'queDeshacer', 'deshacer',
  'historialDe', 'comprobarLibro', 'ultimos', 'movimientosMes', 'buscar', 'sugerencias',
  'resumenMes', 'historial', 'resumenAnio', 'meses', 'totalesMeses', 'coincidencias',
  'gastoPorCategoria', 'categoriasVsMedia', 'estadisticas',
  'ajuste', 'fijarAjuste', 'hoy', 'mesActual',
]);

async function iniciar(respaldoV1: string | null, soloIndexedDB: boolean, conDemo: boolean) {
  sqlite3 = await sqlite3InitModule();
  await abrirReal(soloIndexedDB);
  let importacion: InformeImportacion | null = null;
  if (repo.vacio() && !repo.ajuste('importado_v1')) {
    const e = await estadoV1(respaldoV1);
    if (e) importacion = importarV1(repo, e);
  }
  const alDia = repo.ponerAlDia();
  await persistir();
  if (conDemo) await modoDemo(true);
  return { modo, version: VERSION_ESQUEMA, sqlite: sqlite3.version.libVersion as string, importacion, alDia, demo };
}

async function atender(metodo: string, args: unknown[]): Promise<unknown> {
  switch (metodo) {
    case 'iniciar': return iniciar(args[0] as string | null, args[1] === true, args[2] === true);
    case 'exportar': return modo === 'opfs' && !demo ? pool.exportFile(ARCHIVO) : exportarActual();
    case 'restaurar': return restaurar(args[0] as Uint8Array);
    case 'restaurarJsonV1': return restaurarJsonV1(args[0] as string);
    case 'modoDemo': await modoDemo(args[0] === true); return demo;
    case 'borrarTodo': return borrarTodo();
    case 'info': return { modo, demo, version: versionDe(repo.db), sqlite: sqlite3.version.libVersion, bytes: exportarActual().byteLength };
  }
  if (!METODOS_REPO.has(metodo)) throw new Error(`Método desconocido: ${metodo}`);
  const antes = cambios();
  const r = (repo as unknown as Record<string, (...a: unknown[]) => unknown>)[metodo](...args);
  if (cambios() !== antes) await persistir();
  return r;
}

// Los mensajes se atienden de uno en uno, en orden.
let cola: Promise<unknown> = Promise.resolve();
self.onmessage = (ev: MessageEvent<{ id: number; metodo: string; args: unknown[] }>) => {
  const { id, metodo, args } = ev.data;
  cola = cola.then(async () => {
    try {
      const resultado = await atender(metodo, args);
      const transferir = resultado instanceof Uint8Array ? [resultado.buffer] : [];
      (self as unknown as Worker).postMessage({ id, ok: true, resultado }, transferir as Transferable[]);
    } catch (e) {
      (self as unknown as Worker).postMessage({ id, ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  });
};
