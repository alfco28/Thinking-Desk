// Note sources ("proveedores"). The rest of the app only talks to the active
// provider through this common interface, and every path is relative to the
// source root (the picked folder, or the notes root inside the repo):
//
//   provider.kind        'github' | 'gitlab' | 'local'
//   provider.label       short text for the top bar badge
//   provider.rootLabel   text for the sidebar header (e.g. "notes/", or "/" at the repo root)
//   provider.sourceId    prefix for the note-content cache keys
//   provider.listFiles(force)   -> [{ path, size, sha, ... }]
//   provider.listNotes(force)   -> same, filtered to .md
//   provider.readText(path, force) -> string (Markdown source)
//   provider.readTextEntry(path, force) -> optional { text, sha, size, ... }
//   provider.canWrite()         -> optional synchronous boolean capability
//   provider.writeKind          -> 'commit' | 'file' when writing is available
//   provider.writeText(path, text, options) -> optional explicit save operation
//   provider.mediaUrl(path)     -> Promise<string> URL usable in <img>/links
//
// Three implementations:
//   - GitHub repo via the REST API (public: raw.githubusercontent.com for file
//     contents, no rate limit; private: token in the Authorization header).
//   - GitLab project via the REST API v4 on any instance host (PRIVATE-TOKEN
//     header when a token is set; raw file URLs for public projects).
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
            req.onsuccess = function () {
                var db = req.result;
                // A reset in another tab must not be blocked by an idle connection.
                db.onversionchange = function () { db.close(); };
                resolve(db);
            };
            req.onerror = function () { reject(req.error); };
        });
    }

    async function idbSet(key, value) {
        try {
            if (TD.store.resetting) {
                return;
            }
            var db = await idbOpen();
            // The reset may have started while the open request was pending.
            if (TD.store.resetting) {
                db.close();
                return;
            }
            await new Promise(function (resolve, reject) {
                var tx = db.transaction('kv', 'readwrite');
                tx.objectStore('kv').put(value, key);
                tx.oncomplete = function () { db.close(); resolve(); };
                tx.onerror = function () { db.close(); reject(tx.error); };
                tx.onabort = function () { db.close(); reject(tx.error); };
            });
        } catch (err) {
            // IDB unavailable: the folder simply won't be remembered after a reload.
        }
    }

    async function idbGet(key) {
        try {
            if (TD.store.resetting) {
                return undefined;
            }
            var db = await idbOpen();
            if (TD.store.resetting) {
                db.close();
                return undefined;
            }
            return await new Promise(function (resolve, reject) {
                var tx = db.transaction('kv', 'readonly');
                var req = tx.objectStore('kv').get(key);
                var value;
                req.onsuccess = function () { value = req.result; };
                req.onerror = function () { db.close(); reject(req.error); };
                tx.oncomplete = function () { db.close(); resolve(value); };
                tx.onerror = function () { db.close(); reject(tx.error); };
                tx.onabort = function () { db.close(); reject(tx.error); };
            });
        } catch (err) {
            return undefined;
        }
    }

    // Delete the remembered local-folder handle without touching other databases.
    // A blocked request stays pending so the UI cannot report a false success.
    function clearLocalPersistence(onBlocked) {
        return new Promise(function (resolve, reject) {
            if (!window.indexedDB) {
                resolve();
                return;
            }
            var req = window.indexedDB.deleteDatabase('tdgna');
            req.onsuccess = function () { resolve(); };
            req.onerror = function () { reject(req.error); };
            req.onblocked = function () {
                if (onBlocked) {
                    onBlocked();
                }
            };
        });
    }

    function sortByPath(a, b) {
        return a.path.localeCompare(b.path, 'es');
    }

    function isMd(path) {
        return /\.md$/i.test(path);
    }

    function fileSha(file) {
        // Metadata is only a fast check. Local writes also compare the complete
        // expected text so a same-size, same-timestamp external edit is detected.
        return file.size + ':' + file.lastModified;
    }

    // ---------- GitHub provider ----------

    function github(cfg, token) {
        var treePromise = null;
        var filesCache = null;
        var cacheGeneration = 0;
        var indexTruncated = false;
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

        // Fetch wrapper for GitHub REST. The write flag selects save-specific
        // errors; method and body are used only by the explicit Contents API PUT.
        // Bypass HTTP caches so a forced reload cannot resurrect an older blob.
        async function apiFetch(path, accept, options) {
            var settings = options || {};
            var url = 'https://api.github.com/repos/' + cfg.owner + '/' + cfg.repo + '/' + path;
            var init = {
                method: settings.method || 'GET',
                cache: settings.cache || 'no-store',
                headers: Object.assign(apiHeaders(accept), settings.headers || {})
            };
            if (settings.body !== undefined) {
                init.body = settings.body;
            }
            var res = await fetch(url, init);
            if (!res.ok) {
                var msg;
                if (res.status === 401) {
                    msg = TD.t('err.tokenInvalid');
                } else if (res.status === 403) {
                    var remaining = res.headers.get('X-RateLimit-Remaining');
                    msg = remaining === '0'
                        ? TD.t('err.rateGithub')
                        : (settings.write ? TD.t('err.writeForbiddenGithub') : TD.t('err.forbiddenGithub'));
                } else if (res.status === 404) {
                    msg = token
                        ? TD.t('err.notFoundToken')
                        : TD.t('err.notFound');
                } else if (settings.write && (res.status === 409 || res.status === 422)) {
                    msg = TD.t('err.writeConflict', { status: res.status });
                } else {
                    msg = TD.t('err.httpGithub', { status: res.status });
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
            var generation = cacheGeneration;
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
            if (generation === cacheGeneration) {
                filesCache = out;
                indexTruncated = tree.truncated;
            }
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

        function unicodeFromBase64(base64) {
            // Contents API wraps Base64 lines. atob yields bytes, which
            // TextDecoder turns back into the original UTF-8 text.
            var binary = atob(String(base64 || '').replace(/\s/g, ''));
            var bytes = new Uint8Array(binary.length);
            for (var i = 0; i < binary.length; i += 1) {
                bytes[i] = binary.charCodeAt(i);
            }
            return new TextDecoder('utf-8').decode(bytes);
        }

        async function readTextEntry(path, force) {
            var files = await listFiles();
            var f = findFile(path);
            if (!f) {
                throw new Error(TD.t('err.notInIndex', { path: path }));
            }
            var cacheKey = 'tdgna_file_' + sourceId + '_' + path;
            if (!force) {
                var cached = TD.store.get(cacheKey, null);
                if (cached && cached.sha === f.sha) {
                    return { path: f.path, repoPath: f.repoPath, sha: f.sha, size: f.size, text: cached.text };
                }
            }
            var text;
            var sha = f.sha;
            var size = f.size;
            if (token) {
                // Do not pair new text with a potentially delayed tree SHA.
                // The object response supplies current Contents API metadata.
                var res = await apiFetch('contents/' + encodePath(f.repoPath) + '?ref=' +
                    encodeURIComponent(cfg.branch), 'application/vnd.github+json');
                var current = await res.json();
                if (!current || typeof current.sha !== 'string' || !current.sha) {
                    throw new Error(TD.t('err.refreshNote', { path: path }));
                }
                sha = current.sha;
                if (typeof current.size === 'number') {
                    size = current.size;
                }
                if (current.encoding === 'base64' && typeof current.content === 'string') {
                    text = unicodeFromBase64(current.content);
                } else {
                    // Large files can return encoding "none" and empty content.
                    // GitHub documents the raw media type as their fallback.
                    var rawResponse = await apiFetch('contents/' + encodePath(f.repoPath) + '?ref=' +
                        encodeURIComponent(cfg.branch), 'application/vnd.github.raw');
                    text = await rawResponse.text();
                }
                // Publish the new indexed version only after the complete read
                // succeeds, so a failure cannot corrupt a usable cache.
                f.sha = sha;
                f.size = size;
            } else {
                // Public repo: raw.githubusercontent.com is not rate-limited.
                // Forced reads must also bypass the browser's raw-content cache.
                var raw = await fetch(rawUrl(f.repoPath), {
                    cache: force ? 'no-store' : 'default'
                });
                if (!raw.ok) {
                    var err = new Error(TD.t('err.download', { path: path, status: raw.status }));
                    err.status = raw.status;
                    throw err;
                }
                text = await raw.text();
            }
            TD.store.set(cacheKey, { sha: sha, text: text });
            return { path: f.path, repoPath: f.repoPath, sha: sha, size: size, text: text };
        }

        async function readText(path, force) {
            var entry = await readTextEntry(path, force);
            return entry.text;
        }

        function editRepoPath(path) {
            var relativePath = String(path || '');
            var repoPath = prefix + relativePath;
            var parts = repoPath.split('/');
            var valid = relativePath && relativePath.charAt(0) !== '/' && repoPath &&
                repoPath.charAt(0) !== '/' && repoPath.indexOf('\0') === -1 &&
                parts.every(function (part) {
                    return part && part !== '.' && part !== '..';
                });
            if (!valid) {
                var err = new Error(TD.t('err.invalidEditPath', { path: relativePath }));
                err.code = 'invalid-path';
                throw err;
            }
            if (!/\.md$/i.test(relativePath)) {
                var markdownError = new Error(TD.t('err.onlyMarkdownEdit'));
                markdownError.code = 'only-markdown-edit';
                throw markdownError;
            }
            return repoPath;
        }

        function unicodeBase64(text) {
            // TextEncoder produces UTF-8, including surrogate pairs; chunking
            // avoids exceeding the argument limit of String.fromCharCode.apply.
            var bytes = new TextEncoder().encode(text);
            var binary = '';
            for (var i = 0; i < bytes.length; i += 32768) {
                binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
            }
            return btoa(binary);
        }

        function invalidateWriteCaches(path) {
            // Drop every cached view of the edited blob and return its text key.
            cacheGeneration += 1;
            treePromise = null;
            filesCache = null;
            indexTruncated = false;
            var cacheKey = 'tdgna_file_' + sourceId + '_' + path;
            TD.store.remove(cacheKey);
            return cacheKey;
        }

        async function writeText(path, text, options) {
            if (!token) {
                var tokenError = new Error(TD.t('err.writeTokenRequired'));
                tokenError.code = 'write-token-required';
                throw tokenError;
            }
            if (typeof text !== 'string') {
                throw new Error(TD.t('err.writeTextRequired'));
            }
            var settings = options || {};
            var expectedSha = String(settings.expectedSha || '');
            if (!expectedSha) {
                var shaError = new Error(TD.t('err.expectedShaRequired'));
                shaError.code = 'expected-sha-required';
                throw shaError;
            }
            var repoPath = editRepoPath(path);
            var message = String(settings.message || '').trim() ||
                TD.t('editor.defaultCommitMessage', { path: path });
            var encodedPath = encodePath(repoPath);
            await listFiles();
            if (indexTruncated) {
                // Partial reading remains available, but an incomplete index is
                // unsafe for deciding which remote version an edit is based on.
                var truncatedError = new Error(TD.t('err.treeTruncatedGithub'));
                truncatedError.code = 'tree-truncated';
                throw truncatedError;
            }
            if (!findFile(path)) {
                var indexedError = new Error(TD.t('err.notInIndex', { path: path }));
                indexedError.code = 'existing-file-required';
                throw indexedError;
            }
            var currentResponse = await apiFetch('contents/' + encodedPath + '?ref=' +
                encodeURIComponent(cfg.branch), 'application/vnd.github+json', { write: true });
            var current = await currentResponse.json();
            if (!current || current.type !== 'file' || !current.sha) {
                var missingError = new Error(TD.t('err.notInIndex', { path: path }));
                missingError.code = 'existing-file-required';
                throw missingError;
            }
            if (current.sha !== expectedSha) {
                var conflictError = new Error(TD.t('err.editConflict'));
                conflictError.code = 'edit-conflict';
                conflictError.status = 409;
                throw conflictError;
            }

            var requestBody = JSON.stringify({
                message: message,
                content: unicodeBase64(text),
                sha: current.sha,
                branch: cfg.branch
            });
            var putResponse;
            try {
                putResponse = await apiFetch('contents/' + encodedPath, 'application/vnd.github+json', {
                    method: 'PUT',
                    write: true,
                    headers: { 'Content-Type': 'application/json' },
                    body: requestBody
                });
            } catch (err) {
                if (!err.status || err.status >= 500) {
                    // A connection or server failure after the PUT starts has an
                    // ambiguous outcome. Drop stale caches and block a blind retry.
                    invalidateWriteCaches(path);
                    var networkError = new Error(TD.t('err.writeNetwork', {
                        message: err.message || String(err)
                    }));
                    networkError.code = err.status ? 'write-server' : 'write-network';
                    networkError.status = err.status;
                    networkError.mayHaveSaved = true;
                    throw networkError;
                }
                throw err;
            }

            // The PUT succeeded. Invalidate before parsing so even a malformed
            // success response cannot leave the old tree or text cached as current.
            var cacheKey = invalidateWriteCaches(path);
            var result;
            try {
                result = await putResponse.json();
            } catch (err) {
                var parseError = new Error(TD.t('err.writeResponse'));
                parseError.code = 'write-response';
                parseError.mayHaveSaved = true;
                throw parseError;
            }
            var newSha = result && result.content && result.content.sha;
            var commitSha = result && result.commit && result.commit.sha;
            if (typeof newSha !== 'string' || !newSha ||
                typeof commitSha !== 'string' || !commitSha) {
                var responseError = new Error(TD.t('err.writeResponse'));
                responseError.code = 'write-response';
                responseError.mayHaveSaved = true;
                throw responseError;
            }
            TD.store.set(cacheKey, { sha: newSha, text: text });
            return { path: path, repoPath: repoPath, sha: newSha, commitSha: commitSha };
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
            rootLabel: cfg.notesRoot ? cfg.notesRoot + '/' : '/',
            sourceId: sourceId,
            listFiles: listFiles,
            listNotes: listNotes,
            readText: readText,
            readTextEntry: readTextEntry,
            canWrite: function () { return Boolean(token); },
            writeKind: 'commit',
            writeText: writeText,
            mediaUrl: mediaUrl
        };
    }

    // ---------- GitLab provider (REST API v4, any instance host) ----------
    function gitlab(cfg, token) {
        var treePromise = null;
        var filesCache = null;
        var host = String(cfg.host || 'gitlab.com').replace(/^https?:\/\//i, '').replace(/\/+$/g, '');
        var project = String(cfg.project || '').trim();
        var projectId = encodeURIComponent(project); // "owner/repo" -> owner%2Frepo (or a numeric ID)
        var branch = cfg.branch || 'main';
        var prefix = cfg.notesRoot ? cfg.notesRoot + '/' : '';
        var apiBase = 'https://' + host + '/api/v4';
        var sourceId = 'gl:' + host + '/' + project + '@' + branch + ':' + (cfg.notesRoot || '');

        // GitLab wants the whole file path URL-encoded (slashes as %2F) in the API.
        function encodeFilePath(repoPath) {
            return encodeURIComponent(repoPath);
        }

        // Raw file URL usable directly in <img>/links for public projects.
        function rawUrl(repoPath) {
            return 'https://' + host + '/' + project + '/-/raw/' + encodeURIComponent(branch) + '/' + repoPath;
        }

        function apiHeaders() {
            var h = { 'Accept': 'application/json' };
            if (token) {
                h['PRIVATE-TOKEN'] = token;
            }
            return h;
        }

        // Fetch wrapper that turns HTTP errors into friendly messages. API reads
        // bypass HTTP caches; the provider's own index remains the session cache.
        async function apiFetch(path) {
            var res = await fetch(apiBase + path, {
                cache: 'no-store',
                headers: apiHeaders()
            });
            if (!res.ok) {
                var msg;
                if (res.status === 401) {
                    msg = TD.t('err.glTokenInvalid');
                } else if (res.status === 403) {
                    msg = TD.t('err.glForbidden');
                } else if (res.status === 404) {
                    msg = TD.t('err.glNotFound');
                } else {
                    msg = TD.t('err.glHttp', { status: res.status });
                }
                var err = new Error(msg);
                err.status = res.status;
                throw err;
            }
            return res;
        }

        // Recursive tree of the configured branch, paginated (per_page=100 via
        // the x-next-page header), cached for the session.
        async function getTree(force) {
            if (treePromise && !force) {
                return treePromise;
            }
            treePromise = (async function () {
                var entries = new Map();
                var page = 1;
                for (;;) {
                    var res = await apiFetch('/projects/' + projectId + '/repository/tree?recursive=true&ref=' +
                        encodeURIComponent(branch) + '&per_page=100&page=' + page);
                    var items = await res.json();
                    (items || []).forEach(function (item) {
                        entries.set(item.path, {
                            type: item.type === 'tree' ? 'tree' : 'blob',
                            sha: item.id,
                            size: typeof item.size === 'number' ? item.size : null
                        });
                    });
                    var next = res.headers.get('x-next-page');
                    if (!next || !items.length) {
                        break;
                    }
                    page = Number(next);
                }
                return { entries: entries };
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
                throw new Error(TD.t('err.notInIndex', { path: path }));
            }
            var cacheKey = 'tdgna_file_' + sourceId + '_' + path;
            if (!force) {
                var cached = TD.store.get(cacheKey, null);
                if (cached && cached.sha === f.sha) {
                    return cached.text;
                }
            }
            var res = await apiFetch('/projects/' + projectId + '/repository/files/' +
                encodeFilePath(f.repoPath) + '/raw?ref=' + encodeURIComponent(branch));
            var text = await res.text();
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
            // Private project: base64 content through the files API, as a data URL.
            var res = await apiFetch('/projects/' + projectId + '/repository/files/' +
                encodeFilePath(f.repoPath) + '?ref=' + encodeURIComponent(branch));
            var json = await res.json();
            var base64 = (json.content || '').replace(/\n/g, '');
            return 'data:' + mimeByExt(path) + ';base64,' + base64;
        }

        return {
            kind: 'gitlab',
            label: project + '@' + branch,
            rootLabel: cfg.notesRoot ? cfg.notesRoot + '/' : '/',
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
                out.push({
                    path: pair[0],
                    size: f.size,
                    sha: fileSha(f),
                    lastModified: f.lastModified
                });
            }
            out.sort(sortByPath);
            filesCache = out;
            return out;
        }

        function validatePath(path) {
            var relativePath = String(path || '');
            var parts = relativePath.split('/');
            var valid = relativePath && relativePath.charAt(0) !== '/' &&
                relativePath.indexOf('\0') === -1 && parts.every(function (part) {
                    return part && part !== '.' && part !== '..';
                });
            if (!valid) {
                var pathError = new Error(TD.t('err.invalidEditPath', { path: relativePath }));
                pathError.code = 'invalid-path';
                throw pathError;
            }
            if (!isMd(relativePath)) {
                var markdownError = new Error(TD.t('err.onlyMarkdownEdit'));
                markdownError.code = 'only-markdown-edit';
                throw markdownError;
            }
            return relativePath;
        }

        async function readTextEntry(path) {
            var relativePath = String(path || '');
            var h = handles.get(relativePath);
            if (!h) {
                await walk(true);
                h = handles.get(relativePath);
            }
            if (!h) {
                throw new Error(TD.t('err.notInFolder', { path: relativePath }));
            }
            var file = await h.getFile();
            var text = await file.text();
            return {
                path: relativePath,
                sha: fileSha(file),
                size: file.size,
                lastModified: file.lastModified,
                text: text
            };
        }

        async function readText(path) {
            return (await readTextEntry(path)).text;
        }

        async function requestWritePermission() {
            try {
                var permission = await rootHandle.queryPermission({ mode: 'readwrite' });
                if (permission !== 'granted') {
                    permission = await rootHandle.requestPermission({ mode: 'readwrite' });
                }
                if (permission !== 'granted') {
                    throw new Error('permission-denied');
                }
            } catch (err) {
                var permissionError = new Error(TD.t('err.localPermissionDenied'));
                permissionError.code = 'permission-denied';
                permissionError.cause = err;
                throw permissionError;
            }
        }

        function writeError(key, err, mayHaveSaved) {
            var wrapped = new Error(TD.t(key, {
                message: err && err.message ? err.message : String(err)
            }));
            var codes = {
                'err.localPermissionDenied': 'permission-denied',
                'err.localWrite': 'local-write',
                'err.localWriteUncertain': 'local-write-uncertain'
            };
            wrapped.code = codes[key] || key;
            wrapped.mayHaveSaved = mayHaveSaved;
            wrapped.cause = err;
            return wrapped;
        }

        async function writeText(path, text, options) {
            if (typeof text !== 'string') {
                throw new Error(TD.t('err.writeTextRequired'));
            }
            var relativePath = validatePath(path);
            var settings = options || {};
            var expectedSha = String(settings.expectedSha || '');
            if (!expectedSha) {
                var shaError = new Error(TD.t('err.expectedShaRequired'));
                shaError.code = 'expected-sha-required';
                throw shaError;
            }
            if (typeof settings.expectedText !== 'string') {
                var textError = new Error(TD.t('err.expectedTextRequired'));
                textError.code = 'expected-text-required';
                throw textError;
            }

            // Ask for write access only for an explicit save. Reading a folder
            // never needs readwrite permission.
            await requestWritePermission();
            await walk(true);
            var h = handles.get(relativePath);
            if (!h) {
                var missingError = new Error(TD.t('err.notInFolder', { path: relativePath }));
                missingError.code = 'existing-file-required';
                throw missingError;
            }
            var currentFile = await h.getFile();
            var currentText = await currentFile.text();
            if (fileSha(currentFile) !== expectedSha || currentText !== settings.expectedText) {
                var conflictError = new Error(TD.t('err.localConflict'));
                conflictError.code = 'edit-conflict';
                conflictError.status = 409;
                throw conflictError;
            }

            var writable;
            try {
                writable = await h.createWritable();
            } catch (err) {
                if (err && err.name === 'NotAllowedError') {
                    throw writeError('err.localPermissionDenied', err, false);
                }
                throw writeError('err.localWrite', err, false);
            }
            try {
                await writable.write(text);
                await writable.close();
            } catch (err) {
                // Once a writable stream exists, a failed write or close has an
                // ambiguous outcome. Never invite the user to retry blindly.
                filesCache = null;
                if (typeof writable.abort === 'function') {
                    try {
                        await writable.abort();
                    } catch (abortError) {
                        // The original outcome remains uncertain either way.
                    }
                }
                throw writeError('err.localWriteUncertain', err, true);
            }
            filesCache = null;

            try {
                // Read back the complete file before reporting success. This
                // catches a failed or partial flush even when close() resolves.
                var savedFile = await h.getFile();
                var savedText = await savedFile.text();
                if (savedText !== text) {
                    throw new Error('local-verification-mismatch');
                }
                return {
                    path: relativePath,
                    sha: fileSha(savedFile),
                    size: savedFile.size,
                    lastModified: savedFile.lastModified,
                    writeKind: 'file'
                };
            } catch (err) {
                throw writeError('err.localWriteUncertain', err, true);
            }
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
            readText: readText,
            readTextEntry: readTextEntry,
            canWrite: function () {
                return Boolean(rootHandle && typeof rootHandle.queryPermission === 'function' &&
                    typeof rootHandle.requestPermission === 'function');
            },
            writeKind: 'file',
            writeText: writeText,
            mediaUrl: async function (path) {
                var h = handles.get(path);
                if (!h) {
                    await walk(true);
                    h = handles.get(path);
                }
                return h ? URL.createObjectURL(await h.getFile()) : '';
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
            files.push({
                path: p,
                size: file.size,
                sha: fileSha(file),
                lastModified: file.lastModified
            });
        });
        files.sort(sortByPath);

        async function readTextEntry(path) {
            var f = map.get(path);
            if (!f) {
                throw new Error(TD.t('err.notInFolder', { path: path }));
            }
            return {
                path: path,
                sha: fileSha(f),
                size: f.size,
                lastModified: f.lastModified,
                text: await f.text()
            };
        }

        return {
            kind: 'local',
            label: topName,
            rootLabel: topName + '/',
            sourceId: 'local:' + topName,
            listFiles: async function () { return files; },
            listNotes: async function () {
                return files.filter(function (f) { return isMd(f.path); });
            },
            readTextEntry: readTextEntry,
            readText: async function (path) {
                return (await readTextEntry(path)).text;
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
                    var e = new Error(TD.t('source.noFolder'));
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
                var e = new Error(TD.t('source.permissionDenied'));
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
        gitlab: gitlab,
        localFromHandle: localFromHandle,
        localFromFiles: localFromFiles,
        pickLocalFolder: pickLocalFolder,
        resumeLocal: resumeLocal,
        clearLocalPersistence: clearLocalPersistence
    };
})();
