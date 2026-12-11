# Cuentas 2.0

La misma app de gastos e ingresos para el iPhone, con los datos en una **base de datos SQLite dentro del propio móvil**. Por fuera es casi igual que la 1.0. Por dentro está reescrita.

## Qué cambia para quien la usa

- **Los datos se pasan solos.** Al abrir la 2.0 por primera vez, trae los movimientos y recurrentes de la 1.0 y comprueba que los totales de cada mes cuadran al céntimo. Los datos de la 1.0 no se borran.
- **Balance real del mes.** La tarjeta de Inicio enseña lo ahorrado *hasta hoy*. Debajo aparece lo **previsto a fin de mes** y lo que falta por llegar (la nómina del 28, recibos programados…). Antes, la nómina contaba como cobrada desde el día 1.
- **Deshacer.** Tras guardar, editar, borrar o pausar algo, el aviso de arriba trae un botón **Deshacer**. Borrar un movimiento ya no pide confirmación.
- **Historial de cambios.** Al abrir un movimiento se ve cuándo se creó y cuántas veces se ha cambiado.
- **Copia de seguridad en un archivo `.sqlite`.** Se abre en el ordenador con DB Browser for SQLite, DBeaver o Power BI. *Restaurar una copia* acepta la nueva `.sqlite` y también las `.json` de la 1.0.
- **Comprobar mis datos** (pestaña Recurrentes → Más): reproduce el libro de cambios y confirma que todo cuadra.
- **Pausar y reanudar un recurrente** ya no rellena los meses que estuvo en pausa.

## Cómo está hecha

```
index.html          la pantalla (la de la 1.0, con pocos cambios)
src/app/app.ts      lógica de la pantalla; pide los datos al Worker
src/navegador/
  cliente.ts        los métodos del repositorio, asíncronos, hacia el Worker
  worker.ts         SQLite WASM en un Web Worker: archivo en OPFS o, si no hay, IndexedDB
  dbWasm.ts         adaptador de SQLite WASM
  prueba.html/.ts   página técnica (solo con npm run dev)
src/datos/          el núcleo, igual en el navegador y en las pruebas
  esquema.ts        migraciones: tablas STRICT, triggers y vistas de análisis
  repositorio.ts    altas, cambios, deshacer, recurrentes, cierres, consultas
  importarV1.ts     paso de los datos de la 1.0
  ejemplo.ts        datos de ejemplo
  formato.ts        fechas y céntimos
sw.plantilla.js     service worker; la compilación le añade la lista de archivos
test/               32 pruebas con node:sqlite (mismo SQL que en el iPhone)
```

Las piezas principales:

- **Importes en céntimos enteros.** Sin errores de redondeo.
- **Libro de eventos que solo admite añadir.** Guarda el estado anterior y el nuevo de cada cambio. Con él funcionan deshacer, el historial de cambios y la comprobación de integridad.
- **Migraciones numeradas** en `PRAGMA user_version`, dentro de una transacción.
- **Recurrentes y cierres de mes calculados en SQL**, más vistas con funciones de ventana (media de 12 meses por categoría).
- **Datos de ejemplo en una base aparte** (`/demo.sqlite`): nunca se mezclan con los reales.
- **Service worker nuevo**, generado en cada compilación con su propia caché. Al activarse borra la caché de la 1.0.

## Comandos (Node.js 22.18 o posterior)

```
npm install
npm test            pruebas
npm run typecheck   comprobación de tipos
npm run build       compila la app a dist/
npm run comprobar   las tres cosas (lo mismo que hace GitHub Actions)
npm run dev         servidor local en http://localhost:5173/
```

## Publicarla sin arriesgar la 1.0

### 1. Probar la beta

1. En tu repositorio `cuentas` de GitHub, pulsa **Add file → Upload files**.
2. Descomprime `cuentas-v2-beta.zip`. Arrastra la carpeta **`beta`** entera y pulsa **Commit changes**. La 1.0 no se toca.
3. En **Safari** (sin añadirla a la pantalla de inicio), abre `https://TU-USUARIO.github.io/cuentas/beta/`.
4. Safari no tiene tus datos, porque están en la app del icono. Para probar con ellos:
   1. En la 1.0, ve a **Recurrentes → Guardar copia**.
   2. En la beta, ve a **Restaurar una copia** y elige ese `.json`.
5. Prueba lo que quieras. Lo que hagas en la beta no afecta a la 1.0.

### 2. Publicar la 2.0 de verdad

1. En la 1.0, guarda una copia de seguridad, por si acaso.
2. Sube el **contenido** de la carpeta `beta` (no la carpeta) a la raíz del repositorio. Se sustituyen `index.html`, `sw.js` y `manifest.webmanifest`, y se añade la carpeta `assets`. El `app.js` antiguo ya no se usa y puedes borrarlo.
3. Abre la app desde el icono, con internet. Si sigue saliendo la 1.0, ciérrala del todo y vuelve a abrirla. Verás el aviso *Datos traídos de la versión anterior*.
4. Cuando todo esté bien, puedes borrar la carpeta `beta` del repositorio.

Quien tenga la app instalada (también en Android) recibe la 2.0 la próxima vez que la abra con conexión, y sus datos se traen solos.

## Lo que se ha comprobado

- **32 pruebas automáticas:** esquema, migraciones, restricciones, libro de eventos, deshacer, recurrentes, cambio de mes, balance, vistas, búsqueda, importación de la 1.0 con datos erróneos y datos de ejemplo.
- **Volumen:** 10 años con 150 movimientos al mes (18.000) ocupan unos 13 MB, contando el libro de eventos. Las consultas tardan menos de 25 ms.
- **Prueba completa en Chromium a tamaño de iPhone:**
  - Se meten datos con la pantalla de la 1.0 y se abre la 2.0 en el mismo origen. Importa todo y los totales coinciden.
  - Funcionan el resumen de cierre, el alta y el deshacer desde el aviso, el historial de cambios y el buscador.
  - Al entrar y salir de los datos de ejemplo, los datos reales quedan intactos.
  - La copia `.sqlite` se descarga, se abre con SQLite normal y se restaura. Al recargar, nada se importa dos veces.
  - Sin errores en la consola.
- **Falta probarla en Safari del iPhone.** Ese es el objetivo de la beta.
