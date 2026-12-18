# Thinking Desk Graph Notes App

App web estática (HTML + CSS + JS puros, sin build) para leer las notas Markdown
de un repositorio de GitHub y verlas de dos formas:

- **Pestañas Markdown**: cada nota se abre en una pestaña y se puede ver bonita
  (renderizada con `marked` y saneada con DOMPurify) o como texto plano. De
  momento no hay edición. Los enlaces internos entre notas (Markdown relativos a
  `.md` y wikilinks `[[Nota]]`) abren la nota en otra pestaña.
- **Vista de grafo**: grafo dirigido por fuerzas (D3) con todas las notas de la
  carpeta raíz. Clic en un nodo abre la nota, doble clic centra el nodo,
  arrastrar mueve nodos, rueda del ratón hace zoom, arrastrar el fondo desplaza,
  pasar el ratón resalta vecinos y hay un buscador para localizar notas.

La barra lateral muestra el explorador de archivos **raíz en `notes/`** (no se
puede subir de ahí) y se puede ocultar con el botón ☰.

## Cómo se leen las notas

La app no copia las notas: las lee en tiempo real con la API de GitHub.

- **Repo público**: sin token, usando `raw.githubusercontent.com` para los
  contenidos (sin límite de peticiones) y un único llamado al árbol del repo
  para el índice.
- **Repo privado**: hace falta un token personal (PAT fine-grained con permiso
  `contents: read`), que la app guarda solo en el `localStorage` del navegador
  (Configuración ⚙).

Los contenidos descargados se cachean en `localStorage` por su sha, de modo que
solo se re-descargan las notas que cambian. El botón ⟳ borra la caché y recarga.

## Configuración

Por defecto lee `alfco28/Thinking-Desk-Graph-Notes-App`, rama `main`, carpeta
`notes/` (ver `js/config.js`). Se puede cambiar sin tocar el código:

- en la app: botón ⚙ (se guarda en `localStorage`), o
- por URL: `?owner=…&repo=…&branch=…&root=…` (por ejemplo
  `?repo=notas&root=thinking-desk` para apuntar a otro repo).

## Publicar en GitHub Pages

1. Haz el repositorio público (o usa un plan que permita Pages en repos
   privados).
2. Settings → Pages → *Deploy from a branch* → rama `main`, carpeta `/(root)`.
3. La app quedará en `https://<usuario>.github.io/<repo>/`.

## Estructura

```
index.html          # página única
css/style.css       # estilos y tema claro/oscuro (automático o manual)
js/config.js        # configuración y almacenamiento local
js/github_api.js    # cliente de la API de GitHub + caché por sha
js/links.js         # resolución de rutas y extracción de enlaces entre notas
js/explorer.js      # explorador de archivos de la barra lateral
js/tabs.js          # pestañas
js/markdown_tab.js  # pestaña de nota (bonita / texto plano)
js/graph_tab.js     # pestaña de vista de grafo (D3)
js/main.js          # arranque, ajustes y selector rápido de notas
vendor/             # librerías vendorizadas (DOMPurify, marked, D3)
notes/              # notas de prueba que la app lee por defecto
```

## Limitaciones actuales

- Sin edición de notas (solo lectura).
- Los enlaces entre notas se detectan en enlaces Markdown inline
  `[t](ruta.md)` y wikilinks `[[…]]`; no en enlaces de referencia
  (`[t][id]`) ni en bloques de código.
- Las imágenes relativas se resuelven contra el repo (raw público o data URL
  con token).
