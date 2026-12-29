// App entry point: applies the persisted UI preferences, resolves the active
// note source (local folder or Git repository), renders the sidebar and restores
// the open tabs. Owns the source picker modal and the quick note picker.
window.TD = window.TD || {};

TD.main = (function () {
    var allFiles = []; // every file of the active source (explorer + quickpick)
    var pendingLocal = null; // { handle, name } when a saved folder needs a fresh permission grant
    var resetDisabledStates = [];
    var sourceReloadPending = false;
    var SOURCE_TYPES = ['local', 'gitlab', 'github'];
    var SETTINGS_PANELS = ['source', 'appearance', 'explorer', 'tabs', 'reset'];

    function notePaths() {
        return allFiles.filter(function (f) { return /\.md$/i.test(f.path); }).map(function (f) { return f.path; });
    }

    function clearNoteCaches() {
        var doomed = [];
        try {
            for (var index = 0; index < localStorage.length; index += 1) {
                var key = localStorage.key(index);
                if (key && key.indexOf('tdgna_file_') === 0) {
                    doomed.push(key);
                }
            }
            doomed.forEach(function (key) {
                TD.store.remove(key);
            });
        } catch (err) {
            // Storage can be unavailable in private browsing or mocked DOMs.
        }
    }

    function invalidateSourceViews() {
        if (TD.search && TD.search.invalidate) {
            TD.search.invalidate();
        }
        if (TD.graphTab && TD.graphTab.reset) {
            TD.graphTab.reset();
        }
        if (TD.sidebar && TD.sidebar.reset) {
            TD.sidebar.reset();
        }
    }

    function sourceTransitionBlocked() {
        if (!TD.tabs) {
            return false;
        }
        if (typeof TD.tabs.hasUnsavedChanges === 'function' && TD.tabs.hasUnsavedChanges()) {
            TD.ui.toast(TD.t('err.dirtySource'), 'error');
            return true;
        }
        if (typeof TD.tabs.canReload === 'function' && !TD.tabs.canReload()) {
            TD.ui.toast(TD.t('err.editorActive'), 'error');
            return true;
        }
        return false;
    }

    async function finishSourceRefresh() {
        var pending = [];
        if (TD.tabs && TD.tabs.reloadGraphs) {
            pending.push(TD.tabs.reloadGraphs());
        }
        if (TD.sidebar && TD.sidebar.refresh) {
            TD.sidebar.refresh();
        }
        await Promise.all(pending);
    }

    // A successful edit invalidates every derived view. The confirmed write is
    // applied first, so a slow or stale follow-up read cannot restore old text.
    async function refreshAfterSave(path, expectedSource, savedEntry) {
        var provider = TD.sources.get();
        if (!provider || (expectedSource && provider !== expectedSource)) {
            throw new Error(TD.t('err.sourceChanged'));
        }
        var hasSavedEntry = Boolean(savedEntry &&
            typeof savedEntry.text === 'string' &&
            typeof savedEntry.sha === 'string' && savedEntry.sha);
        if (hasSavedEntry && (!TD.tabs || typeof TD.tabs.applyNoteEntry !== 'function')) {
            throw new Error(TD.t('err.refreshNote', { path: path }));
        }
        if (!hasSavedEntry && (!TD.tabs || typeof TD.tabs.reloadNote !== 'function')) {
            throw new Error(TD.t('err.refreshNote', { path: path }));
        }
        invalidateSourceViews();
        if (hasSavedEntry) {
            var applied = TD.tabs.applyNoteEntry(path, savedEntry, provider);
            if (!applied) {
                throw new Error(TD.t('err.refreshNote', { path: path }));
            }
        }
        allFiles = await provider.listFiles(true);
        if (!hasSavedEntry) {
            var noteReloaded = await TD.tabs.reloadNote(path);
            if (!noteReloaded) {
                throw new Error(TD.t('err.refreshNote', { path: path }));
            }
        }
        TD.explorer.render(allFiles);
        await finishSourceRefresh();
        return allFiles;
    }

    // Reload the source without reloading the document. Every Markdown tab is
    // cleared before the index request and then refreshed from the new index.
    async function reloadSource() {
        var provider = TD.sources.get();
        if (!provider) {
            return false;
        }
        if (sourceTransitionBlocked()) {
            return false;
        }
        if (!TD.tabs || typeof TD.tabs.prepareReload !== 'function' ||
                typeof TD.tabs.reloadAll !== 'function') {
            throw new Error(TD.t('err.refreshSource'));
        }
        if (TD.tabs.prepareReload() === false) {
            throw new Error(TD.t('err.refreshSource'));
        }
        invalidateSourceViews();
        clearNoteCaches();
        allFiles = await provider.listFiles(true);
        await TD.tabs.reloadAll();
        TD.explorer.render(allFiles);
        await finishSourceRefresh();
        return allFiles;
    }

    function applyTheme() {
        var theme = TD.getTheme();
        if (theme === 'auto') {
            document.documentElement.removeAttribute('data-theme');
        } else {
            document.documentElement.setAttribute('data-theme', theme);
        }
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
        if (TD.store.resetting || sourceTransitionBlocked()) {
            return false;
        }
        var hadOpenTabs = Boolean(TD.tabs && typeof TD.tabs.hasOpenTabs === 'function' &&
            TD.tabs.hasOpenTabs());
        TD.sources.set(provider, meta);
        invalidateSourceViews();
        if (provider.kind === 'local') {
            // Local folder: hard offline mode, zero network requests from now on.
            TD.net.installOfflineGuard();
        }
        try {
            if (hadOpenTabs) {
                if (!TD.tabs || typeof TD.tabs.prepareReload !== 'function' ||
                        typeof TD.tabs.reloadAll !== 'function') {
                    throw new Error(TD.t('err.refreshSource'));
                }
                // Do not leave the previous source visible during the index read.
                if (TD.tabs.prepareReload() === false) {
                    throw new Error(TD.t('err.refreshSource'));
                }
            }
            allFiles = await provider.listFiles(true);
            if (TD.store.resetting) {
                return false;
            }
            if (hadOpenTabs) {
                // Reuse the existing tab objects; restore() would duplicate them.
                await TD.tabs.reloadAll();
            }
            TD.explorer.render(allFiles);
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
        if (TD.store.resetting) {
            return false;
        }
        if (!hadOpenTabs) {
            var restored = TD.tabs.restore();
            if (!restored) {
                // First visit with a source: land on the graph view.
                TD.tabs.openGraph();
            }
            if (TD.sidebar && TD.sidebar.refresh) {
                TD.sidebar.refresh();
            }
        } else {
            await finishSourceRefresh();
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

    function setResetStatus(msg, isError) {
        var el = document.getElementById('cfg-reset-status');
        el.textContent = msg || '';
        el.className = isError ? 'modal-hint error-text' : 'modal-hint';
    }

    function setResettingUi(resetting) {
        var controls = document.getElementById('source-modal').querySelectorAll('button, input, select');
        if (resetting) {
            resetDisabledStates = Array.prototype.map.call(controls, function (el) {
                return { element: el, disabled: el.disabled };
            });
            Array.prototype.forEach.call(controls, function (el) { el.disabled = true; });
            return;
        }
        resetDisabledStates.forEach(function (state) {
            state.element.disabled = state.disabled;
        });
        resetDisabledStates = [];
    }

    function hideResetConfirmation() {
        document.getElementById('reset-confirm').classList.add('hidden');
        document.getElementById('cfg-reset').setAttribute('aria-expanded', 'false');
    }

    function showResetConfirmation() {
        if (TD.store.resetting) {
            return;
        }
        document.getElementById('reset-confirm').classList.remove('hidden');
        document.getElementById('cfg-reset').setAttribute('aria-expanded', 'true');
        setResetStatus('', false);
        document.getElementById('cfg-reset-cancel').focus();
    }

    function cancelResetConfirmation() {
        if (TD.store.resetting) {
            return;
        }
        hideResetConfirmation();
        document.getElementById('cfg-reset').focus();
    }

    async function resetSettings() {
        if (TD.store.resetting) {
            return;
        }
        TD.store.resetting = true;
        setResettingUi(true);
        setResetStatus(TD.t('settings.resetting'), false);
        try {
            TD.store.clearAppData();
            await TD.sources.clearLocalPersistence(function () {
                setResetStatus(TD.t('settings.resetBlocked'), true);
            });
            // Drop source parameters and the hash so first-run defaults are used.
            window.location.replace(window.location.pathname);
        } catch (err) {
            // Storage deletion can be partial; never claim that the reset succeeded.
            TD.store.resetting = false;
            setResettingUi(false);
            var message = err && err.message ? err.message : String(err);
            setResetStatus(TD.t('settings.resetError', { message: message }), true);
            document.getElementById('cfg-reset-confirm').focus();
        }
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

    function scrollSettingsTabIntoView(button, mobile) {
        var horizontal = typeof mobile === 'boolean' ? mobile : TD.layout.isMobile();
        var nav = document.getElementById('settings-nav');
        if (!horizontal || !nav || !button) {
            return;
        }
        // Scroll only the tab strip, never the page or the modal content.
        var navRect = nav.getBoundingClientRect();
        var buttonRect = button.getBoundingClientRect();
        if (buttonRect.left < navRect.left) {
            nav.scrollLeft -= navRect.left - buttonRect.left;
        } else if (buttonRect.right > navRect.right) {
            nav.scrollLeft += buttonRect.right - navRect.right;
        }
    }

    function syncSettingsOrientation(mobile) {
        var nav = document.getElementById('settings-nav');
        if (!nav) {
            return;
        }
        var horizontal = typeof mobile === 'boolean' ? mobile : TD.layout.isMobile();
        nav.setAttribute('aria-orientation', horizontal ? 'horizontal' : 'vertical');
        if (horizontal) {
            scrollSettingsTabIntoView(nav.querySelector('[aria-selected="true"]'), horizontal);
        }
    }

    function showSettingsPanel(panel) {
        TD.customSelect.closeAll();
        var selectedPanel = SETTINGS_PANELS.indexOf(panel) === -1 ? 'source' : panel;
        var selectedButton = null;
        SETTINGS_PANELS.forEach(function (name) {
            var isSelected = name === selectedPanel;
            document.getElementById('settings-panel-' + name).classList.toggle('hidden', !isSelected);
            var button = document.getElementById('settings-nav-' + name);
            button.setAttribute('aria-selected', isSelected ? 'true' : 'false');
            button.tabIndex = isSelected ? 0 : -1;
            if (isSelected) {
                selectedButton = button;
            }
        });
        scrollSettingsTabIntoView(selectedButton);
    }

    function showSourcePanel(kind) {
        var selectedKind = SOURCE_TYPES.indexOf(kind) === -1 ? 'local' : kind;
        document.getElementById('cfg-source-type').value = selectedKind;
        SOURCE_TYPES.forEach(function (type) {
            document.getElementById('source-panel-' + type).classList.toggle('hidden', type !== selectedKind);
        });
    }

    function openSourceModal() {
        if (!TD.store.resetting) {
            hideResetConfirmation();
            setResetStatus('', false);
            setResettingUi(false);
        }
        fillGithubForm();
        fillGitlabForm();
        var activeSource = TD.sources.get();
        var savedSource = TD.getSavedSource();
        showSourcePanel(activeSource ? activeSource.kind : savedSource && savedSource.kind);
        showSettingsPanel('source');
        document.getElementById('cfg-theme').value = TD.getTheme();
        document.getElementById('cfg-lang').value = TD.i18n.lang();
        document.getElementById('cfg-show-sizes').checked = TD.getShowSizes();
        document.getElementById('cfg-show-extensions').checked = TD.getShowExtensions();
        document.getElementById('cfg-sort').value = TD.getSortOrder();
        document.getElementById('cfg-show-hidden-files').checked = TD.getShowHiddenFiles();
        document.getElementById('cfg-tab-close-left').checked = TD.getTabCloseLeft();
        TD.customSelect.refreshAll();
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
        // The modal was hidden during panel selection, so measure again after showing it.
        scrollSettingsTabIntoView(document.getElementById('settings-nav-source'));
    }

    function closeSourceModal() {
        if (TD.store.resetting) {
            return;
        }
        TD.customSelect.closeAll();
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
        syncSettingsOrientation();
        TD.layout.onChange(syncSettingsOrientation);
        document.getElementById('btn-source').addEventListener('click', openSourceModal);
        SETTINGS_PANELS.forEach(function (name) {
            document.getElementById('settings-nav-' + name).addEventListener('click', function () {
                showSettingsPanel(name);
            });
        });
        document.getElementById('settings-nav').addEventListener('keydown', function (ev) {
            var current = SETTINGS_PANELS.findIndex(function (name) {
                return document.activeElement.id === 'settings-nav-' + name;
            });
            if (current === -1) {
                return;
            }
            var next = null;
            var horizontal = TD.layout.isMobile();
            var forwardKey = horizontal ? 'ArrowRight' : 'ArrowDown';
            var backwardKey = horizontal ? 'ArrowLeft' : 'ArrowUp';
            var alternateForwardKey = horizontal ? 'ArrowDown' : 'ArrowRight';
            var alternateBackwardKey = horizontal ? 'ArrowUp' : 'ArrowLeft';
            // Primary arrows follow the orientation; opposite arrows remain as aliases.
            if (ev.key === forwardKey || ev.key === alternateForwardKey) {
                next = (current + 1) % SETTINGS_PANELS.length;
            } else if (ev.key === backwardKey || ev.key === alternateBackwardKey) {
                next = (current - 1 + SETTINGS_PANELS.length) % SETTINGS_PANELS.length;
            } else if (ev.key === 'Home') {
                next = 0;
            } else if (ev.key === 'End') {
                next = SETTINGS_PANELS.length - 1;
            }
            if (next !== null) {
                ev.preventDefault();
                ev.stopPropagation();
                showSettingsPanel(SETTINGS_PANELS[next]);
                document.getElementById('settings-nav-' + SETTINGS_PANELS[next]).focus();
            }
        });
        document.getElementById('cfg-source-type').addEventListener('change', function (ev) {
            showSourcePanel(ev.target.value); // Only change the visible form, not the active source.
        });
        document.getElementById('src-close').addEventListener('click', closeSourceModal);
        document.getElementById('cfg-reset').addEventListener('click', showResetConfirmation);
        document.getElementById('cfg-reset-cancel').addEventListener('click', cancelResetConfirmation);
        document.getElementById('cfg-reset-confirm').addEventListener('click', resetSettings);
        document.getElementById('reset-confirm').addEventListener('keydown', function (ev) {
            if (ev.key === 'Escape') {
                ev.preventDefault();
                ev.stopPropagation();
                cancelResetConfirmation();
            }
        });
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
        document.getElementById('cfg-show-sizes').addEventListener('change', function (ev) {
            TD.setShowSizes(ev.target.checked);
            TD.ui.applyShowSizes();
        });
        document.getElementById('cfg-show-extensions').addEventListener('change', function (ev) {
            TD.setShowExtensions(ev.target.checked);
            TD.explorer.render(); // re-render so file names show or hide their extension
            TD.tabs.refreshTitles(); // update open tabs and the overflow menu too
            if (TD.sidebar && TD.sidebar.refresh) {
                TD.sidebar.refresh(); // update the active-note label too
            }
        });
        document.getElementById('cfg-sort').addEventListener('change', function (ev) {
            TD.setSortOrder(ev.target.value);
            TD.explorer.render(); // re-render with the new sort order
        });
        document.getElementById('cfg-show-hidden-files').addEventListener('change', function (ev) {
            TD.setShowHiddenFiles(ev.target.checked);
            TD.explorer.render(); // re-render so hidden files appear or disappear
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

    // Handle in-note find and the new-tab menu. Browsers may reserve
    // Cmd/Ctrl+T before the page receives it; then the native new tab wins.
    // Modal dialogs keep their own keyboard behaviour.
    function wireKeyboardShortcuts() {
        document.addEventListener('keydown', function (ev) {
            if (!(ev.metaKey || ev.ctrlKey) || ev.altKey || ev.shiftKey || ev.repeat) {
                return;
            }
            var key = String(ev.key).toLowerCase();
            if (key !== 'f' && key !== 't') {
                return;
            }
            if (document.querySelector('.modal:not(.hidden)')) {
                return;
            }
            var handled = key === 'f' ? TD.tabs.openFindInActiveNote() : TD.tabs.toggleNewTabMenu(true);
            if (handled) {
                ev.preventDefault();
                ev.stopPropagation();
            }
        }, true);
    }

    // ---- Boot ----

    async function init() {
        TD.layout.init();
        applyTheme();
        applySidebar();
        TD.ui.applySidebarWidth();
        TD.ui.applyShowSizes();
        TD.ui.applyTabClose();
        TD.ui.applyVersion();
        TD.tabs.init();
        wireSidebarResize();
        TD.ui.fillIcons();
        TD.i18n.apply();
        if (TD.sidebar && TD.sidebar.init) {
            TD.sidebar.init();
        }
        TD.customSelect.init();
        TD.search.init();
        wireKeyboardShortcuts();
        window.addEventListener('beforeunload', function (ev) {
            if (!TD.tabs.hasUnsavedChanges()) {
                return;
            }
            ev.preventDefault();
            ev.returnValue = '';
        });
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
        document.getElementById('btn-reload').addEventListener('click', async function () {
            var button = document.getElementById('btn-reload');
            if (sourceReloadPending) {
                return;
            }
            sourceReloadPending = true;
            button.disabled = true;
            try {
                await reloadSource();
            } catch (err) {
                TD.ui.toast(err.message, 'error');
            } finally {
                sourceReloadPending = false;
                button.disabled = false;
            }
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
        refreshAfterSave: refreshAfterSave,
        reloadSource: reloadSource,
        openQuickpick: openQuickpick
    };
})();
