# Cuentas — guía de instalación

App para el iPhone que lleva tus gastos e ingresos mes a mes. Al empezar cada mes, cierra el anterior con su balance y arranca solo con los movimientos que se repiten.

**Tus datos se guardan solo en tu iPhone.** GitHub únicamente sirve para publicar la app (el código); tus movimientos nunca se suben a ningún sitio. Por eso la instalación es sencilla: no hay claves, ni contraseñas, ni Python.

---

## Antes de empezar

**Lo que necesitas:**
- La cuenta de GitHub que ya creaste para la app de la calefacción.
- Un ordenador para subir los archivos.
- Tu iPhone con Safari.
- Unos 10 minutos.

## Paso 1 · Descomprimir el zip

1. Descarga `cuentas.zip` y descomprímelo.
   - **Windows:** clic derecho sobre el zip → *Extraer todo* → *Extraer*.
   - **Mac:** doble clic sobre el zip.
2. Se crea una carpeta `cuentas` con estos archivos: `index.html`, `app.js`, `sw.js`, `manifest.webmanifest`, `README.md` y la carpeta `icons`.

## Paso 2 · Crear el repositorio en GitHub

1. Entra en **https://github.com** con tu cuenta.
2. Arriba a la derecha, pulsa **+** → **New repository**.
3. Rellénalo así:
   - *Repository name:* `cuentas`
   - Marca **Public**. Es necesario para publicar la app gratis. Tranquilo: dentro solo va el código, nunca tus datos.
   - **No** marques *Add a README file*.
4. Pulsa **Create repository**.

## Paso 3 · Subir los archivos

1. En la página del repositorio recién creado, pulsa el enlace **uploading an existing file**.
2. Abre la carpeta `cuentas` en tu ordenador, **selecciona todo lo que hay dentro** (Ctrl+A en Windows, Cmd+A en Mac) y arrástralo a la ventana del navegador. Arrastra el contenido de la carpeta, no la carpeta en sí.
3. Espera a que suban todos y pulsa **Commit changes**.
4. **Compruébalo:** en la página del repositorio deben verse `icons`, `index.html`, `app.js`, `sw.js`, `manifest.webmanifest` y `README.md`. Si falta la carpeta `icons`, repite la subida arrastrando solo esa carpeta.

## Paso 4 · Publicar la app

1. En el repositorio, pestaña **Settings** (la del engranaje, arriba).
2. Menú de la izquierda: **Pages**.
3. En *Build and deployment*:
   - *Source:* **Deploy from a branch**
   - *Branch:* **main** y, al lado, la carpeta **/ (root)** → **Save**.
4. Espera uno o dos minutos y recarga la página. Arriba aparecerá *Your site is live at…* con la dirección de tu app:

   **`https://TU-USUARIO.github.io/cuentas/`**

## Paso 5 · Instalarla en el iPhone

1. En el iPhone, abre **Safari** (tiene que ser Safari, no Chrome) y escribe la dirección del paso anterior.
2. Pulsa el botón **Compartir** (el cuadrado con la flecha hacia arriba) → **Añadir a pantalla de inicio** → **Añadir**.
3. Cierra Safari y abre **Cuentas** desde el icono nuevo. Se abre a pantalla completa, como una app.

**Ya está.** Si quieres verla con datos antes de empezar, ve a **Recurrentes → Probar con datos de ejemplo**. Tus datos reales se guardan aparte; para volver a ellos, pulsa el mismo botón (*Salir de los datos de ejemplo*).

> **Importante:** usa siempre la app desde el icono de la pantalla de inicio, no desde Safari. Para el iPhone son dos sitios distintos, y lo que apuntes en uno no aparece en el otro.

---

## Cómo se usa

**Apuntar un gasto o un ingreso**
1. En **Inicio**, pulsa **Nuevo gasto** (rojo) o **Nuevo ingreso** (verde).
2. Escribe la **cantidad** y el **concepto** (por ejemplo "Mercadona"). Si ya lo has usado antes, aparece como sugerencia: al tocarla se rellenan solos la categoría y el último importe.
3. Elige la **categoría** con un toque. La fecha viene puesta en hoy, pero puedes cambiarla.
4. Si se repite cada mes (nómina, hipoteca, luz, gimnasio…), activa **"Se repite todos los meses"**.
5. Pulsa **Guardar**.

**Gastos e ingresos recurrentes**
- Se añaden solos cada mes, en el mismo día del mes en que los creaste. Si ese día todavía no ha llegado, aparecen como *Programado*.
- En la pestaña **Recurrentes** ves todos los recurrentes y cuánto suman al mes. Toca uno para cambiar su cantidad, nombre o día; el cambio se aplica a este mes y a los siguientes. Desliza a la izquierda para **pausarlo** (deja de añadirse hasta que lo reanudes) o **borrarlo**.
- Si cambias o borras un recurrente desde la lista de movimientos, solo afecta a ese mes.

**Editar o borrar un movimiento**
- Tócalo para editarlo.
- Deslízalo a la izquierda para borrarlo. Te pedirá confirmación.

**Cambio de mes**
El primer día que abras la app en un mes nuevo, verás el **resumen del mes que termina**: ingresos, gastos y lo ahorrado (o lo que has gastado de más). El balance queda guardado en el Historial, y el mes nuevo empieza solo con tus recurrentes.

**Consultar meses anteriores**
En **Historial** tienes:
- el gráfico de los últimos 12 meses (toca una barra para abrir ese mes);
- el resumen del año;
- la lista de todos los meses con su balance;
- el botón **Ir a un mes** para elegir mes y año;
- un **buscador**: escribe un mes ("marzo") o un concepto ("gasolina") y te muestra los meses en los que aparece.

Al abrir un mes ves su balance, el gráfico de gastos por categoría y todos los movimientos por día. Con las flechas pasas al mes anterior o al siguiente.

## Copia de seguridad (muy recomendable)

Como tus datos solo están en el iPhone, si lo pierdes o cambias de móvil, se pierden con él. Para evitarlo:

1. **Recurrentes → Guardar copia.**
2. Se abre el menú de compartir del iPhone: elige **Guardar en Archivos** → por ejemplo, **iCloud Drive** → **Guardar**.

Hazlo de vez en cuando; la app te lo recuerda en Inicio si pasa más de un mes sin copia.

**Para recuperar los datos** (en un iPhone nuevo, o si algo sale mal): instala la app como en el paso 5 → **Recurrentes → Restaurar una copia** → elige el archivo `cuentas-copia-….json`.

**Cuidado:** si **borras el icono** de la app de la pantalla de inicio, el iPhone borra también sus datos. Haz una copia antes si alguna vez vas a quitarla.

## Actualizar a una versión nueva

Cuando te pase una versión nueva:
1. En tu repositorio `cuentas`, pulsa **Add file → Upload files**.
2. Arrastra los archivos nuevos (normalmente `index.html` y `app.js`) y pulsa **Commit changes**. GitHub sustituye los antiguos.
3. Espera un par de minutos, cierra la app del todo en el iPhone y vuelve a abrirla. En **Recurrentes**, abajo del todo, verás el número de versión.

Tus datos no se tocan al actualizar, porque están en el iPhone y no en GitHub.

## Si algo falla

| Lo que ves | Qué hacer |
|---|---|
| La dirección da error 404 | Pages aún no está activo: revisa el paso 4 y espera unos minutos. |
| La app sale sin iconos o sin estilo | Necesita internet la primera vez que se abre. Ábrela con conexión; después funciona también sin ella. |
| No aparecen mis datos | Comprueba que la abres desde el icono y no desde Safari, y que no estás en **datos de ejemplo** (en Inicio pondría *Cuentas · ejemplo*). |
| Tras actualizar sigue la versión antigua | Cierra la app del todo (desliza hacia arriba en la lista de apps abiertas) y ábrela otra vez. |
| "Ese archivo no es una copia de Cuentas" | Elige el archivo `cuentas-copia-AAAA-MM-DD.json` que guardaste con *Guardar copia*. |

Si sale cualquier otra cosa, mándame una captura y lo vemos.
