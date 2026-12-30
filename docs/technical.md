# Thinking Desk · Documentación técnica

> **Versión documentada: 0.5.102**, revisada el 30-12-2026.
>
> Esta guía describe el comportamiento real del código de `main`. Si un comentario o
> un documento discrepa del código, prevalece el código y hay que corregir el texto.

## 1. Propósito y restricciones

Thinking Desk es una aplicación web estática para explorar notas Markdown, abrirlas en
pestañas, buscar en ellas, visualizar sus enlaces como un grafo con disposición por
fuerzas (force-directed layout) y editar archivos Markdown existentes en GitHub
y en carpetas locales compatibles.

Restricciones de diseño:

- HTML, CSS y JavaScript sin paso de build ni gestor de paquetes en runtime.
- Sin backend. GitHub Pages puede servir el repositorio tal cual.
- DOMPurify, marked y D3 están vendorizados en `vendor/`; no se usan CDN.
- Las rutas de trabajo son relativas a la raíz de la fuente activa.
- La edición modifica solo archivos `.md` existentes mediante guardado explícito, en
  GitHub con token o en carpetas locales con File System Access API. GitLab y el selector
  `webkitdirectory` son de solo lectura; no se crean, renombran, mueven ni borran archivos.
- Las preferencias y los tokens se guardan solo en el navegador. El manejador o handle
  de una carpeta local se guarda en IndexedDB.

## 2. Arquitectura y arranque

El espacio de nombres global es `window.TD`. Los módulos se cargan como scripts
clásicos en este orden: configuración, selects personalizados, idiomas, fuentes, enlaces,
explorador, pestañas, búsqueda en la nota, exportación, editor modal, editor inline,
nota, grafo, sidebar, búsqueda global y arranque.

Secuencia de `TD.main.init()` en `js/main.js`:

1. Inicializa el modo móvil, el tema, la sidebar, sus preferencias, el indicador de
   versión y las pestañas.
2. Rellena iconos y textos, inicializa el controlador de la sidebar, los select
   personalizados, la búsqueda global, los atajos de teclado y los controles del modal.
3. `resolveInitialSource()` prioriza los parámetros de URL, después la fuente guardada.
   Si una carpeta local necesita permiso, prepara su reapertura; si no hay fuente,
   abre el modal.
4. `activateSource()` registra el proveedor, invalida la caché de búsqueda y descarta
   el grafo guardado, la vista lateral y la caché del vecindario. En modo local instala
   el guardián de red. Si ya hay pestañas abiertas, las prepara para recargarlas en el
   nuevo origen en lugar de volver a crearlas.
5. Lee `provider.listFiles(true)`. Con pestañas abiertas, recarga todas las Markdown en
   paralelo antes de renderizar el explorador y actualizar grafos y sidebar; sin pestañas
   abiertas, renderiza el explorador y restaura las guardadas o abre el grafo. Así no se
   duplican pestañas al cambiar de fuente.

El botón de recarga del explorador elimina las claves `tdgna_file_`, prepara todas las
pestañas Markdown para que dejen de mostrar el texto anterior, lee un índice nuevo y
recarga cada pestaña en paralelo sin recargar el documento. Los botones de recarga de
una nota, del grafo o del vecindario vuelven a leer su contenido sin recargar toda la
aplicación.

### Módulos

| Archivo | Responsabilidad principal |
| :-- | :-- |
| `js/config.js` | Namespace `TD`, wrapper de localStorage, configuración de fuentes, tokens, preferencias, iconos Lucide, helpers de UI, guardián de red y `TD.version`. |
| `js/custom_select.js` | Botones y menús accesibles para los select de ajustes; conservan el select nativo como estado. |
| `js/i18n.js` | Diccionarios, selector de idiomas, fallback, interpolación y atributos `data-i18n*`. |
| `js/source.js` | Proveedores de GitHub, GitLab y carpeta local; índice, lectura versionada, URLs de medios y escritura explícita GitHub/local. |
| `js/links.js` | Normalización de rutas y resolución de enlaces Markdown y wikilinks. |
| `js/explorer.js` | Conversión de la lista plana en árbol, tamaños acumulados, filtros, orden y renderizado. |
| `js/tabs.js` | Estado de pestañas, borradores sucios, montaje, activación, cierre protegido, arrastre, desbordamiento, persistencia, resaltados, aplicación de una entrada guardada y recarga de todas las notas. |
| `js/note_find.js` | Barra de búsqueda en la nota, contador, navegación, resaltado y limpieza de coincidencias. |
| `js/exporter.js` | Renderizado y descarga local de notas en Markdown, HTML saneado y JSON. |
| `js/note_editor.js` | Escritor compartido, validación de escritura y modal accesible con borrador sucio, mensaje de commit, teclado, foco y guardado explícito. |
| `js/inline_editor.js` | Edición híbrida por bloques: divide Markdown sin pérdida, comparte la factoría de bloques con la vista directa, edita el activo en un textarea, conserva el borrador y guarda la nota completa. |
| `js/markdown_tab.js` | Carga versionada y generación de lectura, renderizado saneado o texto plano, bloques directos al clic en notas escribibles, enlaces, medios, menú, edición inline/modal, exportación, recarga protegida y resaltado. |
| `js/graph_tab.js` | Renderizador D3 compartido: grafo completo no dirigido o dirigido y vecindario lateral dirigido; aristas, arcos, caché por fuente, interacciones y limpieza. |
| `js/sidebar.js` | Selector de sesión Explorador/Vecindario, seguimiento de `TD.tabs.activePath()`, estados vacíos, recarga y destrucción de la vista lateral. |
| `js/search.js` | Índice en memoria de textos y enlaces, resultados relacionados, ranking y paleta Cmd/Ctrl+K con cierre por teclado. |
| `js/main.js` | Arranque, fuente, ajustes, selector rápido, atajos, guardas de borradores y editor activo, recarga en sitio del índice y de todas las pestañas, y refresco global posterior a un guardado. |

## 3. Estructura del repositorio

```
index.html          estructura estática, modales y 20 referencias a CSS/JS con ?v=
css/style.css       layout, componentes, paleta y temas
docs/technical.md   esta guía técnica
js/                 módulos de la aplicación
vendor/             DOMPurify, marked y D3
notes/              notas de ejemplo
README.md           guía de uso y publicación
```

## 4. Fuentes de notas

Todos los proveedores exponen una interfaz común:

| Miembro | Función |
| :-- | :-- |
| `kind` | `github`, `gitlab` o `local`. |
| `label` | Nombre legible de la fuente. |
| `rootLabel` | Nombre de la raíz mostrado sobre el explorador. |
| `sourceId` | Identificador usado para separar cachés. |
| `listFiles(force)` | Devuelve archivos con ruta relativa, tamaño y identificador de versión. |
| `listNotes(force)` | Filtra la lista anterior a archivos `.md`, sin distinguir mayúsculas. |
| `readText(path, force)` | Devuelve el contenido de texto de una nota. |
| `readTextEntry(path, force)` | Capacidad opcional de GitHub y carpetas locales: devuelve texto, identificador de versión, tamaño y metadatos de la versión leída. |
| `canWrite()` | Capacidad opcional y síncrona. Ausente o `false` significa solo lectura. |
| `writeKind` | `'commit'` en GitHub o `'file'` en una carpeta local con escritura; determina validaciones, mensajes y resultado exigible. |
| `writeText(path, text, options)` | Guardado explícito opcional. GitHub exige `expectedSha` y admite `message`; local exige también `expectedText`. Devuelve `sha` y, para commits, `commitSha`. |
| `mediaUrl(path)` | Devuelve una URL utilizable para imágenes, PDF y otros archivos. |

### GitHub

- Configuración: `TD.DEFAULT_CONFIG`, `tdgna_config` y parámetros de URL.
- El árbol recursivo se obtiene de `api.github.com/repos/:owner/:repo/git/trees/:branch?recursive=1`.
- Sin token, los textos se leen de `raw.githubusercontent.com`. Con token se usa la
  API `contents` con `Authorization: Bearer …`, necesaria para los repositorios privados.
  La respuesta de objeto aporta el SHA actual y, cuando `encoding` es `base64`, el contenido
  se decodifica como UTF-8 con `atob` y `TextDecoder`. Si la respuesta usa `encoding: "none"`
  para un archivo grande, el texto se obtiene con la variante raw documentada por GitHub.
- Sin token, los medios usan una URL raw. Con token se descarga el blob por la API y
  se crea una URL `data:` con el MIME según la extensión.
- El árbol y la lista de archivos se cachean en memoria durante la sesión. Los textos
  se guardan en localStorage y solo se reutilizan si el SHA coincide. Las peticiones a
  la API usan `cache: "no-store"`; una lectura raw pública forzada también lo usa, para
  que la recarga no recupere una respuesta HTTP antigua. Si GitHub marca el
  árbol como `truncated`, conserva la lectura parcial previa, pero `writeText()` se
  detiene con `err.treeTruncatedGithub` antes de Contents API: un índice parcial no es
  seguro para editar. Una `notesRoot` más específica no evita la truncación, porque la
  petición sigue siendo `recursive=1` sobre toda la rama.
- `readTextEntry()` conserva el SHA junto al texto para comprobar al guardar qué versión
  remota había cargado. Con token, el SHA se toma de la respuesta actual de Contents API,
  no del árbol recursivo, y actualiza la entrada del índice y la caché solo después de leer
  el texto correctamente. Así, un árbol retrasado no puede devolver texto nuevo con un SHA
  antiguo. Sin token se conserva la lectura raw y el SHA del árbol, suficiente porque no
  hay edición. `canWrite()` solo indica si hay token; no presume que sus permisos sean
  suficientes y el error real de GitHub se muestra al guardar.
- `writeText()` valida una ruta relativa `.md` sin `..`, compone la ruta con cualquier
  `notesRoot` configurado y consulta primero Contents API. Exige archivo existente y
  compara el SHA actual con `expectedSha`; una diferencia produce `edit-conflict` sin PUT.
- El PUT de Contents API envía rama, mensaje, SHA actual y contenido UTF-8 codificado con
  `TextEncoder` y `btoa` en Base64, incluidos espacios, acentos y emoji. Un PUT correcto
  crea un solo commit. Se invalidan árbol, lista y caché de la nota antes de devolver
  `sha` y `commitSha`. 403 tiene un error de permisos de escritura; 409/422 se tratan
  como conflicto o rechazo. Un fallo de red, un 5xx o una respuesta inválida tras el PUT
  marca `mayHaveSaved`, invalida las cachés y impide una reintentación ciega. Los SHA
  devueltos deben ser textos no vacíos; otro tipo de valor se considera respuesta inválida.

### GitLab

- Configuración: `TD.DEFAULT_GITLAB`, `tdgna_gitlab_config` y parámetros de URL.
- Funciona con gitlab.com o con un host self-hosted, siempre mediante HTTPS.
- El árbol usa `repository/tree`, con `per_page=100` y la cabecera `x-next-page`.
- Los textos se leen por `repository/files/:path/raw`. Los medios privados se convierten
  en URL `data:`; los públicos pueden usar la URL raw del proyecto. Las peticiones API
  usan `cache: "no-store"`.
- El token viaja únicamente en la cabecera `PRIVATE-TOKEN` al host configurado.
- No implementa `canWrite()` ni `writeText()`: la acción Editar permanece oculta y el
  proveedor es de solo lectura en v0.5.101.

### Carpeta local

- Con File System Access API se recorren los handles recursivamente y se guardan
  `dirHandle` y `dirName` en la base IndexedDB `tdgna`, almacén `kv`. La apertura y la
  lectura solicitan permiso `read`; no se pide `readwrite` hasta un guardado explícito.
- Sin esa API se usa `<input webkitdirectory>` y se construye el índice desde
  `webkitRelativePath`; esta variante no conserva la carpeta entre recargas y no expone
  `canWrite()` ni `writeText()`, por lo que permanece en solo lectura.
- `fileSha(file)` compone el identificador local `size:lastModified`. Es un token de
  versión basado en metadatos, no un hash criptográfico. `readTextEntry()` devuelve ese
  token junto con `text`, `size` y `lastModified` en las dos variantes locales.
- El proveedor por handles anuncia `writeKind: 'file'` y `canWrite()` solo cuando el
  handle raíz expone `queryPermission()` y `requestPermission()`. Esto indica capacidad
  de la API, no que el permiso efectivo ya esté concedido.
- `writeText()` valida una ruta relativa `.md` sin `..` y exige `expectedSha` y
  `expectedText`. Tras pedir `readwrite`, recorre de nuevo la carpeta y exige que el
  archivo siga existiendo. Lee el archivo actual y compara tanto sus metadatos como su
  texto completo con la versión cargada; una diferencia produce `edit-conflict` con
  estado 409 antes de llamar a `createWritable()`. La comparación de texto detecta cambios
  externos aunque tamaño y fecha no cambien.
- La escritura usa `createWritable()`, `write(text)` y `close()`. Un fallo antes de crear
  el flujo se puede reintentar con el borrador intacto. Una vez abierto el flujo, un
  fallo de escritura o cierre se marca `mayHaveSaved`: se intenta `abort()` como mejor
  esfuerzo, se invalida el índice y se bloquea otro guardado ciego. Después de cerrar, la
  app relee el archivo completo y solo confirma si coincide con el texto enviado; también
  devuelve los metadatos de la nueva versión. Un fallo de esa verificación es ambiguo.
- Los textos locales no usan la caché `tdgna_file_…` de localStorage. El refresco posterior
  obtiene `listFiles(true)` y actualiza la entrada confirmada sin esperar una lectura
  tardía. Los medios se exponen con `URL.createObjectURL`.
- `TD.net.installOfflineGuard()` envuelve `fetch` y rechaza las URL http(s). Además,
  `js/markdown_tab.js` retira el `src` de las imágenes externas en modo local. Las
  escrituras locales usan directamente la API del dispositivo, no una petición de red.

### Parámetros de URL

| Parámetro | Uso |
| :-- | :-- |
| `source` | `github`, `gitlab` o `local`. |
| `owner`, `repo`, `branch`, `root` | Configuración de GitHub. |
| `host`, `project`, `branch`, `root` | Configuración de GitLab. |

Los tokens no se leen de la URL.

## 5. Enlaces, notas, grafo y búsqueda

### Resolución de enlaces

`js/links.js` admite:

- Enlaces Markdown inline: `[texto](ruta/nota.md)`, con destino entre `<…>` y título
  opcional.
- Wikilinks: `[[Nota]]`, `[[ruta/Nota|alias]]` y `[[Nota#seccion]]`.

Para enlaces Markdown se eliminan query y ancla, se decodifica el destino, se resuelve
respecto al directorio de la nota y se normalizan `.` y `..`. Las URL absolutas y los
enlaces con esquema se excluyen del grafo interno.

El índice de wikilinks registra, en minúsculas, la ruta completa, la ruta sin extensión
y el nombre base sin extensión. La primera nota registrada gana en caso de colisión;
también se admite una coincidencia por sufijo de ruta. Los wikilinks desconocidos se
muestran como `span.wikilink-missing`.

Limitación actual: la conversión de wikilinks a enlaces Markdown es textual y también
puede reescribir un `[[…]]` dentro de una valla de código (code fence).

### Nota Markdown

- `marked.parse(..., { gfm: true, breaks: false })` genera el HTML y DOMPurify lo
  sanitiza antes de insertarlo.
- Los enlaces `.md` se reconectan a `TD.tabs.openNote()`. Los demás archivos internos
  se abren mediante `mediaUrl()`.
- Los enlaces http(s) y `mailto:` se abren en otra pestaña con `noopener noreferrer`.
- Los modos internos son `pretty` y `raw`. El modo se reinicia a `pretty` al montar la
  vista; no es una preferencia global.
- Cada vista tiene un `loadGeneration`. `prepareReload()` invalida las lecturas anteriores
  y limpia texto y SHA antes de la petición del índice; `load()` solo publica una respuesta
  si su generación sigue siendo la actual y el proveedor no ha cambiado. Una respuesta
  superada devuelve `null`, que no se confunde con un error `false`.
- `applyEntry()` publica el texto y la versión confirmados por una escritura e invalida
  cualquier lectura anterior. `TD.tabs.reloadAll()` recarga todas las pestañas Markdown en
  paralelo; `applyNoteEntry()` actualiza todas las vistas que coinciden con la ruta guardada.
- El resaltado de búsqueda recorre nodos de texto y crea `mark.search-hit`.
  `clearHighlight()` retira las marcas sin volver a renderizar la nota.

### Edición de una nota existente

#### Selección del editor y división en bloques

- El menú de nota muestra **Editar** solo si el proveedor activo implementa `canWrite()`
  con resultado verdadero y `writeText()`, si la nota se leyó del mismo proveedor y si
  existen texto y versión cargados. GitLab y el fallback `webkitdirectory` no muestran la
  acción. En **Con formato**, una nota escribible ya presenta sus bloques en la vista
  renderizada: al pulsar el texto o el lápiz se abre el editor inline directamente, sin
  pasar por el menú; **Editar** sigue disponible como alternativa. En **Plano** se abre
  el modal. Las fuentes de solo lectura y las notas sin versión conservan el renderizado
  completo.
- `TD.inlineEditor.splitBlocks()` usa `marked.lexer()` y conserva `raw`, `start` y `end`
  de cada token de nivel superior. Solo acepta la división si la concatenación de todos
  los `raw` reproduce exactamente la entrada y los offsets coinciden. Si Marked falla, la
  división no es exacta, no hay bloques o todos son de espacio, crea un único bloque con
  toda la nota. Así, las notas vacías o solo con espacios también conservan una fuente
  editable. Los tokens `space` intermedios se preservan al unir, pero no tienen editor
  independiente.
- `joinBlocks()` reconstruye el borrador completo y `replaceBlock()` sustituye un intervalo
  sin normalizar el resto. Los offsets son unidades UTF-16 de JavaScript, las mismas que
  usa la selección de un textarea, por lo que acentos y emoji no desplazan los límites.
- Cada bloque se renderiza con el mismo camino de wikilinks, Marked y DOMPurify que la
  vista normal. `makePrettyRenderer()` calcula una sola vez el índice de wikilinks para
  esa sesión y reutiliza el proveedor que cargó la nota. El HTML es solo una vista: nunca
  se serializa de vuelta a Markdown. En reposo, los enlaces y controles conservan su
  comportamiento; al pulsar el texto de un bloque o su lápiz, la captura del clic abre el
  editor y activa su textarea con el `raw` exacto y el cursor. Los demás bloques siguen
  visibles. Dentro del editor, un clic en un bloque renderizado sí prioriza editar su
  fuente sobre abrir sus enlaces.
- Al cambiar de bloque se guarda el textarea en su token y se vuelve a renderizar el bloque
  anterior. Cada `input` actualiza ese `raw` y recalcula `draftText` uniendo todos los
  bloques. No hay autoguardado ni persistencia del borrador.

#### Escritor compartido y modal

- `TD.noteEditor.normaliseOptions()` valida ruta relativa `.md`, proveedor activo,
  capacidad de escritura, `expectedSha` y, para `writeKind: 'file'`, `expectedText`.
  `TD.noteEditor.write()` delega una única operación en `source.writeText()` y exige un
  `sha` no vacío; solo los commits exigen también `commitSha`. El editor inline y el modal
  comparten este camino.
- `TD.noteEditor.open()` crea un `role="dialog"` modal con `aria-modal`, ruta, textarea,
  estado `aria-live`, Guardar y Cancelar. En GitHub incluye mensaje de commit editable con
  valor inicial genérico `Edit {path}` o `Editar {path}`. En una carpeta local oculta el
  mensaje, usa **Guardar archivo** y no exige `commitSha`.
- Guardar con el botón o Ctrl/Cmd+S escribe solo si el texto cambió y, en GitHub, el
  mensaje no está vacío. Cada acción explícita realiza como máximo una escritura y GitHub
  crea como máximo un commit. Durante la operación se bloquean los controles y las llamadas
  simultáneas.
- Cancelar, Escape o el fondo con cambios abre una confirmación en línea. **Seguir
  editando** es la opción segura y **Descartar cambios** cierra sin escribir. El modal
  atrapa Tab y Mayús+Tab en los controles visibles habilitados, restaura el foco al cerrar
  y evita que Cmd/Ctrl+K abra la búsqueda global detrás de él. Sus errores de conflicto
  conservan el modal y el borrador.

#### Borradores, atajos y bloqueos

- En el editor inline, `dirty()` compara el borrador completo con el último texto confirmado.
  `onDirtyChange()` llama a `TD.tabs.setNoteDirty()`, que marca con un asterisco la pestaña.
  `TD.tabs.hasUnsavedChanges()` alimenta el cierre de pestaña, las guardas de `main.js` y
  `beforeunload`. Un borrador sucio bloquea cierre de pestaña, recarga de nota o fuente,
  cambio de fuente y salida de página.
- La vista directa en reposo no monta un controlador inline, no tiene cambios que perder
  y permite recargar o cambiar de fuente. Un editor inline limpio tampoco tiene cambios
  que perder, pero `canReload()` devuelve `false` mientras está abierto: bloquea recargas
  y cambios de fuente y permite cerrar la pestaña. `prepareReload()` comprueba todas las
  vistas antes de limpiar cualquiera. Cambiar modo, buscar, exportar o recargar durante
  el editor inline muestra el aviso correspondiente.
- Durante la edición, `applyEntry()` rechaza entradas externas, y los resaltados y las
  lecturas tardías no pueden sobrescribir el borrador. La única excepción es la entrada
  confirmada por el guardado en curso, que actualiza el estado sin renderizar. Los atajos
  solo se interceptan en la pestaña activa y cuando no hay un modal encima: Cmd/Ctrl+S
  guarda, Cmd/Ctrl+K y Cmd/Ctrl+F no abren buscadores detrás y Escape solicita el cierre.
  Un modal abierto conserva sus propios atajos.
- Cancelar o Escape con cambios muestra confirmación; sin cambios sale y renderiza de nuevo.
  Si una escritura devuelve `mayHaveSaved`, `saveBlocked` impide reintentos y cierre para
  no duplicar un commit o una escritura local posible. El borrador sigue activando
  `beforeunload` para que la persona verifique el resultado antes de recargar.

#### Confirmación y refresco

- Tras una escritura confirmada, el editor inline actualiza `originalText`, `expectedText`
  y `expectedSha`, y permanece bloqueado. `onSaved()` activa `inlineSavePending`, publica
  el texto y la versión en la vista y llama a `TD.main.refreshAfterSave()`.
- `refreshAfterSave()` invalida búsqueda, grafo y vecindario; aplica primero la entrada
  confirmada a todas las vistas de la ruta, sin renderizar encima del editor inline; lee
  `listFiles(true)`; renderiza el explorador; y solicita los grafos y el vecindario. Una
  lectura anterior no puede restaurar la versión antigua. El camino histórico sin entrada
  confirmada usa `TD.tabs.reloadNote(path)` y también debe devolver un resultado verdadero.
- Solo después del refresco, `finish()` sale del editor y `onExit()` renderiza el texto
  confirmado. Un fallo de refresco o de ese renderizado se captura y muestra
  `editor.savedRefreshError` o `editor.savedRefreshErrorLocal`: la escritura ya se ha
  completado y no se presenta como fallida ni se invita a repetirla. El modal sigue una
  secuencia equivalente, permanece bloqueado durante el refresco y después se cierra.
- Los conflictos detectados antes de escribir no modifican la fuente y conservan el
  borrador; la persona debe copiarlo, descartarlo, recargar y volver a aplicarlo. GitHub
  compara el SHA actual con `expectedSha` antes del PUT. La carpeta local compara
  metadatos y texto, escribe y relee, como se detalla en la sección 4.

### Recarga del origen y de las pestañas

- `TD.main.reloadSource()` no llama a `window.location.reload()`. Primero comprueba que no
  haya borradores sucios ni editores inline activos; los bloques directos en reposo no
  bloquean esta operación. Después llama a `TD.tabs.prepareReload()`, invalida las vistas
  derivadas, elimina solo las claves de
  contenido `tdgna_file_` y espera `provider.listFiles(true)`. La preparación verifica todas
  las APIs antes de limpiar las vistas y devuelve `false` si alguna no permite recargar, con
  lo que la recarga se detiene antes del índice. El botón permanece deshabilitado mientras
  la operación está pendiente y muestra el error si rechaza.
- Una vez obtenido el índice, espera `TD.tabs.reloadAll()`, renderiza el explorador y
  actualiza grafos y sidebar. Todas las lecturas Markdown comienzan en paralelo con
  `force=true`; durante la espera del índice las vistas ya muestran `note.loading`, no el
  contenido anterior.
- Al activar otra fuente con pestañas abiertas se utiliza el mismo camino de recarga y no
  se llama a `restore()`, que añadiría duplicados. Solo se restauran las pestañas
  persistidas cuando no hay ninguna abierta.

### Exportación de una nota

- El menú de tres puntos de una nota añade **Exportar** antes de recargar. Su submenú
  muestra Markdown, HTML y JSON, en ese orden. Es un submenú local con `role="menu"`,
  `aria-haspopup`, `aria-expanded` y `aria-controls`. También lleva `context-menu` para
  que el gestor común cierre padre e hijo y sincronice ambos estados ARIA; se abre
  directamente, sin llamar a `TD.ui.toggleContextMenu()`, para no cerrar el padre. Se abre
  con clic, Enter/Espacio o flecha, navega con flechas/Home/End y cierra con Escape, clic
  exterior o al elegir un formato. Se despliega debajo de Exportar para no quedar recortado
  horizontalmente en paneles estrechos.
- `TD.exporter.render(format, path, markdown)` devuelve `content`, `extension`,
  `fileName` y `mimeType`. `TD.exporter.download()` crea un `Blob`, pulsa un enlace
  temporal y revoca su URL al cabo de un segundo. No hay servidor ni escritura en la
  fuente. Si la nota aún no ha cargado o se está recargando, se invalida el texto anterior
  y se muestra `note.exportUnavailable`; tras una descarga correcta se muestra `note.exportDone`.
- Markdown devuelve el texto original sin transformación. HTML vuelve a convertir
  wikilinks, usa `marked.parse()` y DOMPurify, y envuelve el resultado en un documento
  con CSS estático propio. Los enlaces y medios relativos se conservan como referencias:
  no se leen ni se incrustan esos archivos, por lo que el HTML no es un paquete autocontenido
  de recursos. JSON contiene `format: "thinking-desk-note"`, `version: 1`, `path`,
  `title` (nombre base sin `.md`) y `markdown` original, con UTF-8 y sangrado de dos espacios.
- LaTeX, EPUB, ODT y PDF no se implementan: exigen conversión, empaquetado o maquetación
  que no es trivial en esta app estática sin backend. TXT queda excluido por la decisión
  expresa de alcance. JSON se añade como formato útil para automatización.

### Búsqueda dentro de la nota

- Cmd/Ctrl+F abre el buscador de la pestaña Markdown activa mediante un listener en
  fase de captura. Si no hay una nota activa o hay un modal abierto, no se intercepta
  el atajo y conserva el comportamiento del navegador.
- `js/note_find.js` crea una barra por vista con entrada, contador, botones anterior,
  siguiente y cerrar. Enter salta a la siguiente coincidencia y Mayús+Enter a la anterior,
  con giro circular; Esc cierra desde cualquier foco dentro del panel.
- Las marcas `mark.note-find-hit` y `mark.note-find-current` son independientes de
  `mark.search-hit`. Al limpiar el resaltado global se conserva el índice activo del
  buscador de la nota. Los cambios pretty/raw y las recargas recomponen las marcas.
- Limitación: las coincidencias se buscan dentro de cada nodo de texto; una consulta
  que atraviese varios elementos en línea puede no detectarse.

### Grafo configurable

- `TD.getGraphDirected()` lee la preferencia booleana `tdgna_graph_directed`, con `false`
  por defecto. El selector segmentado del menú de tres puntos muestra «No dirigido»
  y «Dirigido», con clase `active` y `aria-pressed` sincronizados. Al cambiar,
  `TD.setGraphDirected()` guarda la elección y `setGraphType()` reconstruye las
  aristas desde los `nodes` ya cargados, conserva sus posiciones y vuelve a dibujar
  sin llamar de nuevo a `listNotes()` ni a `readText()`.
- Cada archivo `.md` produce un nodo (node). `buildEdges(nodes, directed)`
  implementa ambos modos; `buildDirectedEdges()` y `buildUndirectedEdges()` son
  wrappers compatibles. En el grafo no dirigido (undirected graph), cada par no
  ordenado se canonicaliza y se deduplica con una clave JSON: `A ↔ B` y `B ↔ A`
  producen una sola arista (edge), sin punta, y los duplicados del mismo enlace también
  se ignoran. Un autoenlace (self-loop) produce un bucle y cuenta dos para el grado
  (degree). En el digrafo (directed graph), solo se deduplican pares con la misma
  dirección: `A → B` y `B → A` conservan dos arcos dirigidos (directed edges),
  dibujados como curvas cuadráticas separadas.
- Solo el digrafo crea `marker#graph-arrowhead` y aplica `marker-end` a los arcos.
  El marcador conserva `viewBox="0 0 10 10"` y `markerUnits="userSpaceOnUse"`, pero
  `markerWidth` y `markerHeight` pasan de 12 a 6: la punta tiene la mitad de anchura
  y altura que antes. `edgePath()` recorta los extremos contra los radios de los nodos
  y devuelve coordenadas finitas incluso si dos nodos comienzan en la misma posición.
- En el digrafo, `sourceId`/`targetId` estables sobreviven a la sustitución de
  `source`/`target` por objetos que hace D3. El radio conserva el comportamiento
  anterior: enlaces salientes únicos. En el no dirigido usa el grado calculado sobre
  aristas únicas. Las estadísticas usan `graph.stats` o `graph.statsUndirected`.
- Las notas destino directas son vecinos salientes (out-neighbours) o sucesores
  inmediatos (immediate successors); las de origen directo, vecinos entrantes
  (in-neighbours) o predecesores inmediatos (immediate predecessors). Considerando
  todos los caminos dirigidos, se llaman sucesores (successors) y predecesores
  (predecessors), respectivamente.
- D3 aplica enlace, carga, centro y colisión. Clic abre; doble clic centra; arrastre
  mueve; el fondo permite pan y zoom. El hover resalta los vecinos (neighbours) en el
  grafo no dirigido y deliberadamente la unión de vecinos entrantes y salientes en el
  digrafo. La búsqueda global y «notas relacionadas» conservan su adyacencia no
  dirigida (undirected adjacency), independiente del selector.
- Antes de cada nuevo dibujo se desconecta el `ResizeObserver` anterior y se retira el
  listener `resize` anterior, para que cambiar de tipo repetidamente no los acumule.
- `--graph-label` vale `#000000` en el tema claro y `#ffffff` en los dos bloques
  oscuros; `.node-label` usa esa variable. La lectura usa hasta 8 trabajadores
  concurrentes. Una nota ilegible conserva su nodo con texto vacío. Al cerrar, el panel
  se guarda en `stash`; `TD.graphTab.reset()` lo descarta al cambiar de fuente.

### Vecindario dirigido en la sidebar

- `TD.sidebar` mantiene un modo de sesión, `explorer` por defecto, sin nueva clave de
  persistencia. El selector horizontal `#sidebar-mode` está debajo del título, usa
  `role="group"`, clase `active` y `aria-pressed`. `#sidebar-footer` queda fuera de
  `#explorer` y `#sidebar-neighbourhood`, como elemento flex independiente, para que
  fuente y ajustes se vean en ambos modos. El pie también contiene `#app-version`,
  alineado a la derecha con `margin-left: auto`, color secundario y texto de 10 px.
- La raíz es `TD.tabs.activePath()`, no la última nota abierta. `js/tabs.js` llama a
  `TD.sidebar.refresh()` al activar y al cerrar pestañas. Sin nota activa, o con el
  grafo completo activo, el modo Vecindario sigue seleccionado y muestra
  `sidebar.neighbourhoodEmpty`; no cambia automáticamente ni deshabilita el selector.
  Pulsar un nodo llama a `TD.tabs.openNote()` y la vista sigue la nueva pestaña activa.
- `buildNeighbourhood(nodes, rootPath)` calcula el vecindario cerrado (closed
  neighbourhood): raíz, vecinos entrantes (in-neighbours) y salientes (out-neighbours)
  inmediatos. `buildEdges()` descarta destinos fuera del conjunto recibido, de modo que
  el digrafo (directed graph) resultante es el subgrafo inducido (induced subgraph):
  conserva arcos dirigidos (directed edges) entre vecinos, arcos recíprocos y
  autoenlaces (self-loops), pero no arcos hacia notas fuera del vecindario.
- La vista lateral es siempre dirigida e independiente de `tdgna_graph_directed`. Usa
  `marker#sidebar-graph-arrowhead`, distinto de `graph-arrowhead` del grafo completo,
  con las mismas puntas de 6 × 6. La raíz lleva `.neighbourhood-root`. Su dibujo mínimo
  es 120 × 160; el del grafo completo conserva 200 × 200.
- `neighbourhoodCache` guarda `source` y `nodes` por proveedor. Cambiar la raíz o
  alternar Explorador/Vecindario reutiliza nodos y posiciones sin llamar de nuevo a
  `listNotes()` ni `readText()`. `view.reload()` ejecuta `build(true)`, omite la caché
  y la sustituye tras una lectura correcta. `TD.graphTab.reset()` la invalida al cambiar
  de fuente. Si la raíz no existe en los nodos cargados se muestra
  `sidebar.neighbourhoodMissing`.
- Destruir la vista lateral detiene la simulación, desconecta su `ResizeObserver`,
  retira el listener `resize` y limpia el panel. Una lectura que termine después de
  destruirla no dibuja ni pobla la caché. El `stash` del grafo completo conserva su
  comportamiento anterior.

### Búsqueda global

- La paleta se abre con Cmd/Ctrl+K o con la lupa visible en móvil. Un segundo
  Cmd/Ctrl+K o Esc la cierra, incluso si el foco no está en la entrada. La entrada tiene
  un debounce de 250 ms.
- El índice en memoria lee todas las notas con hasta 8 trabajadores y calcula
  adyacencia no dirigida (undirected adjacency) y grado (degree) a partir de los mismos
  enlaces que usa el grafo. Esta unión de vecinos se mantiene deliberadamente para
  «notas relacionadas» y proximidad, independiente de la dirección dibujada. Se invalida
  al cambiar de fuente.
- Busca en la ruta y en el contenido. Una coincidencia de ruta no se repite como
  coincidencia de contenido.
- «Notas relacionadas» muestra hasta 8 notas a un salto (hop) de cualquier resultado
  directo, aunque no contengan la consulta, e indica la nota que las conecta.
- El orden prioriza notas a 1 salto de la nota activa, luego a 2, después el resto;
  dentro de cada grupo ordena por grado descendente y nombre.
- Enter abre el primer resultado de título o contenido, no uno de la sección de
  relacionadas. Al abrir, la consulta se resalta dentro de la nota y se retiran las
  marcas de resultados anteriores.
- `TD.tabs.clearSearchHighlights()` limpia todas las pestañas. Un listener de clic en
  fase de captura la invoca al pulsar fuera de `mark.search-hit`, también en botones que
  detienen la propagación; las marcas creadas por el clic que abre un resultado se
  producen después y sobreviven a ese clic.

## 6. Persistencia

`TD.store` envuelve `localStorage` con JSON y tolera errores de cuota o almacenamiento
deshabilitado. Las claves actuales son:

| Clave | Valor por defecto y contenido |
| :-- | :-- |
| `tdgna_source` | `null`; metadatos de la fuente activa, actualmente su `kind`. |
| `tdgna_config` | `{}`; configuración de GitHub combinada con `TD.DEFAULT_CONFIG`. |
| `tdgna_token` | `''`; PAT de GitHub. |
| `tdgna_gitlab_config` | `{}`; configuración combinada con `TD.DEFAULT_GITLAB`. |
| `tdgna_gitlab_token` | `''`; PAT de GitLab. |
| `tdgna_theme` | `'auto'`; también `'light'` o `'dark'`. |
| `tdgna_lang` | `'en-GB'`; código de idioma. |
| `tdgna_sidebar_visible` | `null`; si no hay valor, visible en escritorio y oculta en móvil. |
| `tdgna_sidebar_width` | `null`; anchura en px, con 250 px como valor CSS inicial. |
| `tdgna_show_sizes` | `false`; tamaños en el explorador. |
| `tdgna_show_extensions` | `false`; extensiones en el explorador y en los títulos de las pestañas. |
| `tdgna_sort_order` | `'foldersFirst'`; también `mixed`, `filesFirst`, `type` o `size`. |
| `tdgna_show_hidden_files` | `false` si no hay preferencia; controla dotfiles y contenido de dotfolders. |
| `tdgna_hide_dotfiles` | Clave legada: si solo existe esta, se migra invirtiendo su valor a `tdgna_show_hidden_files` y se elimina. |
| `tdgna_tab_close_left` | `true`; si es `false`, el botón de cerrar va a la derecha. |
| `tdgna_graph_directed` | `false`; grafo no dirigido por defecto, `true` para digrafo. |
| `tdgna_open_folders` | `null`; rutas de carpetas abiertas. En la primera ejecución se abren las de primer nivel. |
| `tdgna_tabs` | `[]`; tipo y ruta de las pestañas para restaurarlas. El estado sucio no se persiste. |
| `tdgna_active_tab` | `null`; identificador de la pestaña activa guardado. |
| `tdgna_file_…` | Caché `{ sha, text }` de GitHub/GitLab, con `sourceId` y ruta en la clave. |

El selector Explorador/Vecindario no añade ninguna clave: su modo es solo de sesión y
vuelve a Explorador al recargar la página. La preferencia `tdgna_graph_directed` sigue
aplicando únicamente al grafo completo, no al vecindario lateral.

`tdgna_accent` es una clave obsoleta: `js/config.js` la elimina al cargar y no debe
volver a utilizarse. El acento actual se define solo en CSS.

La caché de búsqueda, la de nodos del vecindario y los árboles de los proveedores son
en memoria, no en localStorage. Un PUT de GitHub confirmado o de resultado incierto
invalida el árbol, la lista y la entrada `tdgna_file_…` de la nota editada. Una escritura
local invalida su índice en memoria y después obtiene `listFiles(true)`; sus textos no usan
`tdgna_file_…`. Si el guardado se confirmó, `refreshAfterSave()` invalida las vistas
derivadas y aplica la entrada confirmada.
No se añade ninguna preferencia ni borrador a localStorage. IndexedDB solo guarda el
handle y el nombre de la carpeta local, en la base `tdgna`, versión 1, con el almacén `kv`.
El asterisco de pestaña sucia y los borradores inline solo duran la sesión de la página.

### Navegación del modal de ajustes

`.source-box` mantiene 760 px de ancho y tiene una altura de `min(720px, 88vh)`, con
`max-width: 92vw` y `max-height: 88vh`: el marco no cambia según el panel ni su contenido.
En móvil pasa a `height: 94vh` y `max-height: 94vh`, conservando la hoja inferior. Estos
tamaños solo se aplican al modal de fuente y ajustes, no al selector rápido ni a la búsqueda.
`.source-box` aplica `padding: 18px` en escritorio y `padding: 14px` en móvil, de
modo que los cuatro márgenes exteriores son iguales; `.settings-content` elimina el
`padding-right` adicional. El padding genérico de `.modal-box` no cambia para los otros
diálogos.
`settings-title` conserva un encabezado `visually-hidden` para dar nombre accesible al
`tablist`. La cruz Lucide `close` y el encabezado visible `h2#settings-sidebar-title`
comparten `.settings-sidebar-header`, una fila flex con `align-items: center` y gap de 8 px,
dentro de `.settings-sidebar` pero fuera de `#settings-nav`. El título usa
`settings.navSettings` (**Settings** / **Ajustes**), con `margin: 0`, `font-size: 15px`,
`line-height: 1.2` y `white-space: nowrap`; la cruz se centra verticalmente en la misma fila.
`.settings-layout` combina en escritorio una sidebar de 180 px con `.settings-content`;
`grid-template-rows: minmax(0, 1fr)` limita la fila a la altura disponible y el contenido
desplaza de forma independiente. En móvil pasa a una columna con filas `auto minmax(0, 1fr)`:
`.settings-sidebar` es una tarjeta superior en grid con la cabecera y después `#settings-nav`.
La navegación es una fila horizontal desplazable, sin envoltura, con botones de al menos
44 px de alto; el contenido queda debajo y conserva su scroll. Los selectes calculan la
apertura con `.settings-content` como contenedor visible antes de recurrir a `.modal-box`.

`SETTINGS_PANELS` contiene `source`, `appearance`, `explorer`, `tabs` y `reset`, en ese
orden. La navegación ofrece cinco opciones directas: **Note source**, **Appearance and language**,
**Explorer**, **Tabs** y **Reset settings**, con sus traducciones existentes. Ya no existe una
opción genérica **Settings** como botón ni el panel `settings-panel-settings`; la clave
`settings.navSettings` se reutiliza ahora como título visible de la sidebar, sin añadir claves.
`showSettingsPanel()` cierra los selectes personalizados y sincroniza `hidden`,
`aria-selected` y `tabIndex` de los cinco botones y paneles. Un nombre desconocido vuelve a
`source`. El panel de fuente es el inicial cada vez que se abre el modal; no se guarda una
preferencia de navegación. La misma lista cablea los clics y el teclado: flechas, Inicio y Fin,
incluidos los saltos circulares. En móvil las flechas principales son izquierda/derecha y en
escritorio arriba/abajo; las opuestas se conservan como alias. `TD.layout.onChange()` avisa al
cambiar el modo y `syncSettingsOrientation()` sincroniza `aria-orientation`. Al seleccionar una
opción, `scrollSettingsTabIntoView()` ajusta solo `#settings-nav` para hacerla visible, también al
reabrir el modal en la opción de fuente.

Cada opción muestra una única tarjeta con los controles que en v0.3.91 estaban agrupados en
**Ajustes**: apariencia e idioma (tema e idioma), explorador (tamaños, extensiones, orden y
archivos ocultos), pestañas (posición de la cruz) y restablecimiento. Las cuatro tarjetas
conservan sus encabezados, iconos, ID y contenido. La primera tarjeta de cada panel no tiene
margen superior; `.settings-content` y la sidebar pueden desplazar su contenido sin modificar
el marco. Los `h3` conservan `display: flex`, `align-items: center`, gap de 6 px, icono sin
encoger y texto con `line-height: 1.2`.

### Selector de fuente

`#cfg-source-type` ofrece `local`, `gitlab` y `github`, en ese orden. `showSourcePanel()`
sincroniza el select nativo y alterna `hidden` en `source-panel-local`,
`source-panel-gitlab` y `source-panel-github`, de modo que solo se ve un formulario.
Al abrir el modal se elige el `kind` del proveedor activo; si no lo hay, el de la fuente
guardada, y como reserva `local`. Cambiar el selector solo cambia el panel visible: no
llama a `TD.sources.set()`, no guarda una preferencia nueva y no activa la fuente hasta
usar el botón de conexión correspondiente. Los separadores entre formularios se han
eliminado.

### Reinicio desde ajustes

La sección **Restablecer configuración** tiene su propio panel, accesible mediante la
opción **Reset settings** de la sidebar después de **Tabs**. El primer botón solo muestra una
confirmación en línea; Cancelar o Escape cierran esa confirmación sin borrar nada y devuelven
el foco al botón inicial.

Al confirmar, `resetSettings()` ejecuta esta secuencia:

1. Activa `TD.store.resetting` y deshabilita todos los controles del modal, guardando
   sus estados anteriores para restaurarlos si hay un error.
2. `TD.store.clearAppData()` enumera primero las claves y después elimina únicamente
   las que empiezan por `tdgna_`. No usa `localStorage.clear()`: se conservan las claves
   de otras aplicaciones en el mismo origen y, por supuesto, las de otros orígenes.
   Se borran fuente, configuraciones, tokens, pestañas, carpetas abiertas, preferencias,
   la clave obsoleta `tdgna_accent` si existe y todas las cachés `tdgna_file_…`.
3. `TD.sources.clearLocalPersistence()` solicita `indexedDB.deleteDatabase('tdgna')`.
   Las conexiones se cierran al terminar cada transacción y en `onversionchange`.
   `idbSet()` e `idbGet()` comprueban el indicador de reinicio antes y después de
   esperar la apertura, y `TD.store.set()` ignora escrituras mientras está activo.
   Así, una operación asíncrona tardía de esta pestaña no puede recrear los datos
   borrados.
4. Si otra pestaña bloquea el borrado, la petición sigue pendiente y se muestra un
   aviso para cerrar las otras pestañas de Thinking Desk. No se anuncia éxito ni se
   recarga hasta que el navegador completa la eliminación.
5. Si todo termina bien, `window.location.replace(window.location.pathname)` recarga
   sin query string ni fragmento. No se reactiva una fuente de los parámetros de URL
   y se muestran los valores iniciales. Si hay un error, se restauran los controles y
   se advierte de que el borrado puede ser parcial; no se afirma que todo se eliminó.

`localStorage` se comparte entre pestañas del mismo origen. La tarjeta recomienda
cerrar las otras pestañas de Thinking Desk antes de confirmar porque una pestaña con
una versión antigua podría escribir datos después del borrado; el indicador de
reinicio solo bloquea las escrituras de la pestaña donde se confirma.

El reinicio borra los tokens del navegador, pero no los revoca en GitHub o GitLab.

## 7. Interfaz, tema y comportamiento adaptable

### Layout y pestañas

- Sidebar, barra de pestañas y contenido son tarjetas independientes: separación y
  padding de 8 px (`--app-inset`) y radio de 12 px (`--card-radius`).
- La cabecera de la sidebar y la barra de pestañas comparten `--tabbar-h: 36px`.
  Debajo de la cabecera de la sidebar, `#sidebar-mode` presenta dos botones
  horizontales con estética `.seg`. Explorador y Vecindario son paneles flexibles
  alternativos; el pie de ajustes
  no pertenece a ninguno y conserva su posición inferior en los dos.
- En escritorio, la sidebar parte de 250 px. Al arrastrar, el mínimo es 160 px y el
  tope se calcula como `max(200, min(560, 60 % del ancho de ventana))`; doble clic
  restaura el valor inicial.
- El explorador envuelve cada elemento en `.exp-node` con `role="none"`; la fila conserva
  `role="treeitem"` y las colecciones anidadas usan `.exp-children` con `role="group"`.
  Desaparece `.exp-toggle`: `.exp-icon` es el primer hijo de la fila y solo el icono
  `folder`/`folderOpen` comunica visualmente el estado, también expuesto como
  `aria-expanded` en las carpetas. `.exp-node` aporta 6 px de padding izquierda y las filas
  eliminan su margin izquierda. Las guías son pseudo-elementos dentro de esa indentación:
  `::before` dibuja la L y `::after` prolonga la vertical en los hermanos no últimos.
  En escritorio, `--exp-row-mid: 11px`, `--exp-branch-width: 14px` y sangría de hijos de
  15 px; en móvil son 16 px, 16 px y 17 px por el padding horizontal de 10 px. La vertical
  coincide con el centro del icono padre y la horizontal termina en el borde del icono hijo.
- Las pestañas no se encogen (`flex: 0 0 auto`) y tienen un máximo de 320 px. La tira
  usa `overflow: hidden`: desde la primera pestaña cortada, todas se ocultan y quedan
  accesibles en el menú de desbordamiento. Una nota con borrador inline sucio añade un
  asterisco mediante `.tab.dirty .tab-title::after` y `data-dirty="true"`; no se guarda
  ese estado al persistir las pestañas.
- El interruptor **Mostrar archivos ocultos** usa `TD.getShowHiddenFiles()` y niega
  el filtro anterior: desactivado excluye dotfiles y su contenido; activado los muestra.
  La preferencia anterior `tdgna_hide_dotfiles` se migra invirtiendo su booleano.
- Los tamaños, las extensiones y los archivos ocultos usan `false` si no hay una
  preferencia guardada; los valores explícitos anteriores se conservan.
- Los nombres de archivo se formatean con `TD.displayFileName`, que comparte la
  preferencia de extensiones entre el explorador, las pestañas y el rótulo de la nota
  activa del vecindario. Al cambiar el ajuste, `TD.explorer.render()`,
  `TD.tabs.refreshTitles()` y `TD.sidebar.refresh()` actualizan esas tres vistas; la
  segunda también actualiza el menú de desbordamiento y recalcula qué pestañas caben.
  Los tooltips conservan la ruta completa.
- Los menús contextuales (nueva pestaña, desbordamiento y herramientas de cada nota
  o grafo) llevan la clase `context-menu` y usan `TD.ui.toggleContextMenu()`. Al abrir
  uno se cierran todos los demás; al pulsar de nuevo el mismo botón se cierra el suyo.
  Los diálogos modales y los resultados del buscador no usan esta clase.
- El submenú Exportar usa `context-menu`, pero se abre directamente para no cerrar
  su padre. El gestor común cierra padre e hijo y sincroniza sus estados ARIA. Un listener
  de clic en captura también los cierra al pulsar fuera, incluso si el destino detiene la
  propagación; Escape cierra primero el submenú y después el padre.
- Cmd/Ctrl+T intenta alternar el menú de nueva pestaña mediante
  `TD.tabs.toggleNewTabMenu(true)`: al abrir enfoca la primera acción y al cerrar devuelve
  el foco al botón. El navegador puede reservarse este atajo antes de entregar el evento a
  la página; en ese caso abre su pestaña nativa y la app no puede interceptarlo. El tooltip
  del botón indica esta limitación. Los eventos repetidos o con Alt/Mayús no activan
  ninguno de estos atajos; los modales abiertos conservan su comportamiento.
- Los select de tema, idioma y orden conservan el `<select>` nativo oculto como estado y
  usan `TD.customSelect` para el botón y el menú visibles. Comparten la clase
  `context-menu`, la estética y el cierre exclusivo, con navegación por teclado, scroll y
  apertura hacia arriba cuando falta espacio debajo. `syncSelection()` mantiene
  sincronizados el valor nativo, el rótulo, la marca, `aria-selected` y la clase
  `selected`; la opción elegida usa el acento y `--accent-fg` también al reabrir el menú.
- El botón de cerrar va a la izquierda por defecto. En escritorio aparece con hover o
  foco; en móvil está siempre visible. En táctil, el arrastre empieza tras 450 ms y se
  cancela si antes se supera un movimiento de 12 px.
- El modo móvil se activa con `(max-width: 900px), (orientation: portrait) and (pointer: coarse)`.
  La sidebar se superpone y los modales pasan a hoja inferior.
- El reinicio usa botones `.danger-button` con foco visible, confirmación `role="group"`
  y estado `role="status"` con `aria-live="polite"`. El foco inicial de la confirmación
  va a Cancelar. Durante el borrado se deshabilitan los controles del modal.

### Editor adaptable

`.note-editor-box` usa 860 px de ancho, altura `min(760px, 88vh)`, padding uniforme de
18 px y disposición flex. La etiqueta `.note-editor-content` también es flexible y el
textarea ocupa el espacio restante; mensaje, estado, confirmación y acciones conservan
su tamaño. En móvil pasa a hoja inferior de 94 vh, con padding de 14 px y textarea
de 16 px para evitar zoom automático y botones de al menos 44 px; la confirmación
apila sus botones. `body.note-editor-open` bloquea el scroll del
fondo. Los colores usan las variables de los tres temas y el foco visible usa `--accent`.

La vista directa en reposo reutiliza la misma factoría de bloques, pero no monta el
controlador inline ni sus guardas globales. Al activar un bloque, el editor inline no
abre otra capa modal: `.note-content.inline-editing` convierte la nota en una columna
flexible, `.inline-editor-blocks` conserva el scroll y `.inline-editor-bar` queda debajo,
fuera del área con scroll, con ayuda, mensaje, estado, confirmación y acciones. Solo
`.inline-block-active` muestra el textarea Markdown; los demás bloques conservan su
renderizado y un botón de lápiz accesible por teclado. Los bloques inactivos usan un
contorno de 1 px transparente que solo se revela con hover o foco, con desplazamiento de
2 px, y un lápiz transparente de 26 px; el bloque activo tiene padding de 6 px, borde fino
neutro y un sombreado suave, mientras el textarea conserva el foco de acento. El
textarea tiene altura automática entre 120 y 600 px y edición vertical manual. En móvil,
el padding se reduce, el texto usa 16 px y los botones alcanzan 44 px. Durante guardado,
confirmación o un resultado ambiguo, `.inline-editor-locked` bloquea la interacción con
los bloques.

### Paleta

Los valores se definen en `:root`, en `@media (prefers-color-scheme: dark)` para el
modo automático y en `html[data-theme="dark"]`. En `auto`, `applyTheme()` elimina el
atributo `data-theme`; en los otros modos lo fija a `light` o `dark`.

| Variable | Claro | Oscuro |
| :-- | :-- | :-- |
| `--bg-app` | `#fff7ed` | `#35231a` |
| `--bg` | `#ffffff` | `#493625` |
| `--bg-alt` | `#fffbeb` | `#543429` |
| `--fg` | `#35231a` | `#fffbeb` |
| `--fg-dim` | `#945424` | `#fde68a` |
| `--border` | `#ffedd5` | `#945424` |
| `--hover` | `#fef3c7` | `#945424` |
| `--active-tab` | `#ffffff` | `#493625` |
| `--accent` | `#9c4a28` | `#ffedd5` |
| `--accent-fg` | `#ffffff` | `#35231a` |
| `--danger` | `#c0392b` | `#ff7a6b` |
| `--danger-fg` | `#ffffff` | `#35231a` |
| `--toggle-off` | `#ffedd5` | `#945424` |
| `--hit-bg` | `#fef3c7` | `#945424` |

El acento es fijo desde v0.3.71. No existe selector de color ni `applyAccent` en
JavaScript. Los títulos de pestaña usan `--fg` tanto seleccionadas como no
seleccionadas; la activa se distingue por fondo y borde.

## 8. Internacionalización

- Hay 33 diccionarios y 33 entradas en `langs`. `en-GB` y `es` tienen 191 claves; los
  otros 31 tienen 80. Las 22 claves nuevas de v0.5.101 cubren edición inline, guardado
  local, borradores sucios y errores, solo en esos dos idiomas. `source.localHintHtml` y
  `source.githubHintHtml` se retiran de los 31 diccionarios parciales para que esas
  ayudas usen el fallback revisado en `en-GB`, sin conservar traducciones cuyo alcance
  de escritura quedó obsoleto. Las claves propias de la edición anterior, sidebar,
  reinicio, selector de fuente, navegación y secciones temáticas también están solo en
  `en-GB` y `es`; las ausentes usan `en-GB`.
- `TD.t(key, vars)` interpola `{nombre}`. Si la clave no existe ni en el idioma ni en
  `en-GB`, devuelve la propia clave para hacer visible el fallo.
- `TD.i18n.apply()` procesa `data-i18n` como texto, `data-i18n-title` como `title`,
  `data-i18n-ph` como `placeholder` y `data-i18n-html` como HTML. Esta última solo
  debe usarse con cadenas estáticas de confianza incluidas en los diccionarios.
- El selector se genera desde `langs`, mostrando solo idiomas con diccionario. Al
  cambiar de idioma se guarda la preferencia y se recarga la página.
- Para añadir un idioma hay que añadir su diccionario y su entrada en `langs`; para
  añadir una clave hay que valorar su traducción en `en-GB` y `es` y comprobar el
  fallback en los demás.

## 9. Versiones, caché y publicación

- `TD.version`, al final de `js/config.js`, indica la versión de la app.
  `TD.ui.applyVersion()` escribe `v` + `TD.version` en `#app-version`; `TD.main.init()`
  lo invoca al arrancar, de modo que el HTML no duplica un valor que pueda quedar obsoleto.
- Los commits usan `vX.Y.Z: message` en inglés británico, con un cambio coherente por
  commit. El incremento de `x`, `y` o `z` se decide según el impacto; ningún contador se
  reinicia. v0.5.101 sube `y` de 4 a 5 y continúa `z` de 100 a 101 por la edición
  híbrida y el guardado local. v0.5.102 incrementa `z` de 101 a 102 para activar la
  edición directa al hacer clic y discretizar los bloques.
- `index.html` contiene 20 URL con `?v=`: una hoja CSS y 19 scripts, incluidos
  `js/note_editor.js`, `js/inline_editor.js` y `js/sidebar.js`. Si cambian esos assets, se
  actualizan todas con el SHA corto de la punta de `main` anterior al commit que se está
  preparando. En v0.5.101 el valor era `17bdd557`; en v0.5.102 es `c098c6b`, la punta
  v0.5.101 previa a este cambio.
- GitHub Pages publica la rama `main` desde `/ (root)` en
  `https://alfco28.github.io/Thinking-Desk/`.
- Si el navegador conserva una mezcla de versiones, Cmd/Ctrl+Shift+R fuerza una
  recarga completa.

## 10. Verificación

No hay una suite automatizada versionada en el repositorio ni un `package.json` de
proyecto. Como mínimo, antes de publicar un cambio hay que hacer lo aplicable de esta lista:

1. Compilar la sintaxis de los JS modificados, por ejemplo con `new Function(código)`,
   sin confundir compilación con una prueba de ejecución en navegador.
2. Si cambia `js/i18n.js`, evaluar los diccionarios, contar idiomas y claves y
   comprobar el fallback y que ninguna clave referenciada falta en `en-GB`.
3. Si cambia CSS, comprobar llaves, selectores, valores de los tres bloques de tema y
   contrastes cuando cambien colores.
4. Si cambian assets, comprobar `TD.version` y que las 20 URL de `index.html` llevan el
   nuevo valor de caché.
5. Comprobar que los enlaces relativos de README y documentación apuntan a archivos
   existentes.
6. En el reinicio, comprobar Cancelar y Escape, borrado selectivo con una clave ajena
   centinela, desaparición de la base `tdgna`, bloqueo entre dos pestañas, recuperación
   ante error y recarga sin parámetros con los valores iniciales.
7. Probar manualmente los flujos afectados: fuentes, enlaces y medios, pestañas,
   búsqueda global y en la nota (Cmd/Ctrl+K, Cmd/Ctrl+F, Enter, Mayús+Enter y Esc),
   menú de nueva pestaña (Cmd/Ctrl+T, si el navegador entrega el evento), grafo
   (ambos tipos, cambio sin recargar, puntas, reciprocidad, autoenlaces, etiquetas y
   persistencia), vecindario lateral (nota activa y pestaña de grafo, entrantes y
   salientes, subgrafo inducido, reciprocidad, autoenlaces, cambio de raíz, recarga,
   caché, pie visible en ambos modos), exportación (submenú, Markdown/HTML/JSON,
   descarga y errores), selects, persistencia, temas y móvil.
8. Después del push, leer el commit y los archivos remotos para verificar contenido,
   versión y caché, no solo el resultado de la llamada.
9. En edición, usar fetch, handles y DOM simulados para raíces y rutas arbitrarias,
   Unicode, división exacta y fallback de bloques, notas vacías, ausencia de token,
   proveedores de solo lectura, guardado explícito, cancelación sucia, teclado, foco, SHA,
   `expectedText`, permisos locales, conflictos con los mismos metadatos, 403/409/422,
   5xx, red, resultados ambiguos, cachés y orden de guardado y refresco. No usar un repo
   de notas real ni presentar los simulacros como validación de File System Access API.
10. En un navegador real, probar edición inline con ratón, teclado, temas y móvil; dos
    guardados seguidos en GitHub; permiso, conflicto, escritura y relectura local; y el
    fallback de solo lectura. Los simulacros no sustituyen estas comprobaciones.

Las ocho comprobaciones estáticas y funcionales, los cinco grupos de montaje con DOM y
D3 simulados y la prueba del motor de fuerzas real de D3 7.9.0 se superaron primero en
el candidato de v0.3.82 y se repiten en la corrección v0.3.83. Cubren el subgrafo
inducido, arcos recíprocos, autoenlaces, cambio de raíz durante la carga, reutilización
de caché, recarga forzada, limpieza de listeners, estados vacíos, fallback de idiomas y
regresiones del grafo completo.

Incidente de publicación: el commit v0.3.82
(`082984cc9e155035375eabd0a00136f8470be369`) dejó `js/i18n.js` truncado porque la
lectura no paginada usada para prepararlo devolvió solo parte del archivo. La corrección
v0.3.83 restaura el catálogo íntegro mediante lectura por bloques, comprueba su
longitud y sintaxis y contrasta después cada archivo publicado con el candidato local.
No cambia el comportamiento funcional de la sidebar.

Las 27 comprobaciones de v0.3.84 cubren el borrado selectivo, el bloqueo de
escrituras, las conexiones de IndexedDB, los caminos de éxito, error y bloqueo, la
confirmación, Cancelar y Escape, la navegación sin parámetros, los diccionarios, la
estructura HTML/CSS, los contrastes y los valores iniciales. Son pruebas estáticas y
funcionales con almacenes y DOM simulados, no una suite versionada del repositorio.

Las comprobaciones de v0.3.87 cubren la sincronización del valor nativo, el rótulo,
la marca, `aria-selected` y la clase `selected` al elegir, cerrar y reabrir; también
el cambio externo del select, las opciones deshabilitadas y el foco de teclado. El
contraste del texto seleccionado es 6,134:1 en claro y 13,028:1 en oscuro.

Las comprobaciones de v0.3.88 cubren los tres paneles, su exclusión mutua, el valor
inicial desde la fuente activa o guardada, la reserva local, los cambios de selector
sin activar ni guardar una fuente, los 33 diccionarios, los recuentos 134/82 y el
fallback de las cuatro claves nuevas.

Las comprobaciones de v0.3.89 cubren la estructura de la ventana de 760 px, la cruz
accesible, las dos pestañas, su exclusión mutua, `aria-selected`, `tabIndex`, clic, teclado,
apertura siempre en fuente, cierre, conservación del botón del selector rápido, contenedor
de los selectes, los recuentos 136/82 y su fallback.

Las comprobaciones de v0.3.90 cubren la ausencia del título y del texto introductorio
visibles, el encabezado accesible oculto, la cruz dentro de la sidebar y fuera del tablist,
la conservación de los controles, la alineación superior de las tarjetas, los encabezados
flex, la versión, las 18 URL y las regresiones de navegación y cierre.

Las comprobaciones de v0.3.91 cubren las cuatro secciones temáticas, sus encabezados
accesibles, la conservación de los controles y de los IDs anteriores, la distribución de
los ajustes, los recuentos 138/82 y su fallback, la versión, las 18 URL y las regresiones
de navegación y cierre.

Las comprobaciones de v0.3.92 cubren las cinco opciones directas de la sidebar, sus
cinco paneles excluyentes, la conservación de las cuatro tarjetas y de todos los controles,
la navegación por clic y teclado, el cierre de selectes al cambiar de panel, la apertura
siempre en fuente, la confirmación y cancelación del reinicio, el marco de tamaño constante,
la fila de grid limitada, la versión, las 18 URL y la documentación.

Las comprobaciones de v0.3.93 cubren el encabezado visible junto a la cruz, su traducción
con la clave existente, la conservación del nombre accesible oculto del tablist, las cinco
opciones y los cinco paneles, el cierre, la navegación y el reinicio, las dimensiones fijas,
la versión, las 18 URL y la documentación.

Las comprobaciones de v0.3.94 cubren los cinco archivos modificados y los 16 intactos, el
padding uniforme de 18 px en escritorio y 14 px en móvil, la eliminación del espacio extra
a la derecha, la conservación del marco fijo y de los otros diálogos, la sintaxis de los 17
JS, la versión, las 18 URL, la documentación y los enlaces.

Las comprobaciones de v0.3.95 cubren los seis archivos modificados y los 15 intactos, la
posición del indicador en el pie, sus estilos discretos, la ausencia de una versión fijada
en el HTML, las 18 URL, la documentación y los enlaces. Una prueba de ejecución con DOM
simulado comprueba `v0.3.95`, la actualización dinámica al cambiar `TD.version` y el caso
sin indicador; otra comprobación estática verifica la llamada desde `TD.main.init()`.

Las comprobaciones de v0.3.96 cubren la tarjeta superior y la fila horizontal, el marco de
94 vh y los márgenes uniformes, los botones táctiles, la conservación del HTML y de los
controles, la versión y las 18 URL. Las pruebas con DOM simulado ejecutan los callbacks de
`TD.layout`, `aria-orientation`, clics, paneles excluyentes, flechas principales y alias,
Home/End, foco y desplazamiento de la opción elegida hacia ambos lados, incluido el reingreso
en fuente. También comprueban la sintaxis de los 17 JS, la documentación y los enlaces.

Las comprobaciones de v0.3.97 cubren la ausencia de flechas, el icono como primer hijo, los
roles de árbol, `aria-expanded`, la apertura y cierre persistentes, las notas Markdown, los
archivos deshabilitados, los tamaños, los filtros y la geometría de las guías en escritorio
y móvil. El DOM simulado recorre carpetas y notas anidadas; las pruebas estáticas comprueban
que la vertical coincide con el centro del icono padre y que la rama termina en el icono hijo.
También se repiten la sintaxis de los 17 JS, la versión, las 18 URL, la documentación y los
enlaces, además de regresiones de márgenes, versión visible y navegación móvil.

**No se ha hecho validación visual del candidato v0.3.97 en un navegador real**; quedan
pendientes la igualdad visual de los cuatro márgenes, el indicador de versión, la tarjeta
móvil y su desplazamiento, la alineación y continuidad reales de las guías del explorador,
los iconos abierto/cerrado, los temas, los recorridos táctiles y el teclado. Los scripts de
comprobación son temporales y no forman una suite versionada del repositorio.

Las comprobaciones de v0.3.98 cubren la capacidad opcional de escritura, raíces y rutas
arbitrarias con espacios y Unicode, Base64 UTF-8, SHA esperado, conflictos sin PUT,
errores 403/409/422, 5xx y de red, árbol truncado, rutas no Markdown, SHA malformados,
invalidación de cachés y ausencia de escritura sin una acción explícita. El DOM simulado
comprueba el menú Editar, el modal, su etiqueta flexible y el mensaje editable,
Ctrl/Cmd+S, bloqueo de Cmd/Ctrl+K y de oyentes detrás del modal, doble guardado,
cancelación con confirmación, `beforeunload`, trampa y restauración de foco, errores que
conservan el borrador y el refresco de nota, explorador, búsqueda, grafos y vecindario.
También se repiten la
sintaxis de los 18 JS, los 33 diccionarios y sus recuentos, la versión, las 19 URL, la
documentación, los enlaces y las regresiones estáticas anteriores. **No se ha hecho
validación visual del candidato v0.3.98 en un navegador real ni una escritura real en
GitHub**; todas las escrituras de las pruebas son simuladas y no se ha tocado ningún
repositorio de notas. Quedan pendientes el aspecto real del editor en escritorio y
móvil, los temas, el teclado del navegador, los permisos reales de un PAT y el comportamiento
de GitHub Pages. La batería tiene 11 grupos de proveedor, 11 de interfaz e integración y
8 estáticos; se ejecuta completa dos veces y la preparación se repite comparando los blobs.
Los scripts son temporales y no forman una suite versionada.

Las 17 comprobaciones funcionales específicas de v0.3.99 reprodijeron primero el fallo
en v0.3.98: un árbol retrasado devolvía texto nuevo con el SHA antiguo y la segunda
edición terminaba en `edit-conflict`; los grafos comenzaban antes de terminar la nota, un
`reloadNote()` falso se aceptaba como éxito y el modal se cerraba antes del refresco. La
corrección cubre dos guardados seguidos con árbol retrasado, Base64 UTF-8, archivo vacío,
`encoding: "none"` con alternativa raw, lectura pública sin token, metadatos malformados,
conflicto real sin PUT, resultado ambiguo, árbol truncado, orden del refresco, error de
recarga, bloqueo del editor durante `onSaved()`, conservación del borrador ante conflicto
y un flujo integrado de dos ediciones con los módulos reales de proveedor, refresco y editor.
También se comprueban la sintaxis de los 18 JS, los 33 diccionarios con recuentos
168/168/82 y fallback, la versión, las 19 URL, los enlaces y los 14 archivos intactos.
La preparación y toda la batería se ejecutan dos veces comparando los blobs.

La prueba real de v0.3.98 realizada por el usuario confirmó el guardado y la creación del
commit, pero detectó que la versión editable no se actualizaba hasta recargar manualmente.
La causa exacta en ese repositorio se registra como hipótesis no verificada, porque no se
han podido inspeccionar sus respuestas reales; los defectos de código y su reproducción
simulada sí están confirmados. **No se ha hecho validación visual del candidato v0.3.99 en
un navegador real ni una escritura real en GitHub**; deben repetirse dos ediciones seguidas,
comprobar el aviso y verificar el segundo commit sin recarga manual. Los scripts son
temporales y no forman una suite versionada.

Las 13 comprobaciones funcionales de v0.4.100 cubren `no-store` en GitHub y GitLab,
aplicación inmediata de la entrada confirmada antes de un índice diferido, preparación y
recarga de todas las pestañas, activación de fuente sin duplicados, supresión de respuestas
antiguas, limpieza síncrona del texto visible, errores de APIs incompletas y dos guardados
integrados con los módulos reales de editor, proveedor y refresco sobre servicios simulados.
Como control, la misma batería sobre la base v0.3.99 termina con 0/13 grupos superados:
varios fallos corresponden a las APIs ausentes y otros reproducen el contenido antiguo y el
SHA sin actualizar. Las comprobaciones estáticas verifican la sintaxis de los 18 JS, los 33
diccionarios con recuentos 169/169/82 y fallback, la versión, las 19 URL con `4cbe9dd8` y el
manejador del botón sin recarga del documento. Las dos pasadas finales producen los mismos
resultados y manifests de blobs idénticos. Son pruebas temporales con fetch, proveedores y
DOM simulados; no usan un repositorio de notas real.

La prueba real de v0.3.99 realizada por el usuario encontró que el guardado y el commit
funcionaban, pero que la nota no se recargaba automáticamente, que la recarga manual
mostraba la versión anterior durante varios segundos y que faltaba actualizar todas las
pestañas. La causa exacta en ese navegador y repositorio se registra como hipótesis no
verificada, porque no se han inspeccionado sus respuestas reales; los defectos de código y
su reproducción simulada sí están confirmados. **No se ha hecho validación visual del
candidato v0.4.100 en un navegador real ni una escritura real en GitHub**; deben repetirse
dos ediciones seguidas y una recarga de fuente con varias pestañas después de publicar y
hacer Cmd/Ctrl+Shift+R. Los scripts son temporales y no forman una suite versionada.

Las 41 comprobaciones funcionales de v0.5.101 cubren división y reconstrucción exacta,
Unicode, bloques vacíos y fallback, edición y cambio de bloques, guardado inline y modal,
permisos y conflictos locales, relectura, resultados ambiguos, atajos, borradores sucios,
bloqueo de recargas y cambio de fuente, aplicación de la versión confirmada y fallos de
renderizado durante el arranque y después de guardar. La validación estática comprueba la
sintaxis de los 16 JS de aplicación, los 33 diccionarios con recuentos 191/191/80, 167
referencias directas y 178 amplias, el fallback de las 22 claves nuevas y de las dos ayudas
de fuente revisadas, los 20 assets versionados, los enlaces y los 12 archivos cambiados.
Con el Marked vendorizado real, las ocho notas de ejemplo reconstruyen su Markdown exacto
y producen el mismo HTML al renderizar la nota completa o sus bloques. Las dos pasadas
finales sobre el candidato completo dan los mismos resultados y manifests SHA-256
idénticos. Son scripts temporales con DOM, fetch, proveedores, handles y almacenes
simulados, no una suite versionada. **No se ha hecho validación visual en un navegador real
ni se ha ejecutado el guardado de notas desde la app contra GitHub o con File System Access
API real**; esas comprobaciones siguen pendientes, como se indica arriba.

Las 13 comprobaciones de integración de v0.5.102 cubren la vista directa en reposo, la
activación del bloque pulsado y su foco, enlaces, lápiz, notas de solo lectura y sin
versión, notas vacías, fallback de renderizado, limpieza de listeners tras un fallo, modo
plano, destrucción, resaltado, guardado explícito de la nota completa, la alternativa
**Editar** y su fallback al modal cuando los bloques inline no están disponibles. Con el Marked
vendorizado real, 28 casos (ocho notas de ejemplo y veinte casos adicionales) reconstruyen
el Markdown exacto y producen el mismo HTML al renderizar la nota completa o sus bloques;
cinco casos ejercitan el fallback. La validación estática comprueba la sintaxis de los JS
preparados, los 20 assets con `?v=c098c6b`, la versión 0.5.102, las llaves CSS, los siete
archivos cambiados y que `js/i18n.js` permanece intacto. Las dos pasadas finales dan los
mismos resultados y manifests SHA-256 idénticos. Son scripts temporales con DOM, fetch,
proveedores y handles simulados; Marked es real, pero esto no equivale a una prueba visual
ni a una escritura real. **No se ha hecho validación visual en un navegador real ni se ha
ejecutado el guardado de notas desde la app contra GitHub o con File System Access API
real**; esas comprobaciones siguen pendientes.

## 11. Mantenimiento obligatorio de la documentación

En **cada cambio versionado**:

1. Comprobar la punta de `main` y leer el código real afectado antes de documentar.
2. Revisar `README.md` y `docs/technical.md`. Actualizar el README cuando cambien el
   uso, la interfaz, las fuentes, los límites, la publicación o la estructura visible.
3. Actualizar esta guía cuando cambien arquitectura, módulos, comportamiento,
   almacenamiento, idiomas, tema, versiones, pruebas o deuda conocida. En todos los
   casos, incluso si ninguna sección necesita más cambios, actualizar
   «Versión documentada».
4. Incluir los cambios de documentación en el mismo commit que el cambio que describen.
5. Ejecutar las verificaciones aplicables y revisar el resultado remoto después del push.

No se debe posponer la documentación para «después». Si no se sabe si una afirmación es
correcta, hay que comprobarla o marcarla explícitamente como hipótesis no verificada.

## 12. Deuda técnica conocida en v0.5.102

Detectada al contrastar el código para crear esta guía; sigue pendiente en v0.5.102:

- `TD.DEFAULT_CONFIG.repo` conserva el nombre anterior
  `Thinking-Desk-Graph-Notes-App`, aunque el repositorio actual es `Thinking-Desk`.
  Debe actualizarse en un cambio de código separado y probarse el valor por defecto.
- Quedan comentarios y cadenas que mencionan la barra superior eliminada, por ejemplo
  `explorer.noSource`, `graph.noSource` y varios `badge.*`. Las claves `topbar.*` se
  conservan como identificadores aunque varios controles ya están en la sidebar o en
  la barra de pestañas.
- CSS conserva reglas de `input[type="color"]` y definiciones de `--bg-topbar` aunque
  el selector de acento y la barra superior ya no existen.
- `<html lang="es">` es estático y `TD.i18n.apply()` no actualiza el atributo `lang`
  al cambiar de idioma.
- La edición se limita a archivos Markdown existentes en GitHub y carpetas locales con
  File System Access API: faltan crear, renombrar, mover, borrar, editar otros formatos y
  escribir en GitLab o mediante `webkitdirectory`.
- `canWrite()` no garantiza permisos efectivos: GitHub detecta presencia de token y el
  proveedor local, presencia de los métodos de permiso. La acción puede mostrarse con un
  PAT de solo lectura o un permiso todavía no concedido; el guardado falla entonces con un
  error específico.
- Los tokens `space` entre bloques inline se preservan, pero no tienen textarea propio. La
  equivalencia visual de renderizar cada bloque por separado frente a toda la nota no se ha
  comprobado para toda la sintaxis de Marked. El editor inline tampoco atrapa el foco como
  un modal ni restaura explícitamente el foco al cerrar; sí ofrece botones de bloque
  accesibles por teclado y contiene sus atajos en la pestaña activa.
- Las pruebas reales de v0.3.98 y v0.3.99 crearon commits correctamente, pero detectaron
  problemas de refresco. Ni la corrección v0.4.100, la edición híbrida y local de
  v0.5.101 ni la edición directa de v0.5.102 se han validado todavía en un navegador real,
  contra GitHub o con File System Access API.
- No existe una suite automatizada versionada ni validación visual real automatizada.
  Las 41 comprobaciones de v0.5.101 y las 13 de integración de v0.5.102 son scripts
  temporales con DOM, proveedores, handles y almacenes simulados; los 28 casos de
  v0.5.102 usan Marked real, pero tampoco sustituyen una prueba visual o de escritura.
  Las pruebas con D3 real citadas arriba corresponden a v0.3.83; la revisión visual y de
  permisos en navegador queda pendiente, como se describe en la sección 10.
