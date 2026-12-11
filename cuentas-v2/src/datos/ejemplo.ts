import { aCentimos, sumarMes, ultimoDia } from './formato.ts';
import type { Repositorio } from './repositorio.ts';

// Datos de ejemplo para probar la app (los mismos que en la v1). Siempre salen
// iguales: el generador aleatorio tiene semilla fija.
export function crearDatosEjemplo(repo: Repositorio): void {
  let s = 11;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pad = (n: number) => String(n).padStart(2, '0');
  const act = repo.mesActual(), ini = sumarMes(act, -8), hoy = Number(repo.hoy().slice(8));
  const recs: ['gasto' | 'ingreso', string, number, string, number][] = [
    ['ingreso', 'Nómina', 1850, 'nomina', 28], ['gasto', 'Hipoteca', 520, 'casa', 1], ['gasto', 'Luz', 58, 'suministros', 8],
    ['gasto', 'Internet y móvil', 45, 'suministros', 12], ['gasto', 'Gimnasio', 32, 'deporte', 3],
    ['gasto', 'Netflix', 13.99, 'suscripciones', 15], ['gasto', 'Seguro coche', 41, 'transporte', 5]];
  const sueltos: [string, string, number, number][] = [
    ['Mercadona', 'comida', 25, 90], ['Gasolina', 'transporte', 40, 70], ['Cena fuera', 'restaurantes', 25, 60],
    ['Amazon', 'compras', 10, 80], ['Cine', 'ocio', 12, 20], ['Farmacia', 'salud', 6, 25], ['Lidl', 'comida', 15, 45]];

  repo.agrupar('importacion', () => {
    for (const [tipo, nombre, euros, categoria_id, dia] of recs) {
      repo.crearRecurrente({ tipo, nombre, importe_cent: aCentimos(euros), categoria_id, dia, desde: ini }, { origen: 'importacion' });
    }
    for (let m = ini; m <= act; m = sumarMes(m, 1)) {
      const ult = m === act ? hoy : ultimoDia(m);
      for (let i = 0; i < 16; i++) {
        const [nombre, categoria_id, min, max] = sueltos[Math.floor(rnd() * sueltos.length)];
        repo.crearMovimiento({ tipo: 'gasto', nombre, categoria_id, importe_cent: aCentimos(min + rnd() * (max - min)), fecha: `${m}-${pad(1 + Math.floor(rnd() * ult))}` }, { origen: 'importacion' });
      }
      if (rnd() < 0.35) {
        repo.crearMovimiento({ tipo: 'ingreso', nombre: 'Venta Wallapop', categoria_id: 'ventas', importe_cent: aCentimos(Math.round(20 + rnd() * 80)), fecha: `${m}-${pad(1 + Math.floor(rnd() * ult))}` }, { origen: 'importacion' });
      }
    }
  });
  repo.ponerAlDia();
  repo.db.run('UPDATE cierre_mes SET visto = 1');
}
