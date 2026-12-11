import { tx } from './db.ts';
import { aCentimos, esDia, esMes } from './formato.ts';
import { ErrorDatos, type Repositorio, type Tipo } from './repositorio.ts';

// Pasa los datos de la v1 (el objeto que guardaba en IndexedDB con la clave
// 'estado', o el archivo cuentas-copia-AAAA-MM-DD.json) a la base SQLite.
//
// Forma de la v1:
//   { v: 1, movs: [{ id, tipo, nombre, cantidad, cat, fecha, rec? }],
//     recs: [{ id, tipo, nombre, cantidad, cat, dia, desde, activo }],
//     generados: { 'idRec|AAAA-MM': true }, cierres: { 'AAAA-MM': { cerrado, visto, ... } },
//     ultimaCopia }
//
// Todo va en una transacción: si algo no cuadra, no se importa nada y la v1
// sigue intacta.

interface MovV1 { id?: unknown; tipo?: unknown; nombre?: unknown; cantidad?: unknown; cat?: unknown; fecha?: unknown; rec?: unknown }
interface RecV1 { id?: unknown; tipo?: unknown; nombre?: unknown; cantidad?: unknown; cat?: unknown; dia?: unknown; desde?: unknown; activo?: unknown }
interface EstadoV1 { movs: MovV1[]; recs?: RecV1[]; generados?: Record<string, unknown>; cierres?: Record<string, { cerrado?: string; visto?: boolean }>; ultimaCopia?: string | null }

export interface InformeImportacion {
  movimientos: number;
  recurrentes: number;
  cierres: number;
  /** Datos de la v1 que se han corregido o descartado, explicados. */
  avisos: string[];
  /** Totales por mes, en céntimos, que se han comprobado contra la v1. */
  mesesComprobados: number;
}

const OTROS: Record<Tipo, string> = { gasto: 'otros_g', ingreso: 'otros_i' };

/** Localiza el estado de la v1 dentro de lo que venga (objeto o texto JSON). */
export function leerEstadoV1(entrada: unknown): EstadoV1 {
  let o: unknown = entrada;
  if (typeof o === 'string') {
    try { o = JSON.parse(o); } catch { throw new ErrorDatos('Ese archivo no es una copia de Cuentas'); }
  }
  for (const k of [null, 'estado', 'datos', 'data']) {
    const c = (k ? (o as Record<string, unknown>)?.[k] : o) as EstadoV1 | undefined;
    if (c && Array.isArray(c.movs)) return c;
  }
  throw new ErrorDatos('Ese archivo no es una copia de Cuentas');
}

export function importarV1(repo: Repositorio, entrada: unknown, opciones: { forzar?: boolean } = {}): InformeImportacion {
  const e = leerEstadoV1(entrada);
  if (!repo.vacio() && !opciones.forzar) {
    throw new ErrorDatos('Ya hay datos en la versión nueva. La importación solo se hace una vez.');
  }
  const avisos: string[] = [];
  const cats = new Map(repo.categorias().map((c) => [c.id, c.tipo]));
  const categoria = (tipo: Tipo, cat: unknown, quien: string) => {
    if (typeof cat === 'string' && cats.get(cat) === tipo) return cat;
    avisos.push(`${quien}: categoría «${String(cat)}» desconocida, pasa a «Otros»`);
    return OTROS[tipo];
  };
  const tipoDe = (t: unknown): Tipo | null => (t === 'gasto' || t === 'ingreso' ? t : null);
  const nombreDe = (n: unknown) => (typeof n === 'string' && n.trim() ? n.trim() : 'Sin concepto');

  // Totales esperados por mes, calculados directamente desde la v1.
  const esperado = new Map<string, { ing: number; gas: number; n: number }>();

  return tx(repo.db, () => {
    // 1. Recurrentes (sin generar movimientos: los de la v1 ya están en movs)
    const recIds = new Set<string>();
    for (const [i, r] of (e.recs ?? []).entries()) {
      const quien = `Recurrente ${i + 1} (${nombreDe(r.nombre)})`;
      const tipo = tipoDe(r.tipo);
      if (!tipo) { avisos.push(`${quien}: tipo no válido, se descarta`); continue; }
      let cent: number;
      try { cent = aCentimos(r.cantidad as number); } catch { cent = 0; }
      if (cent <= 0) { avisos.push(`${quien}: importe no válido, se descarta`); continue; }
      const dia = Math.min(31, Math.max(1, Math.round(Number(r.dia) || 1)));
      const desde = esMes(r.desde) ? r.desde : repo.mesActual();
      if (!esMes(r.desde)) avisos.push(`${quien}: mes de inicio no válido, empieza este mes`);
      const id = typeof r.id === 'string' && r.id && !recIds.has(r.id) ? r.id : undefined;
      const creado = repo.crearRecurrente(
        { tipo, nombre: nombreDe(r.nombre), importe_cent: cent, categoria_id: categoria(tipo, r.cat, quien), dia, desde, activo: r.activo === false ? 0 : 1 },
        { id, origen: 'importacion', generar: false },
      );
      recIds.add(creado.id);
    }

    // 2. Qué meses ya había generado cada recurrente
    for (const k of Object.keys(e.generados ?? {})) {
      const [rid, mes] = k.split('|');
      if (recIds.has(rid) && esMes(mes)) {
        repo.db.run('INSERT OR IGNORE INTO recurrente_generado (recurrente_id, mes) VALUES (?, ?)', [rid, mes]);
      }
    }

    // 3. Movimientos
    const movIds = new Set<string>();
    let movimientos = 0;
    for (const [i, m] of e.movs.entries()) {
      const quien = `Movimiento ${i + 1} (${nombreDe(m.nombre)}, ${String(m.fecha)})`;
      const tipo = tipoDe(m.tipo);
      if (!tipo) { avisos.push(`${quien}: tipo no válido, se descarta`); continue; }
      if (!esDia(m.fecha)) { avisos.push(`${quien}: fecha no válida, se descarta`); continue; }
      let cent: number;
      try { cent = aCentimos(m.cantidad as number); } catch { cent = 0; }
      if (cent <= 0) { avisos.push(`${quien}: importe no válido, se descarta`); continue; }
      const rec = typeof m.rec === 'string' && recIds.has(m.rec) ? m.rec : null;
      if (m.rec && !rec) avisos.push(`${quien}: su recurrente ya no existe, queda como movimiento normal`);
      const id = typeof m.id === 'string' && m.id && !movIds.has(m.id) ? m.id : undefined;
      const creado = repo.crearMovimiento(
        { tipo, nombre: nombreDe(m.nombre), importe_cent: cent, categoria_id: categoria(tipo, m.cat, quien), fecha: m.fecha },
        { id, recurrente_id: rec, origen: 'importacion' },
      );
      movIds.add(creado.id);
      movimientos++;
      const t = esperado.get(m.fecha.slice(0, 7)) ?? { ing: 0, gas: 0, n: 0 };
      if (tipo === 'ingreso') t.ing += cent; else t.gas += cent;
      t.n++;
      esperado.set(m.fecha.slice(0, 7), t);
    }

    // 4. Meses cerrados (solo los que tienen movimientos, como en la v1)
    let cierres = 0;
    for (const [mes, c] of Object.entries(e.cierres ?? {})) {
      if (!esMes(mes) || !esperado.has(mes)) continue;
      repo.db.run('INSERT OR IGNORE INTO cierre_mes (mes, cerrado_en, visto) VALUES (?, ?, ?)',
        [mes, typeof c?.cerrado === 'string' ? c.cerrado : new Date(0).toISOString(), c?.visto === false ? 0 : 1]);
      cierres++;
    }
    if (e.ultimaCopia) repo.fijarAjuste('ultima_copia', String(e.ultimaCopia));
    repo.fijarAjuste('importado_v1', new Date().toISOString());

    // 5. Comprobación: los totales de cada mes tienen que cuadrar al céntimo.
    const reales = new Map(repo.db.all<{ mes: string; ingresos_cent: number; gastos_cent: number; n: number }>(
      'SELECT mes, ingresos_cent, gastos_cent, n FROM v_totales_mes').map((r) => [r.mes, r]));
    for (const [mes, t] of esperado) {
      const r = reales.get(mes);
      if (!r || r.ingresos_cent !== t.ing || r.gastos_cent !== t.gas || r.n !== t.n) {
        throw new ErrorDatos(`Los totales de ${mes} no cuadran tras importar. No se ha importado nada.`);
      }
    }
    if (reales.size !== esperado.size) throw new ErrorDatos('Hay meses de más tras importar. No se ha importado nada.');
    const libro = repo.comprobarLibro();
    if (!libro.ok) throw new ErrorDatos('El libro de eventos no cuadra tras importar. No se ha importado nada.');

    return { movimientos, recurrentes: recIds.size, cierres, avisos, mesesComprobados: esperado.size };
  });
}
