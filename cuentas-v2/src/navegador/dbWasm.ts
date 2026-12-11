// Adaptador de la interfaz Db para SQLite WASM (API oo1). Se usa solo dentro
// del Web Worker.
import type { Db, Valor } from '../datos/db.ts';

// Tipos mínimos de la API oo1 que usamos (el paquete trae los completos).
export interface Oo1Db {
  exec(opts: { sql: string; bind?: Valor[]; rowMode?: 'object'; returnValue?: 'resultRows' }): unknown;
  close(): void;
  pointer?: unknown;
}

export function dbWasm(db: Oo1Db): Db {
  return {
    exec: (sql) => { db.exec({ sql }); },
    run: (sql, params = []) => { db.exec({ sql, bind: params.length ? params : undefined }); },
    all: <T>(sql: string, params: Valor[] = []) =>
      db.exec({ sql, bind: params.length ? params : undefined, rowMode: 'object', returnValue: 'resultRows' }) as T[],
  };
}
