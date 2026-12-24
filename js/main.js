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
    }

    // WCAG relative luminance for choosing a readable accent foreground.
    function relativeLuminance(r, g, b) {
        var channels = [r, g, b].map(function (value) {
            var channel = value / 255;
            // Convert each sRGB channel to linear light before weighting it.
            return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
    }

    function contrastRatio(first, second) {
        return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
    }

    // Accent colour: set --accent and choose the warm foreground with more contrast.
    function applyAccent() {
        var colour = TD.getAccent() || TD.DEFAULT_ACCENT;
        document.documentElement.style.setProperty('--accent', colour);
        var m = /^#([0-9a-f]{6})$/i.exec(colour);
        var r = 255, g = 255, b = 255;
        if (m) {
            var n = parseInt(m[1], 16);
            r = (n >> 16) & 255;
            g = (n >> 8) & 255;
            b = n & 255;
        }
        var accentLuminance = relativeLuminance(r, g, b);
        var darkContrast = contrastRatio(accentLuminance, relativeLuminance(0x35, 0x23, 0x1a));
        var lightContrast = contrastRatio(accentLuminance, relativeLuminance(0xff, 0xfb, 0xeb));
        document.documentElement.style.setProperty('--accent-fg', darkContrast >= lightContrast ? '#35231a' : '#fffbeb');
    }

    function applySidebar() {
        TD.ui.applySidebar();
    }

    // Desktop-only sidebar resize: drag the handle to set the width (persisted
    // in localStorage), double-click the handle to reset to the default 250px.
    function wireSidebarResize() {
        var handle = document.getElementById('sidebar-resize-handle');
        var sidebar = document.getElementById('sidebar');
        var layout = document.getElementById('layout');
        if (!handle || !sidebar || !layout) {
            return;
        }
        var MIN_W = 160;
        handle.addEventListener('mousedown', function (ev) {
            if (TD.layout.isMobile()) {
                return;
            }
            ev.preventDefault();
            document.body.classList.add('sidebar-resizing');
            function maxW() {
                return Math.max(MIN_W + 40, Math.min(560, window.innerWidth * 0.6));
            }
            function onMove(e) {
                var x = e.clientX - layout.getBoundingClientRect().left;
                var w = Math.max(MIN_W, Math.min(maxW(), Math.round(x)));
                sidebar.style.setProperty('--sidebar-w', w + 'px');
            }
            function onUp() {
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('mouseup', onUp);
                document.body.classList.remove('sidebar-resizing');
                var cur = parseFloat(sidebar.style.getPropertyValue('--sidebar-w'));
                if (isFinite(cur)) {
                    TD.setSidebarWidth(cur);
                }
            }
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
        });
        handle.addEventListener('dblclick', function (ev) {
            if (TD.layout.isMobile()) {
                return;
            }
            ev.preventDefault();
            TD.setSidebarWidth(null);
            TD.ui.applySidebarWidth();
        });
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
        if (srcParam === 'gitlab' || params.has('host') || params.has('project')) {
            var gcfg = TD.loadGitlabConfig();
            return { meta: { kind: 'gitlab' }, provider: TD.sources.gitlab(gcfg, TD.getGitlabToken()) };
        }
        var saved = TD.getSavedSource();
        if (saved && saved.kind === 'github') {
            var cfg2 = cfgFromParams(new URLSearchParams(''));
            return { meta: saved, provider: TD.sources.github(cfg2, TD.getToken()) };
        }
        if (saved && saved.kind === 'gitlab') {
            return { meta: saved, provider: TD.sources.gitlab(TD.loadGitlabConfig(), TD.getGitlabToken()) };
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
        TD.search.invalidate();
        if (TD.graphTab && TD.graphTab.reset) {
            TD.graphTab.reset(); // drop a stashed graph from the previous source
        }
        if (provider.kind === 'local') {
            // Local folder: hard offline mode, zero network requests from now on.
            TD.net.installOfflineGuard();
        }
        try {
            allFiles = await provider.listFiles(true);
        } catch (err) {
            TD.ui.toast(err.message, 'error');
            TD.explorer.render([]);
            openSourceModal();
            if (err.status === 401 || err.status === 403 || err.status === 404) {
                if (provider.kind === 'gitlab') {
                    setGlStatus(err.message, true);
                } else {
                    setCfgStatus(err.message, true);
                }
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
        fillGitlabForm();
        document.getElementById('cfg-theme').value = TD.getTheme();
        document.getElementById('cfg-lang').value = TD.i18n.lang();
        document.getElementById('cfg-accent').value = TD.getAccent();
        document.getElementById('cfg-show-sizes').checked = TD.getShowSizes();
        document.getElementById('cfg-show-extensions').checked = TD.getShowExtensions();
        document.getElementById('cfg-sort').value = TD.getSortOrder();
        document.getElementById('cfg-hide-dotfiles').checked = TD.getHideDotfiles();
        document.getElementById('cfg-tab-close-left').checked = TD.getTabCloseLeft();
        setCfgStatus('', false);
        setGlStatus('', false);
        setLocalStatus('', false);
        var reopen = document.getElementById('src-reopen-folder');
        if (pendingLocal) {
            reopen.classList.remove('hidden');
            reopen.textContent = TD.t('source.reopenFolder', { name: pendingLocal.name });
        } else {
            reopen.classList.add('hidden');
        }
        document.getElementById('source-modal').classList.remove('hidden');
    }

    function closeSourceModal() {
        document.getElementById('source-modal').classList.add('hidden');
    }

    async function doPickFolder() {
        setLocalStatus(TD.t('source.pickHint'), false);
        try {
            var provider = await TD.sources.pickLocalFolder();
            pendingLocal = null;
            var ok = await activateSource(provider, { kind: 'local' });
            if (ok) {
                closeSourceModal();
            }
        } catch (err) {
            if (err && (err.name === 'AbortError' || err.name === 'NotAllowedError')) {
                setLocalStatus(err.name === 'AbortError' ? TD.t('source.cancelled') : err.message, err.name !== 'AbortError');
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
                throw new Error(TD.t('source.permissionDenied'));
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
        setCfgStatus(TD.t('source.connecting'), false);
        var cfg = readGithubForm();
        var token = document.getElementById('cfg-token').value.trim();
        TD.store.set('tdgna_config', cfg);
        TD.setToken(token);
        var provider = TD.sources.github(cfg, token);
        try {
            var files = await provider.listFiles(true);
            var notes = files.filter(function (f) { return /\.md$/i.test(f.path); }).length;
            setCfgStatus(TD.t('source.okFiles', { files: files.length, notes: notes, root: cfg.notesRoot || '' }), false);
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
        setCfgStatus(TD.t('source.testing'), false);
        var cfg = readGithubForm();
        var token = document.getElementById('cfg-token').value.trim();
        try {
            var provider = TD.sources.github(cfg, token);
            var files = await provider.listFiles(true);
            var notes = files.filter(function (f) { return /\.md$/i.test(f.path); }).length;
            setCfgStatus(TD.t('source.okTest', { files: files.length, notes: notes, root: cfg.notesRoot || '' }), false);
        } catch (err) {
            setCfgStatus(err.message, true);
        }
    }

    function setGlStatus(msg, isError) {
        var el = document.getElementById('gl-status');
        el.textContent = msg || '';
        el.className = isError ? 'modal-hint error-text' : 'modal-hint';
    }

    function fillGitlabForm() {
        var c = TD.loadGitlabConfig();
        document.getElementById('gl-host').value = c.host;
        document.getElementById('gl-project').value = c.project;
        document.getElementById('gl-branch').value = c.branch;
        document.getElementById('gl-root').value = c.notesRoot;
        document.getElementById('gl-token').value = TD.getGitlabToken();
    }

    function readGitlabForm() {
        return {
            host: document.getElementById('gl-host').value.trim(),
            project: document.getElementById('gl-project').value.trim(),
            branch: document.getElementById('gl-branch').value.trim(),
            notesRoot: document.getElementById('gl-root').value.trim().replace(/^\/+|\/+$/g, '')
        };
    }

    async function doConnectGitlab() {
        setGlStatus(TD.t('source.connecting'), false);
        var cfg = readGitlabForm();
        var token = document.getElementById('gl-token').value.trim();
        TD.store.set('tdgna_gitlab_config', cfg);
        TD.setGitlabToken(token);
        var provider = TD.sources.gitlab(cfg, token);
        try {
            var files = await provider.listFiles(true);
            var notes = files.filter(function (f) { return /\.md$/i.test(f.path); }).length;
            setGlStatus(TD.t('source.okFiles', { files: files.length, notes: notes, root: cfg.notesRoot || '' }), false);
        } catch (err) {
            setGlStatus(err.message, true);
            return;
        }
        var ok = await activateSource(provider, { kind: 'gitlab' });
        if (ok) {
            closeSourceModal();
        }
    }

    async function doTestGitlab() {
        setGlStatus(TD.t('source.testing'), false);
        var cfg = readGitlabForm();
        var token = document.getElementById('gl-token').value.trim();
        try {
            var provider = TD.sources.gitlab(cfg, token);
            var files = await provider.listFiles(true);
            var notes = files.filter(function (f) { return /\.md$/i.test(f.path); }).length;
            setGlStatus(TD.t('source.okTest', { files: files.length, notes: notes, root: cfg.notesRoot || '' }), false);
        } catch (err) {
            setGlStatus(err.message, true);
        }
    }

    function wireSourceModal() {
        document.getElementById('btn-source').addEventListener('click', openSourceModal);
        document.getElementById('src-close').addEventListener('click', closeSourceModal);
        document.getElementById('src-pick-folder').addEventListener('click', doPickFolder);
        document.getElementById('src-reopen-folder').addEventListener('click', doReopenFolder);
        document.getElementById('cfg-connect').addEventListener('click', doConnectGithub);
        document.getElementById('cfg-test').addEventListener('click', doTestGithub);
        document.getElementById('gl-connect').addEventListener('click', doConnectGitlab);
        document.getElementById('gl-test').addEventListener('click', doTestGitlab);
        document.getElementById('gl-defaults').addEventListener('click', function () {
            document.getElementById('gl-host').value = TD.DEFAULT_GITLAB.host;
            document.getElementById('gl-project').value = TD.DEFAULT_GITLAB.project;
            document.getElementById('gl-branch').value = TD.DEFAULT_GITLAB.branch;
            document.getElementById('gl-root').value = TD.DEFAULT_GITLAB.notesRoot;
        });
        document.getElementById('cfg-defaults').addEventListener('click', function () {
            document.getElementById('cfg-owner').value = TD.DEFAULT_CONFIG.owner;
            document.getElementById('cfg-repo').value = TD.DEFAULT_CONFIG.repo;
            document.getElementById('cfg-branch').value = TD.DEFAULT_CONFIG.branch;
            document.getElementById('cfg-root').value = TD.DEFAULT_CONFIG.notesRoot;
        });
        // Appearance / language settings.
        document.getElementById('cfg-theme').addEventListener('change', function (ev) {
            TD.setTheme(ev.target.value);
            applyTheme();
        });
        document.getElementById('cfg-lang').addEventListener('change', function (ev) {
            TD.i18n.setLang(ev.target.value);
            window.location.reload(); // re-render every string in the new language
        });
        document.getElementById('cfg-accent').addEventListener('input', function (ev) {
            TD.setAccent(ev.target.value);
            applyAccent();
        });
        document.getElementById('cfg-show-sizes').addEventListener('change', function (ev) {
            TD.setShowSizes(ev.target.checked);
            TD.ui.applyShowSizes();
        });
        document.getElementById('cfg-show-extensions').addEventListener('change', function (ev) {
            TD.setShowExtensions(ev.target.checked);
            TD.explorer.render(); // re-render so the names show or hide their extension
        });
        document.getElementById('cfg-sort').addEventListener('change', function (ev) {
            TD.setSortOrder(ev.target.value);
            TD.explorer.render(); // re-render with the new sort order
        });
        document.getElementById('cfg-hide-dotfiles').addEventListener('change', function (ev) {
            TD.setHideDotfiles(ev.target.checked);
            TD.explorer.render(); // re-render so dotfiles appear or disappear
        });
        document.getElementById('cfg-tab-close-left').addEventListener('change', function (ev) {
            TD.setTabCloseLeft(ev.target.checked);
            TD.ui.applyTabClose();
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
                empty.textContent = TD.t('quickpick.empty');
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
        TD.layout.init();
        applyTheme();
        applyAccent();
        applySidebar();
        TD.ui.applySidebarWidth();
        TD.ui.applyShowSizes();
        TD.ui.applyTabClose();
        TD.tabs.init();
        wireSidebarResize();
        TD.ui.fillIcons();
        TD.i18n.apply();
        TD.search.init();
        wireSourceModal();

        function toggleSidebar() {
            var visible = !TD.getSidebarVisible();
            TD.setSidebarVisible(visible);
            applySidebar();
        }
        document.getElementById('btn-sidebar').addEventListener('click', toggleSidebar);
        document.getElementById('btn-sidebar-tab').addEventListener('click', toggleSidebar);
        document.getElementById('btn-search').addEventListener('click', function () {
            TD.search.open(); // magnifier in the tab bar, touch devices only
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
