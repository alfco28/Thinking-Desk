# Thinking Desk · Graph Notes App

Aplicación web estática (HTML/CSS/JS puro, sin paso de build) para navegar por una
carpeta de notas Markdown con un explorador de archivos, pestañas de nota y una vista
de **grafo dirigido por fuerzas** con los enlaces entre notas. Todo se ejecuta
**enteramente en el navegador del usuario**: no hay ningún backend, así que se puede
publicar tal cual en GitHub Pages.

## Fuentes de notas

La app lee las notas de una de estas tres fuentes (botón «Fuente», arriba a la derecha):

- **Carpeta local**: abre cualquier carpeta del ordenador, al estilo VS Code.
  - En Chrome/Edge usa la File System Access API: la carpeta se recuerda entre
    sesiones (handle guardado en IndexedDB, solo con tu permiso).
  - En el resto de navegadores (incluido Safari) usa el selector de carpeta estándar
    (`<input webkitdirectory>`): funciona igual, pero hay que volver a elegirla al
    recargar la página.
  - La carpeta elegida **es** la raíz: el explorador no puede subir de ahí.
  - Modo 100 % local: con una carpeta local activa la app **no realiza ninguna petición
    de red** (un guardián bloquea cualquier fetch http/https), las imágenes externas de
    las notas se bloquean y la barra superior muestra un candado con «sin red». Tus notas
    no salen del dispositivo.
- **Repositorio de GitHub**: público o privado.
  - Los públicos se leen por `raw.githubusercontent.com` (sin token y sin límite de
    peticiones).
  - Los privados necesitan un token personal (PAT fine-grained con `contents: read`).
    El token solo se guarda en el localStorage del navegador y solo se envía a
    `api.github.com`; se puede revocar cuando quieras desde los ajustes de GitHub.
  - También se puede fijar el repo por URL:
    `?source=github&owner=…&repo=…&branch=…&root=notes`
- **Proyecto de GitLab**: cualquier instancia (gitlab.com o self-hosted), público o
  privado.
  - Se lee con la API v4 (`/api/v4`): árbol del proyecto paginado (`repository/tree`) y
    archivos en crudo por `repository/files/:path/raw`.
  - Los proyectos públicos no necesitan token; los privados usan un personal access token
    con permiso `read_api`, enviado solo como cabecera `PRIVATE-TOKEN` al host de la
    instancia. El token solo se guarda en el localStorage del navegador.
  - También se puede fijar el proyecto por URL:
    `?source=gitlab&host=gitlab.com&project=owner%2Frepo&branch=…&root=notes`

En todos los casos las rutas internas de la app son relativas a la raíz de la fuente (la
carpeta elegida, o la carpeta de notas dentro del repo).

## Vistas

- **Barra superior**: botón de menú (oculta/muestra la sidebar), insignia con la fuente
  activa (clic para cambiar de fuente y ajustar la app), **buscador global** (busca en el
  título y en el contenido de todas las notas; Enter abre el primer resultado y las
  coincidencias se resaltan dentro de la nota abierta), botón de recarga y botón de
  ajustes.
- **Sidebar**: explorador de archivos con la raíz en la fuente; las carpetas se pliegan y
  despliegan con su chevron, a la derecha de cada fila aparece el tamaño (del archivo, o el
  total acumulado en las carpetas) y las carpetas abiertas muestran líneas de árbol hasta
  su contenido.
- **Ajustes** (en el mismo modal de la fuente): tema (automático del dispositivo, claro u
  oscuro), idioma (inglés británico por defecto, o español) y color de énfasis (naranja por
  defecto), además del selector de carpeta local y los formularios de GitHub y GitLab.
- **Pestañas** (área principal, botón `+`):
  - **Nota Markdown**: la nota renderizada (marked + DOMPurify) o en texto plano. Los
    enlaces internos a otras notas `.md` se abren en pestañas; las imágenes y otros
    archivos se resuelven respecto a la nota. Las pestañas se reordenan arrastrándolas
    (drag and drop) y el orden se recuerda entre sesiones.
  - **Vista de grafo**: cada nota `.md` es un nodo; las aristas son enlaces Markdown
    `[texto](nota.md)` y wikilinks `[[Nota]]`. Clic en un nodo para abrirlo, doble clic
    para centrarlo, arrastrar un nodo para moverlo, arrastrar el fondo para desplazarse,
    rueda del ratón para zoom, pasar el ratón para resaltar vecinos, y caja de búsqueda
    para localizar y centrar notas. La vista ocupa todo el espacio de su pestaña.

## Publicar en GitHub Pages

1. Haz el repositorio **público** (Settings → General → Danger Zone → Change visibility
   → Public).
2. Settings → Pages → Deploy from a branch → rama `main`, carpeta `/ (root)`.
3. La app quedará servida en `https://<owner>.github.io/Thinking-Desk-Graph-Notes-App/`.

Abre la URL y elige la fuente con el botón «Fuente» (por defecto sugiere este mismo
repo, raíz `notes/`, que contiene notas de ejemplo para probar).

## Estructura del proyecto

```
index.html          estructura de la app
css/style.css       estilos y tema claro/oscuro/automático
js/config.js        namespace, almacenamiento, iconos SVG y estado de la UI
js/i18n.js          textos de la UI: inglés británico por defecto y ~30 idiomas más (de España y de Europa), con fallback a inglés
js/source.js        fuentes de notas: GitHub, GitLab y carpeta local
js/links.js         parseo de wikilinks y enlaces Markdown
js/explorer.js      árbol de archivos de la sidebar
js/tabs.js          barra de pestañas (drag & drop) y persistencia
js/markdown_tab.js  vista de nota (bonita / texto plano)
js/graph_tab.js     vista de grafo con D3
js/search.js        buscador global (título y contenido) de la barra superior
js/main.js          arranque, modal de fuente y selector rápido de notas
vendor/             DOMPurify, marked y D3 vendorizados (sin CDN)
notes/              notas de ejemplo
```

## Navegadores soportados

- Fuente GitHub: cualquier navegador moderno.
- Carpeta local: Chrome/Edge 86+ la recuerdan entre sesiones (File System Access API).
  En Safari 14.1+ y otros navegadores funciona con el selector `webkitdirectory`, pero
  hay que volver a elegir la carpeta tras cada recarga. En navegación privada el guardado
  local es best-effort: la app sigue funcionando, solo que no recuerda el estado entre
  sesiones.
- Para máxima compatibilidad se evita `for await` y APIs recientes; el redimensionado del
  grafo usa ResizeObserver cuando existe y, si no, el evento `resize` de la ventana.
- En móviles y tablets en vertical la app usa la **versión móvil**: la sidebar ocupa todo el
  ancho de la pantalla, está oculta por defecto y se cierra sola al abrir una nota; la barra
  superior se compacta (sin título, buscador a ancho completo) y los modales se abren como
  hoja inferior. En tablets en horizontal y en ordenadores se ve la versión de escritorio.
  La detección usa `matchMedia` (`max-width: 900px` o puntero táctil en vertical) y reacciona
  al girar la pantalla.

## Seguridad y privacidad

- El Markdown renderizado se sanitiza con DOMPurify antes de inyectarse en el DOM.
- Las librerías van vendorizadas en `vendor/`, sin CDN.
- Con carpeta local activa no se realiza ninguna petición de red (guardián que bloquea
  cualquier fetch http/https) y se bloquean las imágenes externas de las notas; solo se
  usa localStorage/IndexedDB del propio navegador.
- El token de GitHub solo sale del navegador hacia `api.github.com` y el de GitLab solo
  hacia el host de la instancia indicada; usa tokens con el mínimo permiso necesario
  (`contents: read` / `read_api`) y revócalos cuando ya no los necesites.

## Créditos y licencias

- **Iconos de la interfaz**: [Lucide](https://lucide.dev), licencia ISC, Copyright (c) 2026 Lucide Icons and Contributors; los iconos derivados de Feather son Copyright (c) Cole Bemis 2013-2022 (MIT). Texto completo de la licencia: https://github.com/lucide-icons/lucide/blob/main/LICENSE
- **Librerías vendorizadas** en `vendor/` (DOMPurify, marked y D3): cada una con su propia licencia, según su proyecto.
