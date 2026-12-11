// Interfaz mínima de base de datos. La implementan el navegador (SQLite WASM en
// un Web Worker) y las pruebas (node:sqlite), así que toda la lógica de la app
// es la misma en los dos sitios. Es síncrona: dentro del Worker no bloquea la
// pantalla.

export type Valor = string | number | null;

export interface Db {
  /** Ejecuta uno o varios comandos sin parámetros. */
  exec(sql: string): void;
  /** Ejecuta un comando con parámetros posicionales (?). */
  run(sql: string, params?: Valor[]): void;
  /** Devuelve todas las filas como objetos. */
  all<T = Record<string, Valor>>(sql: string, params?: Valor[]): T[];
}

export function una<T>(db: Db, sql: string, params: Valor[] = []): T | undefined {
  return db.all<T>(sql, params)[0];
}

/**
 * Transacción: o se guarda todo o no se guarda nada. Admite anidarse: la
 * transacción interna se une a la externa.
 */
const abiertas = new WeakSet<Db>();
export function tx<T>(db: Db, fn: () => T): T {
  if (abiertas.has(db)) return fn();
  db.exec('BEGIN IMMEDIATE');
  abiertas.add(db);
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    abiertas.delete(db);
  }
}
