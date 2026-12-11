// Lo que usa la pantalla: un objeto con los mismos métodos que el Repositorio,
// pero asíncronos, que hablan con el Worker.
import type { Repositorio } from '../datos/repositorio.ts';
import type { InformeImportacion } from '../datos/importarV1.ts';

type Asincrono<T> = { [K in keyof T]: T[K] extends (...a: infer A) => infer R ? (...a: A) => Promise<Awaited<R>> : never };
type MetodosRepo = Pick<Repositorio,
  'categorias' | 'crearMovimiento' | 'cambiarMovimiento' | 'editarMovimiento' | 'borrarMovimiento' |
  'crearRecurrente' | 'cambiarRecurrente' | 'borrarRecurrente' | 'recurrentes' | 'instanciaPendiente' |
  'ponerAlDia' | 'marcarCierreVisto' | 'cierrePendiente' | 'queDeshacer' | 'deshacer' |
  'historialDe' | 'comprobarLibro' | 'ultimos' | 'movimientosMes' | 'buscar' | 'sugerencias' |
  'resumenMes' | 'historial' | 'resumenAnio' | 'meses' | 'totalesMeses' | 'coincidencias' |
  'gastoPorCategoria' | 'categoriasVsMedia' | 'estadisticas' |
  'ajuste' | 'fijarAjuste' | 'hoy' | 'mesActual'>;

export interface Arranque {
  modo: 'opfs' | 'indexeddb';
  version: number;
  sqlite: string;
  persistente: boolean;
  demo: boolean;
  importacion: InformeImportacion | null;
  alDia: { generados: number; mesCerrado: string | null };
}

export type Cuentas = Asincrono<MetodosRepo> & {
  /** Copia de seguridad: el archivo .sqlite completo. */
  exportar(): Promise<Uint8Array>;
  /** Restaura una copia .sqlite (comprueba que es válida antes). */
  restaurar(bytes: Uint8Array): Promise<{ generados: number; mesCerrado: string | null }>;
  /** Restaura una copia JSON de la v1 (sustituye los datos actuales). */
  restaurarJsonV1(json: string): Promise<InformeImportacion>;
  /** Entra o sale de los datos de ejemplo (van en una base aparte). */
  modoDemo(activar: boolean): Promise<boolean>;
  borrarTodo(): Promise<void>;
  info(): Promise<{ modo: string; demo: boolean; version: number; sqlite: string; bytes: number }>;
};

export async function abrirCuentas(opciones: { soloIndexedDB?: boolean; demo?: boolean } = {}): Promise<{ cuentas: Cuentas; arranque: Arranque }> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  let n = 0;
  const pendientes = new Map<number, { ok: (v: unknown) => void; ko: (e: Error) => void }>();
  worker.onmessage = (ev: MessageEvent<{ id: number; ok: boolean; resultado?: unknown; error?: string }>) => {
    const p = pendientes.get(ev.data.id);
    if (!p) return;
    pendientes.delete(ev.data.id);
    if (ev.data.ok) p.ok(ev.data.resultado); else p.ko(new Error(ev.data.error));
  };
  const llamar = (metodo: string, args: unknown[]) => new Promise((ok, ko) => {
    const id = ++n;
    pendientes.set(id, { ok, ko });
    worker.postMessage({ id, metodo, args });
  });
  const cuentas = new Proxy({}, {
    // 'then' no es un método: si no, `await cuentas` pensaría que es una promesa.
    get: (_, metodo) => (typeof metodo !== 'string' || metodo === 'then' ? undefined
      : (...args: unknown[]) => llamar(metodo, args)),
  }) as Cuentas;

  // Pide al navegador que no borre los datos aunque falte espacio.
  let persistente = false;
  try { persistente = (await navigator.storage?.persist?.()) ?? false; } catch { /* sin soporte */ }

  // La v1 guardaba una copia en localStorage si IndexedDB fallaba; el Worker no
  // puede leer localStorage, así que se lo pasamos.
  let respaldoV1: string | null = null;
  try { respaldoV1 = localStorage.getItem('cuentas.estado'); } catch { /* sin localStorage */ }

  const inicio = await llamar('iniciar', [respaldoV1, opciones.soloIndexedDB === true, opciones.demo === true]) as Omit<Arranque, 'persistente'>;
  return { cuentas, arranque: { ...inicio, persistente } };
}
