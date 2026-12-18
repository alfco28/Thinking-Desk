// Thin client for the GitHub REST API, plus the raw CDN used when no token is set.
//   - Directory listing comes from the git trees API (one call, recursive).
//   - File contents come from raw.githubusercontent.com when the repo is public
//     (no rate limit) and from the contents API when a token is configured.
//   - Note contents are cached in localStorage keyed by the blob sha from the tree,
//     so only notes that actually changed are re-downloaded.
window.TD = window.TD || {};

TD.api = (function () {
    var cfg = null;
    var treePromise = null;

    function config() {
        if (!cfg) {
            cfg = TD.loadConfig();
        }
        return cfg;
    }

    // Force a reload of the cached config (used after saving the settings).
    function reloadConfig() {
        cfg = TD.loadConfig();
        treePromise = null;
    }

    function token() {
        return TD.getToken();
    }

    function hasToken() {
        return !!token();
    }

    function apiHeaders(accept) {
        var h = {
            'Accept': accept || 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28'
        };
        if (token()) {
            h['Authorization'] = 'Bearer ' + token();
        }
        return h;
    }

    // Percent-encode every path segment (spaces, accents, etc.).
    function encodePath(path) {
        return path.split('/').map(encodeURIComponent).join('/');
    }

    function rawUrl(path) {
        var c = config();
        return 'https://raw.githubusercontent.com/' + c.owner + '/' + c.repo + '/' +
            encodeURIComponent(c.branch) + '/' + encodePath(path);
    }

    // fetch wrapper for the GitHub API that turns HTTP errors into friendly
    // Spanish messages (with the status code attached for the caller).
    async function apiFetch(path, accept) {
        var c = config();
        var url = 'https://api.github.com/repos/' + c.owner + '/' + c.repo + '/' + path;
        var res = await fetch(url, { headers: apiHeaders(accept) });
        if (!res.ok) {
            var msg;
            if (res.status === 401) {
                msg = 'Token no válido o caducado (401). Revísalo en Configuración.';
            } else if (res.status === 403) {
                var remaining = res.headers.get('X-RateLimit-Remaining');
                msg = remaining === '0'
                    ? 'Límite de peticiones de la API de GitHub agotado (403). Prueba más tarde o introduce un token.'
                    : 'Acceso denegado (403). Si el repositorio es privado, introduce un token con permiso «contents: read».';
            } else if (res.status === 404) {
                msg = hasToken()
                    ? 'Repositorio o ruta no encontrado (404) con ese token. Comprueba owner/repo/rama en Configuración.'
                    : 'Repositorio no encontrado (404). Si es privado, introduce un token en Configuración.';
            } else {
                msg = 'Error ' + res.status + ' de la API de GitHub.';
            }
            var err = new Error(msg);
            err.status = res.status;
            throw err;
        }
        return res;
    }

    // Recursive tree of the configured branch, cached for the session.
    // Returns { sha, truncated, entries: Map<path, {type, sha, size}> }.
    async function getTree(force) {
        if (treePromise && !force) {
            return treePromise;
        }
        var c = config();
        treePromise = (async function () {
            var res = await apiFetch('git/trees/' + encodeURIComponent(c.branch) + '?recursive=1');
            var json = await res.json();
            var entries = new Map();
            (json.tree || []).forEach(function (item) {
                entries.set(item.path, { type: item.type, sha: item.sha, size: item.size });
            });
            return { sha: json.sha, truncated: !!json.truncated, entries: entries };
        })();
        return treePromise;
    }

    // All blobs under the notes root: [{ path, sha, size }] (path relative to the repo root).
    async function listFiles(force) {
        var c = config();
        var tree = await getTree(force);
        var prefix = c.notesRoot ? c.notesRoot + '/' : '';
        var files = [];
        tree.entries.forEach(function (entry, path) {
            if (entry.type === 'blob' && path.indexOf(prefix) === 0 && path.length > prefix.length) {
                files.push({ path: path, sha: entry.sha, size: entry.size });
            }
        });
        files.sort(function (a, b) { return a.path.localeCompare(b.path, 'es'); });
        return files;
    }

    // Only the Markdown notes under the notes root.
    async function listNotes(force) {
        var files = await listFiles(force);
        return files.filter(function (f) { return /\.md$/i.test(f.path); });
    }

    // Raw text of a note, using the localStorage cache when the blob sha matches.
    async function getNoteText(path, force) {
        var tree = await getTree();
        var entry = tree.entries.get(path);
        if (!entry) {
            throw new Error('El archivo no está en el índice: ' + path);
        }
        if (!force) {
            var cached = TD.store.get('tdgna_file_' + path, null);
            if (cached && cached.sha === entry.sha) {
                return cached.text;
            }
        }
        var text;
        if (hasToken()) {
            // Private repo: the contents API with a raw Accept header (rate-limited, but authenticated).
            var res = await apiFetch('contents/' + encodePath(path) + '?ref=' + encodeURIComponent(config().branch), 'application/vnd.github.raw');
            text = await res.text();
        } else {
            // Public repo: raw.githubusercontent.com is not rate-limited.
            var raw = await fetch(rawUrl(path));
            if (!raw.ok) {
                var err = new Error('No se pudo descargar ' + path + ' (HTTP ' + raw.status + ').');
                err.status = raw.status;
                throw err;
            }
            text = await raw.text();
        }
        TD.store.set('tdgna_file_' + path, { sha: entry.sha, text: text });
        return text;
    }

    function mimeByExt(path) {
        var ext = (path.split('.').pop() || '').toLowerCase();
        return {
            png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
            webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon',
            pdf: 'application/pdf'
        }[ext] || 'application/octet-stream';
    }

    // Data URL for a media blob (images in notes when the repo is private and a
    // token is set, since raw.githubusercontent.com would 404 without auth).
    async function getBlobDataUrl(path, sha) {
        var res = await apiFetch('git/blobs/' + sha);
        var json = await res.json();
        var base64 = (json.content || '').replace(/\n/g, '');
        return 'data:' + mimeByExt(path) + ';base64,' + base64;
    }

    // Remove every cached note (used by the reload button); the tree is re-fetched.
    function clearCaches() {
        try {
            var doomed = [];
            for (var i = 0; i < localStorage.length; i++) {
                var key = localStorage.key(i);
                if (key && key.indexOf('tdgna_file_') === 0) {
                    doomed.push(key);
                }
            }
            doomed.forEach(function (key) { localStorage.removeItem(key); });
        } catch (err) {
            // Ignore.
        }
        treePromise = null;
    }

    return {
        config: config,
        reloadConfig: reloadConfig,
        token: token,
        hasToken: hasToken,
        rawUrl: rawUrl,
        getTree: getTree,
        listFiles: listFiles,
        listNotes: listNotes,
        getNoteText: getNoteText,
        getBlobDataUrl: getBlobDataUrl,
        clearCaches: clearCaches
    };
})();
