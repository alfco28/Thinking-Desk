// Note sources ("proveedores"). The rest of the app only talks to the active
// provider through this common interface, and every path is relative to the
// source root (the picked folder, or the notes root inside the repo):
//
//   provider.kind        'github' | 'local'
//   provider.label       short text for the top bar badge
//   provider.rootLabel   text for the sidebar header (e.g. "notes/")
//   provider.sourceId    prefix for the note-content cache keys
//   provider.listFiles(force)   -> [{ path, size, sha, ... }]
//   provider.listNotes(force)   -> same, filtered to .md
//   provider.readText(path, force) -> string (Markdown source)
//   provider.mediaUrl(path)     -> Promise<string> URL usable in <img>/links
//
// Two implementations:
//   - GitHub repo via the REST API (public: raw.githubusercontent.com for file
//     contents, no rate limit; private: token in the Authorization header).
//   - Local folder via the File System Access API (showDirectoryPicker, handle
//     persisted in IndexedDB so it survives reloads), with a <input
//     webkitdirectory> fallback for browsers without that API.
window.TD = window.TD || {};

TD.sources = (function () {
    var active = null;

    function set(provider, meta) {
        active = provider;
        TD.setSavedSource(meta);
    }

    function get() {
        return active;
    }

    // ---------- tiny IndexedDB wrapper (only used to persist the folder handle) ----------

    function idbOpen() {
        return new Promise(function (resolve, reject) {
            var req = indexedDB.open('tdgna', 1);
            req.onupgradeneeded = function () { req.result.createObjectStore('kv'); };
            req.onsuccess = function () { resolve(req.result); };
            req.onerror = function () { reject(req.error); };
        });
    }

    async function idbSet(key, value) {
        try {
            var db = await idbOpen();
            await new Promise(function (resolve, reject) {
                var tx = db.transaction('kv', 'readwrite');
                tx.objectStore('kv').put(value, key);
                tx.oncomplete = function () { resolve(); };
                tx.onerror = function () { reject(tx.error); };
            });
        } catch (err) {
            // IDB unavailable: the folder simply won't be remembered after a reload.
        }
    }

    async function idbGet(key) {
        try {
            var db = await idbOpen();
            return await new Promise(function (resolve, reject) {
                var tx = db.transaction('kv', 'readonly');
                var req = tx.objectStore('kv').get(key);
                req.onsuccess = function () { resolve(req.result); };
                req.onerror = function () { reject(req.error); };
            });
        } catch (err) {
            return undefined;
        }
    }

    function sortByPath(a, b) {
        return a.path.localeCompare(b.path, 'es');
    }

    function isMd(path) {
        return /\.md$/i.test(path);
    }

    // ---------- GitHub provider ----------

    function github(cfg, token) {
        var treePromise = null;
        var filesCache = null;
        var prefix = cfg.notesRoot ? cfg.notesRoot + '/' : '';
        var sourceId = 'gh:' + cfg.owner + '/' + cfg.repo + '@' + cfg.branch + ':' + (cfg.notesRoot || '');

        function encodePath(path) {
            return path.split('/').map(encodeURIComponent).join('/');
        }

        function rawUrl(repoPath) {
            return 'https://raw.githubusercontent.com/' + cfg.owner + '/' + cfg.repo + '/' +
                encodeURIComponent(cfg.branch) + '/' + encodePath(repoPath);
        }

        function apiHeaders(accept) {
            var h = {
                'Accept': accept || 'application/vnd.github+json',
                'X-GitHub-Api-Version': '2022-11-28'
            };
            if (token) {
                h['Authorization'] = 'Bearer ' + token;
            }
            return h;
        }

        // fetch wrapper that turns HTTP errors into friendly Spanish messages.
        async function apiFetch(path, accept) {
            var url = 'https://api.github.com/repos/' + cfg.owner + '/' + cfg.repo + '/' + path;
            var res = await fetch(url, { headers: apiHeaders(accept) });
            if (!res.ok) {
                var msg;
                if (res.status === 401) {
                    msg = 'Token no válido o caducado (401). Revísalo en «Fuente de las notas» (barra superior).';
                } else if (res.status === 403) {
                    var remaining = res.headers.get('X-RateLimit-Remaining');
                    msg = remaining === '0'
                        ? 'Límite de peticiones de la API de GitHub agotado (403). Prueba más tarde o introduce un token.'
                        : 'Acceso denegado (403). Si el repositorio es privado, introduce un token con permiso «contents: read».';
                } else if (res.status === 404) {
                    msg = token
                        ? 'Repositorio o ruta no encontrado (404) con ese token. Comprueba owner/repo/rama.'
                        : 'Repositorio no encontrado (404). Si es privado, introduce un token en «Fuente de las notas» (barra superior).';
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
        async function getTree(force) {
            if (treePromise && !force) {
                return treePromise;
            }
            treePromise = (async function () {
                var res = await apiFetch('git/trees/' + encodeURIComponent(cfg.branch) + '?recursive=1');
                var json = await res.json();
                var entries = new Map();
                (json.tree || []).forEach(function (item) {
                    entries.set(item.path, { type: item.type, sha: item.sha, size: item.size });
                });
                return { sha: json.sha, truncated: !!json.truncated, entries: entries };
            })();
            return treePromise;
        }

        // All blobs under the notes root, with paths relative to that root.
        async function listFiles(force) {
            if (filesCache && !force) {
                return filesCache;
            }
            var tree = await getTree(force);
            var out = [];
            tree.entries.forEach(function (entry, repoPath) {
                if (entry.type === 'blob' && repoPath.indexOf(prefix) === 0 && repoPath.length > prefix.length) {
                    out.push({
                        path: repoPath.slice(prefix.length),
                        repoPath: repoPath,
                        sha: entry.sha,
                        size: entry.size
                    });
                }
            });
            out.sort(sortByPath);
            filesCache = out;
            return out;
        }

        async function listNotes(force) {
            return (await listFiles(force)).filter(function (f) { return isMd(f.path); });
        }

        function findFile(path) {
            var files = filesCache || [];
            for (var i = 0; i < files.length; i++) {
                if (files[i].path === path) {
                    return files[i];
                }
            }
            return null;
        }

        async function readText(path, force) {
            var files = await listFiles();
            var f = findFile(path);
            if (!f) {
                throw new Error('El archivo no está en el índice: ' + path);
            }
            var cacheKey = 'tdgna_file_' + sourceId + '_' + path;
            if (!force) {
                var cached = TD.store.get(cacheKey, null);
                if (cached && cached.sha === f.sha) {
                    return cached.text;
                }
            }
            var text;
            if (token) {
                // Private repo: contents API with a raw Accept header (rate-limited, authenticated).
                var res = await apiFetch('contents/' + encodePath(f.repoPath) + '?ref=' + encodeURIComponent(cfg.branch), 'application/vnd.github.raw');
                text = await res.text();
            } else {
                // Public repo: raw.githubusercontent.com is not rate-limited.
                var raw = await fetch(rawUrl(f.repoPath));
                if (!raw.ok) {
                    var err = new Error('No se pudo descargar ' + path + ' (HTTP ' + raw.status + ').');
                    err.status = raw.status;
                    throw err;
                }
                text = await raw.text();
            }
            TD.store.set(cacheKey, { sha: f.sha, text: text });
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

        async function mediaUrl(path) {
            var files = await listFiles();
            var f = findFile(path);
            if (!f) {
                return '';
            }
            if (!token) {
                return rawUrl(f.repoPath);
            }
            // Private repo: blob data URL through the API.
            var res = await apiFetch('git/blobs/' + f.sha);
            var json = await res.json();
            var base64 = (json.content || '').replace(/\n/g, '');
            return 'data:' + mimeByExt(path) + ';base64,' + base64;
        }

        return {
            kind: 'github',
            label: cfg.owner + '/' + cfg.repo + '@' + cfg.branch,
            rootLabel: (cfg.notesRoot || '(raíz)') + '/',
            sourceId: sourceId,
            listFiles: listFiles,
            listNotes: listNotes,
            readText: readText,
            mediaUrl: mediaUrl
        };
    }

    // ---------- Local folder provider (File System Access API) ----------

    function localFromHandle(rootHandle, dirName) {
        var handles = new Map(); // root-relative path -> FileSystemFileHandle
        var filesCache = null;

        async function walk(force) {
            if (filesCache && !force) {
                return filesCache;
            }
            handles.clear();
            // Plain async-iterator loop (no "for await") for maximum compatibility.
            async function recurse(dir, prefix) {
                var it = dir.entries();
                while (true) {
                    var step = await it.next();
                    if (step.done) {
                        break;
                    }
                    var name = step.value[0];
                    var entry = step.value[1];
                    var p = prefix ? prefix + '/' + name : name;
                    if (entry.kind === 'directory') {
                        await recurse(entry, p);
                    } else {
                        handles.set(p, entry);
                    }
                }
            }
            await recurse(rootHandle, '');
            var out = [];
            for (var pair of handles.entries()) {
                var f = await pair[1].getFile();
                out.push({ path: pair[0], size: f.size, sha: f.size + ':' + f.lastModified });
            }
            out.sort(sortByPath);
            filesCache = out;
            return out;
        }

        return {
            kind: 'local',
            label: dirName,
            rootLabel: dirName + '/',
            sourceId: 'local:' + dirName,
            listFiles: walk,
            listNotes: async function (force) {
                return (await walk(force)).filter(function (f) { return isMd(f.path); });
            },
            readText: async function (path) {
                var h = handles.get(path);
                if (!h) {
                    throw new Error('El archivo ya no está en la carpeta: ' + path);
                }
                return (await h.getFile()).text();
            },
            mediaUrl: async function (path) {
                var h = handles.get(path);
                if (!h) {
                    return '';
                }
                return URL.createObjectURL(await h.getFile());
            }
        };
    }

    // ---------- Local folder provider (webkitdirectory fallback) ----------

    function localFromFiles(fileList, topName) {
        var map = new Map(); // root-relative path -> File
        var files = [];
        Array.from(fileList).forEach(function (file) {
            var rel = file.webkitRelativePath || file.name;
            var parts = rel.split('/');
            parts.shift(); // drop the top folder name: paths become root-relative
            var p = parts.join('/');
            if (!p) {
                return;
            }
            map.set(p, file);
            files.push({ path: p, size: file.size, sha: file.size + ':' + file.lastModified });
        });
        files.sort(sortByPath);
        return {
            kind: 'local',
            label: topName,
            rootLabel: topName + '/',
            sourceId: 'local:' + topName,
            listFiles: async function () { return files; },
            listNotes: async function () {
                return files.filter(function (f) { return isMd(f.path); });
            },
            readText: async function (path) {
                var f = map.get(path);
                if (!f) {
                    throw new Error('El archivo ya no está en la carpeta: ' + path);
                }
                return f.text();
            },
            mediaUrl: async function (path) {
                var f = map.get(path);
                return f ? URL.createObjectURL(f) : '';
            }
        };
    }

    // ---------- Picking / resuming a local folder ----------

    function pickViaInput() {
        return new Promise(function (resolve, reject) {
            var input = document.getElementById('folder-input');
            input.value = '';
            input.onchange = function () {
                var files = input.files;
                if (!files || !files.length) {
                    var e = new Error('No se eligió ninguna carpeta.');
                    e.name = 'AbortError';
                    reject(e);
                    return;
                }
                var top = (files[0].webkitRelativePath || files[0].name).split('/')[0];
                resolve(localFromFiles(files, top));
            };
            input.oncancel = function () {
                var e = new Error('cancelled');
                e.name = 'AbortError';
                reject(e);
            };
            // Safari 16.4+ fires the 'cancel' event on the file input.
            input.addEventListener('cancel', function () {
                var e = new Error('cancelled');
                e.name = 'AbortError';
                reject(e);
            }, { once: true });
            input.click();
        });
    }

    // Ask the user for a local folder and return a provider for it. With the
    // File System Access API the handle is persisted in IndexedDB; otherwise
    // the webkitdirectory input is used (not persistable across reloads).
    async function pickLocalFolder() {
        if (window.showDirectoryPicker) {
            var handle = await window.showDirectoryPicker({ id: 'tdgna-notes', mode: 'read' });
            var perm = await handle.queryPermission({ mode: 'read' });
            if (perm !== 'granted') {
                perm = await handle.requestPermission({ mode: 'read' });
            }
            if (perm !== 'granted') {
                var e = new Error('Permiso de lectura denegado.');
                e.name = 'NotAllowedError';
                throw e;
            }
            await idbSet('dirHandle', handle);
            await idbSet('dirName', handle.name);
            return localFromHandle(handle, handle.name);
        }
        return pickViaInput();
    }

    // Try to resume the folder saved in IndexedDB. Returns { provider } when the
    // permission is still granted, or { needsPermission, handle, name } when the
    // user must grant it again from a click.
    async function resumeLocal() {
        var handle = await idbGet('dirHandle');
        if (!handle || typeof handle.queryPermission !== 'function') {
            return null;
        }
        var name = (await idbGet('dirName')) || handle.name || 'carpeta';
        var perm = await handle.queryPermission({ mode: 'read' });
        if (perm === 'granted') {
            return { provider: localFromHandle(handle, name) };
        }
        return { needsPermission: true, handle: handle, name: name };
    }

    return {
        set: set,
        get: get,
        github: github,
        localFromHandle: localFromHandle,
        localFromFiles: localFromFiles,
        pickLocalFolder: pickLocalFolder,
        resumeLocal: resumeLocal
    };
})();
