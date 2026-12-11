// Adaptador de pruebas: el mismo motor SQLite, desde Node (node:sqlite).
import { DatabaseSync } from 'node:sqlite';
import type { Db, Valor } from '../src/datos/db.ts';

export function dbNode(ruta = ':memory:'): Db & { cerrar(): void; nativa: DatabaseSync } {
  const d = new DatabaseSync(ruta);
  return {
    nativa: d,
    exec: (sql) => d.exec(sql),
    run: (sql, params: Valor[] = []) => { d.prepare(sql).run(...params); },
    all: <T>(sql: string, params: Valor[] = []) => d.prepare(sql).all(...params).map((r) => ({ ...r })) as T[],
    cerrar: () => d.close(),
  };
}

/** Reloj que se puede mover a mano. */
export function relojFijo(iso: string) {
  let ahora = new Date(iso);
  const reloj = () => new Date(ahora);
  reloj.ir = (nuevo: string) => { ahora = new Date(nuevo); };
  return reloj;
}

/** UUID deterministas para que las pruebas sean repetibles. */
export function uuids() { let n = 0; return () => `id-${String(++n).padStart(5, '0')}`; }
