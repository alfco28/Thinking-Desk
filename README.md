# Thinking Desk · Graph Notes App

Aplicación web estática (HTML/CSS/JS puro, sin paso de build) para navegar por una
carpeta de notas Markdown con un explorador de archivos, pestañas, el vecindario
dirigido de la nota activa y una vista de grafo con disposición por fuerzas
(force-directed layout). Todo se ejecuta en el
navegador: no hay backend ni servidor intermedio, así que se puede publicar tal
cual en GitHub Pages.

## Documentación del proyecto

- Este README es la guía de uso y de publicación.
- La [documentación técnica](docs/technical.md) describe la arquitectura, los
  módulos, las fuentes, el almacenamiento, la internacionalización, el tema visual,
  las versiones y las comprobaciones.

**Regla de mantenimiento:** en cada cambio versionado se contrasta la documentación
con el código y se revisan este README y la guía técnica. El README se actualiza
cuando cambia el uso o la interfaz; la guía técnica registra el contenido afectado
y su versión documentada. Los cambios se hacen en el mismo commit, no se posponen.
El código de `main` es la fuente de verdad si algún texto queda desactualizado.

## Fuentes de notas

El botón de engranaje de la esquina inferior izquierda de la barra lateral abre el
modal de fuente y ajustes, con un tamaño constante que no depende del panel visible.
Su navegación ofrece cinco opciones directas: **Origen de las notas**,
**Apariencia e idioma**, **Explorador**, **Pestañas** y **Restablecer configuración**.
No muestra texto introductorio; la cruz y el título **Ajustes** están juntos en la
cabecera. El marco deja 18 px de separación uniforme en los cuatro lados
(14 px en móvil), sin el antiguo espacio adicional a la derecha.
El contenido se desplaza de forma independiente dentro del marco, que conserva las
mismas dimensiones al cambiar de opción. En **Origen de las notas**, el selector de
fuente ofrece Carpeta, GitLab y GitHub, y muestra solo el formulario correspondiente;
cambiar de opción no activa la fuente hasta pulsar el botón de conexión.
La app admite tres fuentes:

- **Carpeta local**: abre cualquier carpeta del ordenador, al estilo VS Code.
  - En Chrome/Edge usa la File System Access API: la carpeta se recuerda entre
    sesiones (manejador o handle guardado en IndexedDB, solo con permiso).
  - En el resto de navegadores (incluido Safari) usa el selector de carpeta estándar
    (`<input webkitdirectory>`): hay que volver a elegirla al recargar la página.
  - La carpeta elegida **es** la raíz: el explorador no puede subir de ahí.
  - Es de solo lectura: la primera fase de edición no escribe en carpetas locales.
  - Un guardián rechaza las peticiones http(s) realizadas con `fetch` y las imágenes
    externas de las notas se bloquean. Las notas se leen directamente del dispositivo
    y la app no tiene ningún servidor propio al que enviarlas.
- **Repositorio de GitHub**: público o privado.
  - El árbol se consulta mediante `api.github.com`, con sus límites de peticiones.
  - Sin token, el contenido de los repositorios públicos se lee desde
    `raw.githubusercontent.com`.
  - En uno privado, el contenido se lee mediante la API con un PAT fine-grained con
    `contents: read`. Para editar hace falta `contents: read and write`. El token solo
    se guarda en el localStorage de este navegador y solo se envía a `api.github.com`.
  - La edición crea un commit por guardado explícito en la rama configurada. Sin token
    no aparece la acción de editar; con un token de solo lectura, GitHub rechaza el guardado.
  - También se puede fijar por URL:
    `?source=github&owner=…&repo=…&branch=…&root=notes`.
- **Proyecto de GitLab**: cualquier instancia (gitlab.com o self-hosted), público o
  privado. Es de solo lectura en esta fase.
  - Se lee con la API v4 (`/api/v4`): árbol paginado (`repository/tree`) y archivos
    en crudo por `repository/files/:path/raw`.
  - Los proyectos privados usan un PAT con permiso `read_api`, enviado solo como
    cabecera `PRIVATE-TOKEN` al host de la instancia. El token se guarda únicamente
    en el localStorage del navegador.
  - También se puede fijar por URL:
    `?source=gitlab&host=gitlab.com&project=owner%2Frepo&branch=…&root=notes`.

En todos los casos las rutas internas son relativas a la raíz de la fuente: la
carpeta elegida o la carpeta de notas dentro del repositorio.

## Interfaz y vistas

- **Barra lateral**: la cabecera contiene el botón para mostrarla u ocultarla y el
  título. Debajo hay un selector horizontal entre **Explorador** y **Vecindario**;
  el explorador es el modo inicial y la elección solo dura la sesión de la página.
  Sobre cada vista están su raíz o nota activa y el botón de recarga correspondiente.
  El pie con el botón de fuente y ajustes queda fuera de ambos paneles y se ve en
  los dos modos. A la derecha muestra discretamente la versión actual, generada
  desde `TD.version`. En escritorio se puede cambiar la anchura arrastrando el borde
  derecho; un doble clic restaura los 250 px.
- **Explorador**: árbol de archivos con carpetas plegables, líneas de árbol y tamaños
  acumulados. Las carpetas no llevan flecha: solo su icono abierto o cerrado indica
  el estado y las filas ganan espacio a la izquierda. Una guía en L llega a cada
  hijo dentro de la propia indentación, sin añadir otra columna. Solo los archivos
  `.md` se abren desde el árbol. Los ajustes permiten mostrar u ocultar tamaños y
  extensiones, cambiar el orden (carpetas primero, mixto, archivos primero,
  extensión o tamaño) y mostrar u ocultar los dotfiles, incluido su contenido.
  Los tamaños, las extensiones y los archivos ocultos están desactivados por
  defecto.
  Al ocultar las extensiones, también dejan de verse en los títulos de las pestañas
  y en el nombre de la nota activa del vecindario.
- **Vecindario de la nota activa**: vista lateral siempre dirigida que reutiliza el
  renderizador D3 del grafo. Parte de la nota de la pestaña activa, no de la última
  nota abierta, e incluye su vecindario cerrado (closed neighbourhood): la propia
  nota, sus vecinos entrantes (in-neighbours) y salientes (out-neighbours) inmediatos
  y todos los arcos dirigidos (directed edges) inducidos entre esos nodos, incluidos
  los arcos entre vecinos, los recíprocos y los autoenlaces (self-loops). Si no hay
  una nota activa, el modo permanece seleccionado y muestra una explicación. Al
  pulsar un nodo se abre o activa esa nota y el vecindario pasa a seguirla.
- El vecindario lateral es independiente de la preferencia dirigido/no dirigido del
  grafo completo y usa su propio marcador de 6 × 6. Cambiar de nota o entre explorador
  y vecindario reutiliza los nodos cargados y sus posiciones mediante una caché por
  fuente, sin volver a leer todas las notas; el botón de recarga sí omite esa caché y
  cambiar de fuente la invalida. Si la nota activa ya no existe en la fuente, se muestra
  un aviso. Las interacciones son las del grafo: clic, doble clic, arrastre, pan, zoom
  y resaltado al pasar el cursor.
- **Búsqueda global**: Cmd/Ctrl+K la abre y un segundo Cmd/Ctrl+K o Esc la cierra;
  en móvil también se abre con la lupa de la barra de pestañas. Busca en rutas y
  contenido, muestra notas relacionadas a un salto (hop) y ordena por proximidad a la
  nota abierta, grado (degree) y nombre. Enter abre el primer resultado directo y las
  coincidencias se resaltan en la nota. El resaltado se retira al pulsar fuera de las
  marcas o al abrir otro resultado.
- **Búsqueda dentro de la nota**: Cmd/Ctrl+F abre un buscador en la nota activa;
  también está en el menú de tres puntos. Muestra el contador de coincidencias,
  Enter y Mayús+Enter recorren los resultados y Esc cierra y limpia las marcas.
  Funciona en las vistas renderizada y de texto plano. La búsqueda recorre nodos de
  texto: una coincidencia que atraviese varios elementos en línea puede no detectarse.
- **Pestañas**: el botón `+` abre el grafo o el selector rápido de notas. Cmd/Ctrl+T
  intenta abrir o cerrar ese menú y enfoca la primera opción; el navegador puede reservarse
  el atajo para abrir una pestaña nativa e impedir que el evento llegue a la app.
  Se reordenan arrastrando; en táctil, con una pulsación larga de 450 ms. No se encogen: las que no
  caben enteras se ocultan y se alcanzan desde la flecha final. El botón de cerrar puede
  ir a la izquierda o a la derecha según los ajustes. El orden y las pestañas abiertas
  se guardan para restaurarlos. El interruptor de extensiones actualiza las pestañas ya
  abiertas y el menú de desbordamiento; los tooltips conservan la ruta completa. Al recargar
  el origen desde el explorador no se recarga toda la página: se prepara cada pestaña
  Markdown, se obtiene un índice nuevo y se recargan todas en paralelo. Durante la lectura
  se muestra el estado de carga en lugar del texto anterior, y una respuesta tardía de una
  lectura superada no puede sobrescribir la versión más reciente.
- **Menús contextuales**: nueva pestaña, lista de pestañas y herramientas de nota o
  grafo son excluyentes: al abrir uno se cierra cualquier otro que estuviera abierto.
  Pulsar de nuevo el mismo botón cierra su menú.
  Los select de ajustes comparten su estética y su cierre exclusivo, y resaltan la
  opción elegida al volver a abrirlos.
- **Nota Markdown**: vista renderizada con marked y DOMPurify, o texto plano. El botón
  flotante de tres puntos muestra la ruta, cambia el modo, abre la búsqueda, edita cuando
  el proveedor lo permite, exporta y recarga. Los enlaces a otras notas `.md` abren
  pestañas; las imágenes y los demás archivos se resuelven respecto a la nota.
- **Editar una nota existente en GitHub**: con un token, el menú de tres puntos muestra
  **Editar** después de cargar la nota. El modal contiene el Markdown y un mensaje de
  commit editable, con valor inicial genérico `Editar ruta` o `Edit path` según el idioma.
  No se escribe nada hasta pulsar **Guardar y crear commit** o Ctrl/Cmd+S; cada guardado
  crea como máximo un commit. Cancelar o Escape con cambios pide confirmación, se atrapa
  el foco y se avisa antes de cerrar la página con un borrador sucio. Al guardar se
  comprueba el SHA de la versión leída: si GitHub tiene otra versión, no se sobrescribe y
  el borrador sigue abierto. Después se invalidan la búsqueda y las vistas derivadas y se
  aplica inmediatamente a la pestaña el texto y el SHA que GitHub confirma en el PUT; así
  una lectura posterior lenta o atrasada no puede volver a mostrar la versión anterior.
  Después se lee el índice y se actualiza el explorador, sin volver a leer la nota guardada
  si ya se aplicó ese resultado confirmado. El modal permanece abierto y bloqueado durante
  ese refresco, de modo que no se puede iniciar otra edición con la versión anterior;
  después se cierra y se solicitan las recargas de los grafos y del vecindario, que pueden
  terminar en segundo plano. Si la nota no se puede actualizar, el aviso distingue
  «commit creado, vista no actualizada» de un guardado fallido. Un resultado incierto de
  red, un 5xx o una respuesta inválida bloquea otro guardado para no duplicar un commit
  posible. Esta fase no crea, renombra, mueve ni borra archivos; GitLab y las carpetas
  locales permanecen en solo lectura.
- **Exportar nota**: el menú de tres puntos incluye **Exportar**, con un submenú en
  cascada para descargar **Markdown**, **HTML** o **JSON**, en ese orden. Markdown
  conserva el texto original; HTML genera un documento con estilos básicos y
  contenido saneado, pero no incrusta imágenes ni otros medios relativos; JSON guarda
  `format`, `version`, `path`, `title` y `markdown` para automatización. La descarga se
  crea localmente con `Blob`, sin backend. LaTeX, EPUB, ODT y PDF quedan fuera por requerir
  conversión o maquetación adicional; TXT queda fuera por la decisión de alcance.
- **Grafo configurable en pestaña**: cada nota es un nodo (node). Por defecto se
  muestra un grafo no dirigido (undirected graph): cada par de notas enlazadas tiene
  una sola arista (edge), sin punta; los enlaces recíprocos se agrupan y los autoenlaces
  (self-loops) conservan su bucle. El menú flotante incluye un selector para cambiar
  a digrafo (directed graph) y volver sin recargar las notas. La elección se guarda
  en el navegador.
- En el digrafo, cada enlace es un arco dirigido (directed edge) con una punta
  compacta de 6 × 6 unidades SVG. Los arcos recíprocos se dibujan como curvas
  separadas. Las notas a las que una nota enlaza son sus vecinos salientes
  (out-neighbours) o sucesores inmediatos (immediate successors); las que la enlazan
  a ella son sus vecinos entrantes (in-neighbours) o predecesores inmediatos
  (immediate predecessors). Clic para abrir, doble clic para centrar, arrastre para
  mover y rueda para zoom. El hover resalta los vecinos (neighbours) en el grafo no
  dirigido y la unión de vecinos entrantes y salientes en el digrafo.
- Al cambiar de tipo se reconstruyen las aristas desde las notas ya cargadas, se
  conservan sus posiciones y no se vuelve a leer la fuente. Los nombres son negros
  en el tema claro y blancos en el oscuro. El menú flotante contiene selector de
  tipo, buscador, estadísticas y recarga. Cerrar conserva el grafo; cambiar de fuente
  lo descarta.
- **Ajustes**: tema automático, claro u oscuro; 33 idiomas con inglés británico por
  defecto; tamaños y orden del explorador; extensiones en el explorador, los títulos de
  las pestañas y el rótulo del vecindario; archivos ocultos; y lado del botón de cerrar. El
  color de énfasis es fijo y acorde con la paleta, no configurable. **Restablecer
  configuración** pide confirmación y devuelve la app a su estado inicial: borra solo
  las claves `tdgna_` de localStorage y la base IndexedDB `tdgna`, incluidas fuentes,
  tokens, pestañas, preferencias, caché de notas y carpeta local recordada. Bloquea
  escrituras tardías de esta pestaña durante el borrado y recarga sin parámetros de
  fuente. No toca los datos de otras aplicaciones, ni siquiera las que comparten el
  mismo origen. Antes de confirmar, cierra las otras pestañas de Thinking Desk porque
  localStorage se comparte entre ellas.
- **Móvil**: con un ancho de hasta 900 px, o puntero táctil en vertical, la barra
  lateral se superpone a todo el ancho y está oculta por defecto si no hay preferencia
  guardada. Se cierra al abrir una nota y los modales se abren como hoja inferior;
  el de fuente y ajustes conserva una altura del 94 vh en todos sus paneles. Su
  navegación pasa a una tarjeta superior con la cabecera y una fila horizontal
  desplazable para las cinco opciones, con botones de al menos 44 px de alto. El
  contenido queda debajo con scroll independiente; la opción elegida se pone a la
  vista y las flechas y `aria-orientation` se adaptan a la disposición. El editor usa
  una hoja inferior de 94 vh, texto de 16 px y botones de al menos 44 px de alto.

## Publicar en GitHub Pages

1. Haz el repositorio **público** (Settings → General → Danger Zone → Change visibility
   → Public).
2. Settings → Pages → Deploy from a branch → rama `main`, carpeta `/ (root)`.
3. La app quedará servida en `https://<owner>.github.io/Thinking-Desk/`. En este
   repositorio: https://alfco28.github.io/Thinking-Desk/.

Los archivos CSS y JS de `index.html` llevan un parámetro `?v=` para invalidar caché
al cambiar de versión. Si el navegador mezcla archivos de dos despliegues, haz una recarga
completa con Cmd/Ctrl+Shift+R.

Abre la URL y pulsa el botón de engranaje para elegir una fuente. Para probar con las
notas de ejemplo, conecta `alfco28/Thinking-Desk`, rama `main`, con raíz `notes/`.

## Estructura del proyecto

```
index.html          estructura de la app y URLs de assets con invalidación de caché
css/style.css       estilos, tarjetas, paleta cálida y temas claro/oscuro/automático
docs/technical.md   arquitectura, estado, versiones, pruebas y mantenimiento
js/config.js        namespace, almacenamiento, preferencias, iconos SVG y versión
js/custom_select.js despliegues propios para los select de ajustes
js/i18n.js          33 idiomas con fallback a inglés británico por clave
js/source.js        fuentes de notas; lectura general y escritura GitHub opcional
js/links.js         rutas, enlaces Markdown y wikilinks
js/explorer.js      árbol de archivos de la barra lateral
js/tabs.js          pestañas, reordenación, desbordamiento y persistencia
js/note_find.js     buscador de coincidencias dentro de la nota activa
js/exporter.js      exportación local a Markdown, HTML y JSON
js/note_editor.js   editor modal accesible y guardado explícito por proveedor
js/markdown_tab.js  vista de nota, acción Editar y recarga con SHA
js/graph_tab.js     renderizador D3 del grafo completo y del vecindario dirigido
js/sidebar.js       selector Explorador/Vecindario, nota activa, recarga y estados vacíos
js/search.js        buscador global con índice de enlaces y notas relacionadas
js/main.js          arranque, fuente, ajustes, selector rápido y recarga del índice
vendor/             DOMPurify, marked y D3 vendorizados (sin CDN)
notes/              notas de ejemplo
README.md           guía de uso y publicación
```

## Navegadores soportados

- Fuentes GitHub y GitLab: cualquier navegador moderno con `fetch` y APIs estándar.
  Las lecturas autenticadas de GitHub usan `atob` y `TextDecoder` para el Base64 UTF-8;
  la edición usa además `TextEncoder` y `btoa` para crear el contenido del commit.
- Carpeta local: Chrome/Edge 86+ la recuerdan entre sesiones (File System Access API).
  En Safari 14.1+ y otros navegadores funciona con `webkitdirectory`, pero hay que
  volver a elegir la carpeta tras cada recarga.
- En navegación privada el guardado local es best-effort: la app sigue funcionando,
  pero puede no recordar el estado entre sesiones.
- Se evita `for await` para mantener compatibilidad. El redimensionado usa
  `ResizeObserver` cuando existe y también escucha el evento `resize` de la ventana.

## Seguridad y privacidad

- El Markdown renderizado se sanitiza con DOMPurify antes de insertarse en el DOM.
- El HTML exportado también pasa por DOMPurify; solo la plantilla y su CSS estático son de confianza.
- Las librerías están en `vendor/`, sin CDN.
- Con carpeta local, el guardián bloquea las peticiones http(s) hechas con `fetch` y
  se bloquean las imágenes externas. Solo se usa almacenamiento del propio navegador.
- Los tokens se guardan en localStorage. Usa siempre el permiso mínimo necesario:
  `contents: read` para leer GitHub, `contents: read and write` solo si vas a editar y
  `read_api` para GitLab. Revócalos cuando ya no los necesites. El de GitHub
  solo se envía a `api.github.com`; el de GitLab, solo al host configurado. Restablecer
  la configuración los borra del navegador, pero no los revoca en GitHub o GitLab.

## Créditos y licencias

- **Iconos de la interfaz**: [Lucide](https://lucide.dev), licencia ISC, Copyright (c)
  2026 Lucide Icons and Contributors; los iconos derivados de Feather son Copyright (c)
  Cole Bemis 2013-2022 (MIT). Texto completo:
  https://github.com/lucide-icons/lucide/blob/main/LICENSE.
- **Librerías vendorizadas** en `vendor/` (DOMPurify, marked y D3): cada una con su
  propia licencia, según su proyecto.
