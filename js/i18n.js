// Internationalisation (i18n). The default language is British English
// ('en-GB'); many more languages are available (see the langs list below) and
// any key missing in the chosen language falls back to British English. The
// choice is persisted in localStorage ('tdgna_lang') and changed in the
// settings modal; the app then reloads so every string is re-rendered.
//
// Usage:
//   TD.t('key', { name: value })  -> localised string, {name} interpolated
//   TD.i18n.apply(root)           -> fills [data-i18n] (textContent),
//                                    [data-i18n-title] (title),
//                                    [data-i18n-ph] (placeholder) and
//                                    [data-i18n-html] (innerHTML)
window.TD = window.TD || {};

TD.i18n = (function () {
    var dicts = {
        'en-GB': {
            "app.title": "Thinking Desk · Notes",
            "topbar.toggleSidebar": "Show or hide the file explorer",
            "topbar.openFolder": "Open a local folder from this computer",
            "topbar.reload": "Reload the note index from the current source",
            "topbar.theme": "Theme: automatic, light or dark",
            "topbar.source": "Note source and settings",
            "topbar.searchPh": "Search notes (title and content)…",
            "badge.choose": "Choose note source…",
            "badge.offline": " · offline",
            "badge.title": "Current source: {label} (root: {root}). Click to change source.",
            "badge.titleLocal": "Current source: {label} (root: {root}). Local mode: no network requests are made. Click to change source.",
            "badge.noSourceTitle": "Click to choose where to read notes from (local folder or Git repository).",
            "menu.graph": "Graph view",
            "menu.pickNote": "Choose a note…",
            "settings.title": "Note source and settings",
            "settings.hintHtml": "The app runs entirely in your browser: there is no intermediate server. Choose a <strong>local folder</strong> (VS Code style) or a <strong>Git repository</strong> (GitHub or GitLab; public, or private with a personal token). Appearance and language are configured below.",
            "settings.appearance": "Appearance and language",
            "settings.theme": "Theme",
            "settings.themeAuto": "Device default",
            "settings.themeLight": "Light",
            "settings.themeDark": "Dark",
            "settings.language": "Language",
            "settings.accent": "Accent colour",
            "source.local": "Local folder",
            "source.localHintHtml": "In Chrome/Edge the File System Access API is used and the folder is remembered between sessions (stored in IndexedDB, only with your permission). In other browsers (including Safari) the standard folder picker is used: it works the same, but the folder must be picked again after a reload. The chosen folder <strong>is</strong> the root: the explorer cannot go above it. In local mode the app makes <strong>no network requests at all</strong>.",
            "source.pickFolder": "Choose folder…",
            "source.reopenFolder": "Reopen «{name}» (asks for permission again)…",
            "source.pickHint": "Choose a folder…",
            "source.cancelled": "Selection cancelled.",
            "source.permissionDenied": "Read permission denied.",
            "source.noFolder": "No folder was chosen.",
            "source.github": "GitHub repository",
            "source.githubHintHtml": "The token (fine-grained PAT with <em>contents: read</em>) is stored only in this browser (localStorage) and is only ever sent to <code>api.github.com</code>. The repo can also be fixed via URL: <code>?source=github&amp;owner=…&amp;repo=…&amp;branch=…&amp;root=…</code>",
            "source.gitlab": "GitLab project",
            "source.gitlabHintHtml": "The token (personal access token with <em>read_api</em>) is stored only in this browser (localStorage) and is only ever sent to the instance host. The project can also be fixed via URL: <code>?source=gitlab&amp;host=…&amp;project=owner%2Frepo&amp;branch=…&amp;root=…</code>",
            "source.host": "Instance host",
            "source.owner": "Owner",
            "source.repo": "Repository",
            "source.project": "Project (path with /, or numeric ID)",
            "source.branch": "Branch",
            "source.root": "Notes root folder inside the repo",
            "source.tokenGithub": "GitHub token (optional; required for private repos)",
            "source.tokenGitlab": "GitLab token (optional; required for private projects)",
            "source.connect": "Connect",
            "source.test": "Test connection",
            "source.defaults": "Default values",
            "source.close": "Close",
            "source.connecting": "Connecting…",
            "source.testing": "Testing connection…",
            "source.okFiles": "OK: {files} files ({notes} notes) in {root}/",
            "source.okTest": "OK: {files} files ({notes} notes) in {root}/. Press «Connect» to use it.",
            "explorer.noSource": "Choose a note source (top-bar button) to start.",
            "explorer.noFiles": "No files in {root}",
            "explorer.onlyMd": "Only Markdown notes (.md) can be opened",
            "tabs.graph": "Graph",
            "tabs.closeTab": "Close tab",
            "tabs.graphTip": "Graph view of the notes",
            "note.pretty": "Pretty",
            "note.raw": "Plain text",
            "note.reload": "Reload",
            "note.loading": "Loading {path}…",
            "note.imgBlocked": "(external image blocked in local mode)",
            "graph.searchPh": "Search note… (Enter centres the first)",
            "graph.loading": "Loading notes…",
            "graph.stats": "{nodes} notes · {edges} links",
            "graph.noSource": "Choose a note source first (top-bar button).",
            "quickpick.title": "Open note",
            "quickpick.ph": "Type to filter…",
            "quickpick.empty": "No results",
            "err.tokenInvalid": "Invalid or expired token (401). Check it in the note source settings.",
            "err.rateGithub": "GitHub API rate limit exhausted (403). Try again later or enter a token.",
            "err.forbiddenGithub": "Access denied (403). If the repository is private, enter a token with «contents: read».",
            "err.notFoundToken": "Repository or path not found (404) with that token. Check owner/repo/branch.",
            "err.notFound": "Repository not found (404). If it is private, enter a token in the note source settings.",
            "err.httpGithub": "GitHub API error {status}.",
            "err.glTokenInvalid": "Invalid or expired GitLab token (401). Check it in the note source settings.",
            "err.glForbidden": "GitLab access denied (403). If the project is private, enter a token with «read_api».",
            "err.glNotFound": "GitLab project or path not found (404). Check host/project/branch.",
            "err.glHttp": "GitLab API error {status}.",
            "err.download": "Could not download {path} (HTTP {status}).",
            "err.notInIndex": "The file is not in the index: {path}",
            "err.notInFolder": "The file is no longer in the folder: {path}",
            "err.offlineBlocked": "Local source: the app makes no network requests. Blocked URL: {url}"
        },
        'es': {
            "app.title": "Thinking Desk · Notas",
            "topbar.toggleSidebar": "Mostrar u ocultar el explorador",
            "topbar.openFolder": "Abrir una carpeta local del ordenador",
            "topbar.reload": "Recargar el índice de notas desde la fuente actual",
            "topbar.theme": "Tema: automático, claro u oscuro",
            "topbar.source": "Fuente de las notas y configuración",
            "topbar.searchPh": "Buscar notas (título y contenido)…",
            "badge.choose": "Elegir fuente de notas…",
            "badge.offline": " · sin red",
            "badge.title": "Fuente actual: {label} (raíz: {root}). Clic para cambiar de fuente.",
            "badge.titleLocal": "Fuente actual: {label} (raíz: {root}). Modo local: no se realiza ninguna petición de red. Clic para cambiar de fuente.",
            "badge.noSourceTitle": "Clic para elegir de dónde leer las notas (carpeta local o repositorio Git).",
            "menu.graph": "Vista de grafo",
            "menu.pickNote": "Elegir nota…",
            "settings.title": "Fuente de las notas y configuración",
            "settings.hintHtml": "La app funciona enteramente en tu navegador: no hay ningún servidor intermedio. Elige una <strong>carpeta local</strong> (al estilo VS Code) o un <strong>repositorio Git</strong> (GitHub o GitLab; público, o privado con un token personal). La apariencia y el idioma se configuran abajo.",
            "settings.appearance": "Apariencia e idioma",
            "settings.theme": "Tema",
            "settings.themeAuto": "El del dispositivo",
            "settings.themeLight": "Claro",
            "settings.themeDark": "Oscuro",
            "settings.language": "Idioma",
            "settings.accent": "Color de énfasis",
            "lang.enGB": "English (United Kingdom)",
            "lang.es": "Español (España)",
            "source.local": "Carpeta local",
            "source.localHintHtml": "En Chrome/Edge se usa la File System Access API y la carpeta se recuerda entre sesiones (guardada en IndexedDB, solo con tu permiso). En otros navegadores (incluido Safari) se usa el selector de carpeta estándar: funciona igual, pero hay que volver a elegirla al recargar la página. La carpeta elegida <strong>es</strong> la raíz: el explorador no puede subir de ahí. En modo local la app <strong>no realiza ninguna petición de red</strong>.",
            "source.pickFolder": "Elegir carpeta…",
            "source.reopenFolder": "Reabrir «{name}» (pide permiso de nuevo)…",
            "source.pickHint": "Elige una carpeta…",
            "source.cancelled": "Selección cancelada.",
            "source.permissionDenied": "Permiso de lectura denegado.",
            "source.noFolder": "No se eligió ninguna carpeta.",
            "source.github": "Repositorio de GitHub",
            "source.githubHintHtml": "El token (PAT fine-grained con permiso <em>contents: read</em>) solo se guarda en este navegador (localStorage) y solo se envía a <code>api.github.com</code>. También se puede fijar el repo por URL: <code>?source=github&amp;owner=…&amp;repo=…&amp;branch=…&amp;root=…</code>",
            "source.gitlab": "Proyecto de GitLab",
            "source.gitlabHintHtml": "El token (personal access token con permiso <em>read_api</em>) solo se guarda en este navegador (localStorage) y solo se envía al host de la instancia. También se puede fijar el proyecto por URL: <code>?source=gitlab&amp;host=…&amp;project=owner%2Frepo&amp;branch=…&amp;root=…</code>",
            "source.host": "Host de la instancia",
            "source.owner": "Propietario",
            "source.repo": "Repositorio",
            "source.project": "Proyecto (ruta con /, o ID numérico)",
            "source.branch": "Rama",
            "source.root": "Carpeta raíz de notas dentro del repo",
            "source.tokenGithub": "Token de GitHub (opcional; necesario si el repo es privado)",
            "source.tokenGitlab": "Token de GitLab (opcional; necesario si el proyecto es privado)",
            "source.connect": "Conectar",
            "source.test": "Probar conexión",
            "source.defaults": "Valores por defecto",
            "source.close": "Cerrar",
            "source.connecting": "Conectando…",
            "source.testing": "Probando conexión…",
            "source.okFiles": "OK: {files} archivos ({notes} notas) en {root}/",
            "source.okTest": "OK: {files} archivos ({notes} notas) en {root}/. Pulsa «Conectar» para usarlo.",
            "explorer.noSource": "Elige una fuente de notas (botón de la barra superior) para empezar.",
            "explorer.noFiles": "No hay archivos en {root}",
            "explorer.onlyMd": "Solo se pueden abrir notas Markdown (.md)",
            "tabs.graph": "Grafo",
            "tabs.closeTab": "Cerrar pestaña",
            "tabs.graphTip": "Vista de grafo de las notas",
            "note.pretty": "Bonita",
            "note.raw": "Texto plano",
            "note.reload": "Recargar",
            "note.loading": "Cargando {path}…",
            "note.imgBlocked": "(imagen externa bloqueada en modo local)",
            "graph.searchPh": "Buscar nota… (Enter centra la primera)",
            "graph.loading": "Cargando notas…",
            "graph.stats": "{nodes} notas · {edges} enlaces",
            "graph.noSource": "Elige primero una fuente de notas (botón de la barra superior).",
            "quickpick.title": "Abrir nota",
            "quickpick.ph": "Escribe para filtrar…",
            "quickpick.empty": "Sin resultados",
            "err.tokenInvalid": "Token no válido o caducado (401). Revísalo en los ajustes de la fuente de notas.",
            "err.rateGithub": "Límite de peticiones de la API de GitHub agotado (403). Prueba más tarde o introduce un token.",
            "err.forbiddenGithub": "Acceso denegado (403). Si el repositorio es privado, introduce un token con permiso «contents: read».",
            "err.notFoundToken": "Repositorio o ruta no encontrado (404) con ese token. Comprueba owner/repo/rama.",
            "err.notFound": "Repositorio no encontrado (404). Si es privado, introduce un token en los ajustes de la fuente de notas.",
            "err.httpGithub": "Error {status} de la API de GitHub.",
            "err.glTokenInvalid": "Token de GitLab no válido o caducado (401). Revísalo en los ajustes de la fuente de notas.",
            "err.glForbidden": "Acceso denegado por GitLab (403). Si el proyecto es privado, introduce un token con permiso «read_api».",
            "err.glNotFound": "Proyecto o ruta de GitLab no encontrado (404). Comprueba host/proyecto/rama.",
            "err.glHttp": "Error {status} de la API de GitLab.",
            "err.download": "No se pudo descargar {path} (HTTP {status}).",
            "err.notInIndex": "El archivo no está en el índice: {path}",
            "err.notInFolder": "El archivo ya no está en la carpeta: {path}",
            "err.offlineBlocked": "Fuente local: la app no realiza peticiones de red. URL bloqueada: {url}"
        }
    };

    // Ordered list of selectable languages (native names). Only languages that
    // actually have a dictionary in `dicts` are shown in the language select.
    var langs = [
        { code: 'en-GB', name: 'English (United Kingdom)' },
        { code: 'es', name: 'Castellano (España)' },
        { code: 'gl', name: 'Galego' },
        { code: 'ca', name: 'Català' },
        { code: 'eu', name: 'Euskara' },
        { code: 'ast', name: 'Asturianu' },
        { code: 'an', name: 'Aragonés' },
        { code: 'fr', name: 'Français' },
        { code: 'de', name: 'Deutsch' },
        { code: 'it', name: 'Italiano' },
        { code: 'pt-PT', name: 'Português (Portugal)' },
        { code: 'nl', name: 'Nederlands' },
        { code: 'sv', name: 'Svenska' },
        { code: 'da', name: 'Dansk' },
        { code: 'nb', name: 'Norsk bokmål' },
        { code: 'fi', name: 'Suomi' },
        { code: 'is', name: 'Íslenska' },
        { code: 'pl', name: 'Polski' },
        { code: 'cs', name: 'Čeština' },
        { code: 'sk', name: 'Slovenčina' },
        { code: 'hu', name: 'Magyar' },
        { code: 'ro', name: 'Română' },
        { code: 'bg', name: 'Български' },
        { code: 'el', name: 'Ελληνικά' },
        { code: 'hr', name: 'Hrvatski' },
        { code: 'sr', name: 'Srpski' },
        { code: 'sl', name: 'Slovenščina' },
        { code: 'lt', name: 'Lietuvių kalba' },
        { code: 'lv', name: 'Latviešu valoda' },
        { code: 'et', name: 'Eesti keel' },
        { code: 'mt', name: 'Malti' },
        { code: 'ga', name: 'Gaeilge' },
        { code: 'cy', name: 'Cymraeg' }
    ];


    function lang() {
        return TD.store.get('tdgna_lang', 'en-GB');
    }

    function setLang(code) {
        TD.store.set('tdgna_lang', dicts[code] ? code : 'en-GB');
    }

    // Translate a key, interpolating {var} placeholders from vars.
    function t(key, vars) {
        var d = dicts[lang()] || dicts['en-GB'];
        var s = d[key];
        if (s === undefined) {
            s = dicts['en-GB'][key];
        }
        if (s === undefined) {
            return key;
        }
        if (vars) {
            Object.keys(vars).forEach(function (k) {
                s = s.split('{' + k + '}').join(String(vars[k]));
            });
        }
        return s;
    }

    // Populate the language <select> (#cfg-lang) from the langs list, keeping
    // only the languages that actually have a dictionary.
    function fillLangSelect(root) {
        var sel = (root || document).querySelector('#cfg-lang');
        if (!sel || sel.options.length) {
            return;
        }
        langs.forEach(function (l) {
            if (!dicts[l.code]) {
                return;
            }
            var opt = document.createElement('option');
            opt.value = l.code;
            opt.textContent = l.name;
            sel.appendChild(opt);
        });
    }

    // Fill every data-i18n placeholder inside root (default: the document).
    function apply(root) {
        var r = root || document;
        r.querySelectorAll('[data-i18n]').forEach(function (el) {
            el.textContent = t(el.getAttribute('data-i18n'));
        });
        r.querySelectorAll('[data-i18n-title]').forEach(function (el) {
            el.title = t(el.getAttribute('data-i18n-title'));
        });
        r.querySelectorAll('[data-i18n-ph]').forEach(function (el) {
            el.placeholder = t(el.getAttribute('data-i18n-ph'));
        });
        r.querySelectorAll('[data-i18n-html]').forEach(function (el) {
            el.innerHTML = t(el.getAttribute('data-i18n-html'));
        });
        fillLangSelect(r);
    }

    return { lang: lang, setLang: setLang, t: t, apply: apply, langs: langs, fillLangSelect: fillLangSelect };
})();

// Shortcut used all over the app.
TD.t = function (key, vars) {
    return TD.i18n.t(key, vars);
};
