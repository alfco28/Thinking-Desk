// App entry point: applies the persisted UI preferences, resolves the active
// note source (local folder or GitHub repo), renders the sidebar and restores
// the open tabs. Owns the source picker modal and the quick note picker.
window.TD = window.TD || {};

TD.main = (function () {
    var allFiles = []; // every file of the active source (explorer + quickpick)
    var pendingLocal = null; // { handle, name } when a saved folder needs a fresh permission grant

    function notePaths() {
        return allFiles.filter(function (f) { return /\.md$/i.test(f.path); }).map(function (f) { return f.path; });
    }

    function applyTheme() {
        var theme = TD.getTheme();
        if (theme === 'auto') {
            document.documentElement.removeAttribute('data-theme');
        } else {
            document.documentElement.setAttribute('data-theme', theme);
        }
        var btn = document.getElementById('btn-theme');
        var themeIc = btn.querySelector('.ic');
        if (themeIc) {
            themeIc.innerHTML = TD.icons[theme === 'light' ? 'sun' : theme === 'dark' ? 'moon' : 'contrast'];
        }
        btn.title = 'Tema actual: ' + (theme === 'auto' ? 'automático (según el sistema)' : theme === 'light' ? 'claro' : 'oscuro') +
            '. Clic para cambiar.';
    }

    function applySidebar() {
        document.body.classList.toggle('sidebar-hidden', !TD.getSidebarVisible());
    }

    function updateBadge() {
        var badge = document.getElementById('source-badge');
        var src = TD.sources.get();
        badge.innerHTML = '';
        var ic = document.createElement('span');
        ic.className = 'ic';
        ic.innerHTML = src ? (src.kind === 'local' ? TD.icons.lock : TD.icons.branch) : TD.icons.sliders;
        var txt = document.createElement('span');
        txt.textContent = src
            ? src.label + ' · ' + src.rootLabel + (src.kind === 'local' ? ' · sin red' : '')
            : 'Elegir fuente de notas…';
        badge.appendChild(ic);
        badge.appendChild(txt);
        badge.title = src
            ? 'Fuente actual: ' + src.label + ' (raíz: ' + src.rootLabel + ')' +
                (src.kind === 'local' ? '. Modo local: no se realiza ninguna petición de red.' : '') +
                ' Clic para cambiar de fuente.'
            : 'Clic para elegir de dónde leer las notas (carpeta local o repositorio de GitHub).';
    }

    // ---- Source resolution ----

    function cfgFromParams(params) {
        var cfg = TD.loadConfig(); // defaults + localStorage + URL params
        return cfg;
    }

    // Decide which source to use on boot: URL params first, then the saved source.
    async function resolveInitialSource() {
        var params = new URLSearchParams(window.location.search);
        var srcParam = params.get('source');
        if (srcParam === 'github' || params.has('owner') || params.has('repo')) {
            var cfg = cfgFromParams(params);
            return { meta: { kind: 'github' }, provider: TD.sources.github(cfg, TD.getToken()) };
        }
        var saved = TD.getSavedSource();
        if (saved && saved.kind === 'github') {
            var cfg2 = cfgFromParams(new URLSearchParams(''));
            return { meta: saved, provider: TD.sources.github(cfg2, TD.getToken()) };
        }
        if (srcParam === 'local' || (saved && saved.kind === 'local')) {
            var r = await TD.sources.resumeLocal();
            if (r && r.provider) {
                return { meta: { kind: 'local' }, provider: r.provider };
            }
            if (r && r.needsPermission) {
                pendingLocal = { handle: r.handle, name: r.name };
                return null;
            }
        }
        return null;
    }

    async function activateSource(provider, meta) {
        TD.sources.set(provider, meta);
        if (provider.kind === 'local') {
            // Local folder: hard offline mode, zero network requests from now on.
            TD.net.installOfflineGuard();
        }
        updateBadge();
        try {
            allFiles = await provider.listFiles(true);
        } catch (err) {
            TD.ui.toast(err.message, 'error');
            TD.explorer.render([]);
            openSourceModal();
            if (err.status === 401 || err.status === 403 || err.status === 404) {
                setCfgStatus(err.message, true);
            }
            return false;
        }
        TD.explorer.render(allFiles);
        var restored = TD.tabs.restore();
        if (!restored) {
            // First visit with a source: land on the graph view.
            TD.tabs.openGraph();
        }
        return true;
    }

    // ---- Source modal ----

    function setCfgStatus(msg, isError) {
        var el = document.getElementById('cfg-status');
        el.textContent = msg || '';
        el.className = isError ? 'modal-hint error-text' : 'modal-hint';
    }

    function setLocalStatus(msg, isError) {
        var el = document.getElementById('src-local-status');
        el.textContent = msg || '';
        el.className = isError ? 'modal-hint error-text' : 'modal-hint';
    }

    function fillGithubForm() {
        var c = TD.loadConfig();
        document.getElementById('cfg-owner').value = c.owner;
        document.getElementById('cfg-repo').value = c.repo;
        document.getElementById('cfg-branch').value = c.branch;
        document.getElementById('cfg-root').value = c.notesRoot;
        document.getElementById('cfg-token').value = TD.getToken();
    }

    function readGithubForm() {
        return {
            owner: document.getElementById('cfg-owner').value.trim(),
            repo: document.getElementById('cfg-repo').value.trim(),
            branch: document.getElementById('cfg-branch').value.trim(),
            notesRoot: document.getElementById('cfg-root').value.trim().replace(/^\/+|\/+$/g, '')
        };
    }

    function openSourceModal() {
        fillGithubForm();
        setCfgStatus('', false);
        setLocalStatus('', false);
        var reopen = document.getElementById('src-reopen-folder');
        if (pendingLocal) {
            reopen.classList.remove('hidden');
            reopen.textContent = 'Reabrir «' + pendingLocal.name + '» (pide permiso de nuevo)…';
        } else {
            reopen.classList.add('hidden');
        }
        document.getElementById('source-modal').classList.remove('hidden');
    }

    function closeSourceModal() {
        document.getElementById('source-modal').classList.add('hidden');
    }

    async function doPickFolder() {
        setLocalStatus('Elige una carpeta…', false);
        try {
            var provider = await TD.sources.pickLocalFolder();
            pendingLocal = null;
            var ok = await activateSource(provider, { kind: 'local' });
            if (ok) {
                closeSourceModal();
            }
        } catch (err) {
            if (err && (err.name === 'AbortError' || err.name === 'NotAllowedError')) {
                setLocalStatus(err.name === 'AbortError' ? 'Selección cancelada.' : err.message, err.name !== 'AbortError');
                return;
            }
            setLocalStatus(err.message, true);
        }
    }

    async function doReopenFolder() {
        if (!pendingLocal) {
            return;
        }
        try {
            var perm = await pendingLocal.handle.requestPermission({ mode: 'read' });
            if (perm !== 'granted') {
                throw new Error('Permiso de lectura denegado.');
            }
            var provider = TD.sources.localFromHandle(pendingLocal.handle, pendingLocal.name);
            pendingLocal = null;
            var ok = await activateSource(provider, { kind: 'local' });
            if (ok) {
                closeSourceModal();
            }
        } catch (err) {
            setLocalStatus(err.message, true);
        }
    }

    async function doConnectGithub() {
        setCfgStatus('Conectando…', false);
        var cfg = readGithubForm();
        var token = document.getElementById('cfg-token').value.trim();
        TD.store.set('tdgna_config', cfg);
        TD.setToken(token);
        var provider = TD.sources.github(cfg, token);
        try {
            var files = await provider.listFiles(true);
            var notes = files.filter(function (f) { return /\.md$/i.test(f.path); }).length;
            setCfgStatus('OK: ' + files.length + ' archivos (' + notes + ' notas) en ' + (cfg.notesRoot || '(raíz)') + '/', false);
        } catch (err) {
            setCfgStatus(err.message, true);
            return;
        }
        var ok = await activateSource(provider, { kind: 'github' });
        if (ok) {
            closeSourceModal();
        }
    }

    async function doTestGithub() {
        setCfgStatus('Probando conexión…', false);
        var cfg = readGithubForm();
        var token = document.getElementById('cfg-token').value.trim();
        try {
            var provider = TD.sources.github(cfg, token);
            var files = await provider.listFiles(true);
            var notes = files.filter(function (f) { return /\.md$/i.test(f.path); }).length;
            setCfgStatus('OK: ' + files.length + ' archivos (' + notes + ' notas) en ' + (cfg.notesRoot || '(raíz)') + '/. Pulsa «Conectar» para usarlo.', false);
        } catch (err) {
            setCfgStatus(err.message, true);
        }
    }

    function wireSourceModal() {
        document.getElementById('btn-source').addEventListener('click', openSourceModal);
        document.getElementById('source-badge').addEventListener('click', openSourceModal);
        document.getElementById('src-close').addEventListener('click', closeSourceModal);
        document.getElementById('src-pick-folder').addEventListener('click', doPickFolder);
        document.getElementById('src-reopen-folder').addEventListener('click', doReopenFolder);
        document.getElementById('cfg-connect').addEventListener('click', doConnectGithub);
        document.getElementById('cfg-test').addEventListener('click', doTestGithub);
        document.getElementById('cfg-defaults').addEventListener('click', function () {
            document.getElementById('cfg-owner').value = TD.DEFAULT_CONFIG.owner;
            document.getElementById('cfg-repo').value = TD.DEFAULT_CONFIG.repo;
            document.getElementById('cfg-branch').value = TD.DEFAULT_CONFIG.branch;
            document.getElementById('cfg-root').value = TD.DEFAULT_CONFIG.notesRoot;
        });
    }

    // ---- Quick note picker ("Elegir nota…") ----

    function openQuickpick() {
        var modal = document.getElementById('quickpick-modal');
        var input = document.getElementById('quickpick-input');
        var list = document.getElementById('quickpick-list');
        modal.classList.remove('hidden');
        input.value = '';
        renderList('');
        input.focus();

        function renderList(filter) {
            var q = filter.trim().toLowerCase();
            var notes = notePaths().filter(function (p) {
                return !q || p.toLowerCase().indexOf(q) !== -1;
            });
            list.innerHTML = '';
            if (!notes.length) {
                var empty = document.createElement('div');
                empty.className = 'qp-row';
                empty.textContent = 'Sin resultados';
                list.appendChild(empty);
                return;
            }
            notes.forEach(function (p) {
                var row = document.createElement('div');
                row.className = 'qp-row';
                var name = document.createElement('div');
                name.textContent = TD.links.basename(p);
                var rel = document.createElement('div');
                rel.className = 'qp-path';
                rel.textContent = p;
                row.appendChild(name);
                row.appendChild(rel);
                row.addEventListener('click', function () {
                    modal.classList.add('hidden');
                    TD.tabs.openNote(p);
                });
                list.appendChild(row);
            });
        }

        input.oninput = function () { renderList(input.value); };
        input.onkeydown = function (ev) {
            if (ev.key === 'Enter') {
                var q = input.value.trim().toLowerCase();
                var match = notePaths().find(function (p) {
                    return !q || p.toLowerCase().indexOf(q) !== -1;
                });
                if (match) {
                    modal.classList.add('hidden');
                    TD.tabs.openNote(match);
                }
            } else if (ev.key === 'Escape') {
                modal.classList.add('hidden');
            }
        };
        document.getElementById('quickpick-close').onclick = function () {
            modal.classList.add('hidden');
        };
    }

    // ---- Boot ----

    async function init() {
        applyTheme();
        applySidebar();
        updateBadge();
        TD.tabs.init();
        TD.ui.fillIcons();
        wireSourceModal();

        document.getElementById('btn-sidebar').addEventListener('click', function () {
            var visible = !TD.getSidebarVisible();
            TD.setSidebarVisible(visible);
            applySidebar();
        });
        document.getElementById('btn-theme').addEventListener('click', function () {
            var order = ['auto', 'light', 'dark'];
            var next = order[(order.indexOf(TD.getTheme()) + 1) % order.length];
            TD.setTheme(next);
            applyTheme();
        });
        document.getElementById('btn-reload').addEventListener('click', function () {
            // Drop the cached note contents and reload: the source is re-read.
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
            window.location.reload();
        });
        document.getElementById('btn-open-folder').addEventListener('click', doPickFolder);

        var resolved = await resolveInitialSource();
        if (resolved) {
            await activateSource(resolved.provider, resolved.meta);
        } else {
            TD.explorer.render([]);
            openSourceModal();
        }
    }

    document.addEventListener('DOMContentLoaded', init);

    return {
        notePaths: notePaths,
        openQuickpick: openQuickpick
    };
})();
