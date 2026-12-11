import { abrirCuentas } from './cliente.ts';
import { euros } from '../datos/formato.ts';

const salida = document.getElementById('salida')!;
const log = (...l: unknown[]) => { salida.textContent += '\n' + l.map((x) => (typeof x === 'string' ? x : JSON.stringify(x, null, 1))).join(' '); };

const t0 = performance.now();
const { cuentas, arranque } = await abrirCuentas({ soloIndexedDB: new URLSearchParams(location.search).has('indexeddb') });
(window as unknown as { cuentas: unknown }).cuentas = cuentas; // para las pruebas automáticas
salida.textContent = `Abierta en ${(performance.now() - t0).toFixed(0)} ms`;
log('Arranque:', arranque);

async function pintar() {
  const mes = await cuentas.mesActual();
  const r = await cuentas.resumenMes(mes);
  log(`Mes ${mes}: ingresos ${euros(r.ingresos_cent)}, gastos ${euros(r.gastos_cent)}, hasta hoy ${euros(r.hasta_hoy.ahorro_cent)}`);
  log('Libro de eventos:', await cuentas.comprobarLibro(), 'Info:', await cuentas.info());
  (window as unknown as { listo: boolean }).listo = true;
}
document.getElementById('alta')!.onclick = async () => {
  const m = await cuentas.crearMovimiento({ tipo: 'gasto', nombre: 'Prueba', importe_cent: 1234, categoria_id: 'otros_g', fecha: await cuentas.hoy() });
  log('Creado', m.id); await pintar();
};
document.getElementById('deshacer')!.onclick = async () => { log('Deshecho:', await cuentas.deshacer()); await pintar(); };
document.getElementById('copia')!.onclick = async () => {
  const bytes = await cuentas.exportar();
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/vnd.sqlite3' })),
    download: `cuentas-copia-${await cuentas.hoy()}.sqlite`,
  });
  a.click();
};
await pintar();
