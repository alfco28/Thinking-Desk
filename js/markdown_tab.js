// Markdown tab: loads one note from the active source and shows it either
// pretty rendered (marked + DOMPurify) or as plain text. Internal links to
// other .md notes open in a new tab; relative media resolve through the source
// (raw URL / data URL for GitHub, blob: URL for a local folder). Providers that
// explicitly support writing expose Edit: hybrid blocks in pretty mode and the
// TD.noteEditor modal in plain mode. Writable pretty notes also expose their
// blocks directly: clicking text starts the hybrid editor without using Edit.
window.TD = window.TD || {};

TD.markdownTab = (function () {
    var nextMenuId = 1;

    // Unwrap search marks without re-rendering the note.
    function clearHighlightMarks(panel) {
        var marks = panel.querySelectorAll('mark.search-hit');
        marks.forEach(function (mark) {
            var parent = mark.parentNode;
            if (!parent) {
                return;
            }
            parent.replaceChild(document.createTextNode(mark.textContent), mark);
            parent.normalize();
        });
        return marks.length;
    }

    // Mount the view for `path` (root-relative) inside `panel`. Returns a handle
    // with reload(), applyEntry(), prepareReload() and destroy().
    function mount(panel, path, opts) {
        var mode = 'pretty'; // 'pretty' | 'raw'
        var text = null;
        var loadedSource = null;
        var versionSha = null;
        var destroyed = false;
        var loadGeneration = 0;
        var inline = null;
        var inlineSavePending = false;
        var directBlocks = false;
        var highlight = opts && opts.highlight ? String(opts.highlight) : '';
        var menuId = 'note-tools-menu-' + nextMenuId++;

        panel.innerHTML = '';
        panel.classList.add('markdown-panel');

        var content = document.createElement('div');
        content.className = 'note-content';

        // Three-dots button floating at the top right of the panel; its menu
        // holds the path, mode, find, optional edit, export and reload actions, so the
        // note text starts at the very top of the panel.
        var menuBtn = document.createElement('button');
        menuBtn.type = 'button';
        menuBtn.className = 'icon-btn panel-menu-btn';
        menuBtn.title = TD.t('panel.tools');
        menuBtn.innerHTML = '<span class="ic">' + TD.icons.dots + '</span>';
        var menu = document.createElement('div');
        menu.className = 'panel-menu context-menu hidden';
        menu.id = menuId;
        menuBtn.setAttribute('aria-controls', menuId);
        menuBtn.setAttribute('aria-expanded', 'false');
        menuBtn.setAttribute('aria-haspopup', 'menu');
        var pathItem = document.createElement('div');
        pathItem.className = 'pm-path';
        pathItem.textContent = path;
        pathItem.title = path;
        var seg = document.createElement('div');
        seg.className = 'seg';
        var btnPretty = document.createElement('button');
        btnPretty.textContent = TD.t('note.pretty');
        btnPretty.dataset.mode = 'pretty';
        var btnRaw = document.createElement('button');
        btnRaw.textContent = TD.t('note.raw');
        btnRaw.dataset.mode = 'raw';
        seg.appendChild(btnPretty);
        seg.appendChild(btnRaw);
        var findItem = document.createElement('button');
        findItem.type = 'button';
        findItem.className = 'pm-item';
        findItem.innerHTML = '<span class="ic">' + TD.icons.search + '</span> ' + TD.t('note.find');
        findItem.title = TD.t('note.findShortcut');
        var editItem = document.createElement('button');
        editItem.type = 'button';
        editItem.className = 'pm-item hidden';
        editItem.innerHTML = '<span class="ic">' + TD.icons.edit + '</span> ' + TD.t('note.edit');
        var reloadItem = document.createElement('button');
        reloadItem.type = 'button';
        reloadItem.className = 'pm-item';
        reloadItem.innerHTML = '<span class="ic">' + TD.icons.reload + '</span> ' + TD.t('note.reload');
        reloadItem.title = 'Volver a leer la nota desde la fuente actual';
        var exportItem = document.createElement('button');
        exportItem.type = 'button';
        exportItem.className = 'pm-item export-toggle';
        exportItem.innerHTML = '<span class="ic">' + TD.icons.file + '</span> ' + TD.t('note.export') +
            '<span class="export-chevron" aria-hidden="true">▾</span>';
        exportItem.setAttribute('aria-haspopup', 'menu');
        exportItem.setAttribute('aria-expanded', 'false');
        exportItem.setAttribute('aria-controls', menuId + '-export');
        var exportMenu = document.createElement('div');
        exportMenu.id = menuId + '-export';
        exportMenu.className = 'export-submenu context-menu hidden';
        exportMenu.setAttribute('role', 'menu');
        var exportWrapper = document.createElement('div');
        exportWrapper.className = 'export-menu-wrapper';
        exportWrapper.appendChild(exportItem);
        exportWrapper.appendChild(exportMenu);
        ['markdown', 'html', 'json'].forEach(function (format) {
            var formatItem = document.createElement('button');
            formatItem.type = 'button';
            formatItem.className = 'pm-item export-format';
            formatItem.dataset.format = format;
            formatItem.setAttribute('role', 'menuitem');
            formatItem.textContent = format === 'markdown' ? 'Markdown' : format.toUpperCase();
            formatItem.addEventListener('click', function (ev) {
                ev.stopPropagation();
                exportNote(format);
            });
            exportMenu.appendChild(formatItem);
        });

        menu.appendChild(pathItem);
        menu.appendChild(seg);
        menu.appendChild(findItem);
        menu.appendChild(editItem);
        menu.appendChild(exportWrapper);
        menu.appendChild(reloadItem);

        panel.appendChild(content);
        panel.appendChild(menuBtn);
        panel.appendChild(menu);
        var find = TD.noteFind ? TD.noteFind.mount(panel, content) : null;

        function sourceCanEdit(src) {
            return Boolean(src && TD.noteEditor && typeof TD.noteEditor.open === 'function' &&
                typeof src.canWrite === 'function' && src.canWrite() && typeof src.writeText === 'function');
        }

        function inlineSupported() {
            return Boolean(TD.inlineEditor && typeof TD.inlineEditor.start === 'function' &&
                typeof TD.inlineEditor.splitBlocks === 'function' &&
                typeof TD.inlineEditor.makeBlockElement === 'function');
        }

        function canEditLoadedNote() {
            return text !== null && Boolean(versionSha) && sourceCanEdit(loadedSource) &&
                TD.sources.get() === loadedSource;
        }

        function resetDirectBlocks() {
            directBlocks = false;
            content.classList.remove('direct-edit');
        }

        function syncEditAction() {
            var currentSource = TD.sources.get();
            var allowed = sourceCanEdit(currentSource) && loadedSource === currentSource;
            editItem.classList.toggle('hidden', !allowed);
            editItem.disabled = !allowed || Boolean(inline) || text === null || !versionSha;
            editItem.title = TD.t('note.edit');
        }

        function syncInlineControls() {
            var active = Boolean(inline);
            btnPretty.disabled = active;
            btnRaw.disabled = active;
            findItem.disabled = active;
            reloadItem.disabled = active;
            exportItem.disabled = active;
            syncEditAction();
        }

        function setMode(next) {
            if (inline) {
                TD.ui.toast(TD.t('inline.modeBlocked'), 'error');
                return false;
            }
            mode = next;
            btnPretty.classList.toggle('active', mode === 'pretty');
            btnRaw.classList.toggle('active', mode === 'raw');
            closeExportMenu();
            render();
        }

        function closeExportMenu() {
            exportMenu.classList.add('hidden');
            exportItem.setAttribute('aria-expanded', 'false');
        }

        function closeMenus() {
            closeExportMenu();
            menu.classList.add('hidden');
            menuBtn.setAttribute('aria-expanded', 'false');
        }

        function openExportMenu() {
            exportMenu.classList.remove('hidden');
            exportItem.setAttribute('aria-expanded', 'true');
            var firstItem = exportMenu.querySelector('button');
            if (firstItem) {
                firstItem.focus();
            }
        }

        function exportNote(format) {
            var label = format === 'markdown' ? 'Markdown' : format.toUpperCase();
            if (inline) {
                TD.ui.toast(TD.t('inline.modeBlocked'), 'error');
                closeMenus();
                return;
            }
            if (text === null || !TD.exporter || typeof TD.exporter.download !== 'function') {
                TD.ui.toast(TD.t('note.exportUnavailable'), 'error');
                closeMenus();
                menuBtn.focus();
                return;
            }
            try {
                TD.exporter.download(format, path, text);
                TD.ui.toast(TD.t('note.exportDone', { format: label }));
                closeMenus();
                menuBtn.focus();
            } catch (err) {
                TD.ui.toast(err.message, 'error');
            }
        }

        findItem.addEventListener('click', function () {
            if (find) {
                find.open();
            }
            closeMenus();
        });
        editItem.addEventListener('click', function () {
            syncEditAction();
            if (editItem.disabled) {
                TD.ui.toast(TD.t('note.editUnavailable'), 'error');
                closeMenus();
                return;
            }
            var editorSource = loadedSource;
            var editorText = text;
            var editorSha = versionSha;
            closeMenus();
            if (mode === 'pretty' && inlineSupported()) {
                startInline();
                return;
            }
            try {
                TD.noteEditor.open({
                    path: path,
                    text: editorText,
                    expectedSha: editorSha,
                    expectedText: editorText,
                    source: editorSource,
                    returnFocus: menuBtn,
                    onSaved: function (result, savedText) {
                        return TD.main.refreshAfterSave(path, editorSource, {
                            text: savedText,
                            sha: result && result.sha ? result.sha : null
                        });
                    }
                });
            } catch (err) {
                TD.ui.toast(err.message, 'error');
                menuBtn.focus();
            }
        });
        btnPretty.addEventListener('click', function () { setMode('pretty'); });
        btnRaw.addEventListener('click', function () { setMode('raw'); });
        reloadItem.addEventListener('click', function () { load(true); closeMenus(); });
        exportItem.addEventListener('click', function (ev) {
            ev.stopPropagation();
            if (exportMenu.classList.contains('hidden')) {
                openExportMenu();
            } else {
                closeExportMenu();
            }
        });
        exportItem.addEventListener('keydown', function (ev) {
            if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') {
                ev.preventDefault();
                ev.stopPropagation();
                openExportMenu();
            }
        });
        exportMenu.addEventListener('keydown', function (ev) {
            var items = Array.from(exportMenu.querySelectorAll('button'));
            if (!items.length) {
                return;
            }
            var current = items.indexOf(document.activeElement);
            var next = current;
            if (ev.key === 'ArrowDown') {
                next = current < 0 ? 0 : (current + 1) % items.length;
            } else if (ev.key === 'ArrowUp') {
                next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
            } else if (ev.key === 'Home') {
                next = 0;
            } else if (ev.key === 'End') {
                next = items.length - 1;
            } else if (ev.key === 'ArrowLeft') {
                ev.preventDefault();
                ev.stopPropagation();
                closeExportMenu();
                exportItem.focus();
                return;
            } else {
                return;
            }
            ev.preventDefault();
            ev.stopPropagation();
            items[next].focus();
        });
        menuBtn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            syncEditAction();
            TD.ui.toggleContextMenu(menu);
            closeExportMenu();
        });
        menu.addEventListener('click', function (ev) { ev.stopPropagation(); });
        content.addEventListener('click', onContentClick, true);

        function onContentClick(ev) {
            if (destroyed || inline || mode !== 'pretty' || !directBlocks) {
                return;
            }
            var target = ev.target;
            if (!target || typeof target.closest !== 'function') {
                return;
            }
            var element = target.closest('.inline-block');
            if (!element || element.parentNode !== content) {
                return;
            }
            var editButton = target.closest('.inline-block-edit');
            var control = target.closest('a, button, input, textarea, select, option');
            // Links and controls keep their normal behaviour in the resting
            // view. The pencil is the keyboard-accessible exception.
            if (control && !editButton) {
                return;
            }
            var index = Number(element.dataset.blockIndex);
            if (!Number.isInteger(index)) {
                return;
            }
            ev.preventDefault();
            ev.stopPropagation();
            startInline(index);
        }

        function onDocClick(ev) {
            if (menu.contains(ev.target) || menuBtn.contains(ev.target)) {
                return;
            }
            closeMenus();
        }
        function onDocKeydown(ev) {
            if (ev.key !== 'Escape') {
                return;
            }
            if (!exportMenu.classList.contains('hidden')) {
                ev.preventDefault();
                ev.stopPropagation();
                closeExportMenu();
                exportItem.focus();
            } else if (!menu.classList.contains('hidden')) {
                ev.preventDefault();
                ev.stopPropagation();
                closeMenus();
                menuBtn.focus();
            }
        }
        document.addEventListener('click', onDocClick, true);
        document.addEventListener('keydown', onDocKeydown, true);

        function status(msg, isError) {
            resetDirectBlocks();
            content.innerHTML = '';
            var div = document.createElement('div');
            div.className = 'note-status' + (isError ? ' error' : '');
            div.textContent = msg;
            content.appendChild(div);
        }

        function renderPrettyFragment(renderedText, context) {
            var src = context ? context.src : (loadedSource || TD.sources.get());
            var index = context ? context.index :
                TD.links.buildWikilinkIndex(TD.main ? TD.main.notePaths() : []);
            var md = TD.links.wikilinksToMdLinks(renderedText, index);
            var html = marked.parse(md, { gfm: true, breaks: false });
            // Sanitise before injecting: notes come from a folder/repo, but we
            // never trust them as raw HTML.
            var clean = DOMPurify.sanitize(html, {
                USE_PROFILES: { html: true },
                ADD_ATTR: ['target', 'rel']
            });
            var wrapper = document.createElement('div');
            wrapper.className = 'markdown-body';
            wrapper.innerHTML = clean;

            // Rewire links: internal .md links open in a tab instead of navigating.
            wrapper.querySelectorAll('a[href]').forEach(function (a) {
                var href = a.getAttribute('href');
                if (/^(https?:|mailto:)/i.test(href)) {
                    a.setAttribute('target', '_blank');
                    a.setAttribute('rel', 'noopener noreferrer');
                    return;
                }
                var resolved = TD.links.resolveTarget(path, href);
                if (!resolved) {
                    return; // pure anchor (#section): leave default behaviour
                }
                if (/\.md$/i.test(resolved)) {
                    a.classList.add('internal-link');
                    a.addEventListener('click', function (ev) {
                        ev.preventDefault();
                        TD.tabs.openNote(resolved);
                    });
                } else {
                    // Non-markdown file inside the source (image, PDF…): open it
                    // in a new browser tab through the provider's URL.
                    a.addEventListener('click', async function (ev) {
                        ev.preventDefault();
                        try {
                            var url = await src.mediaUrl(resolved);
                            if (url) {
                                window.open(url, '_blank', 'noopener');
                            } else {
                                TD.ui.toast('No se pudo abrir: ' + resolved, 'error');
                            }
                        } catch (err) {
                            TD.ui.toast(err.message, 'error');
                        }
                    });
                }
            });

            // Resolve relative image sources through the active source.
            var imgs = Array.from(wrapper.querySelectorAll('img[src]'));
            var isLocal = src && src.kind === 'local';
            imgs.forEach(function (img) {
                var srcAttr = img.getAttribute('src');
                if (!srcAttr) {
                    return;
                }
                if (/^https?:/i.test(srcAttr)) {
                    // Local mode performs no network requests at all: external
                    // images are blocked and shown as a placeholder instead.
                    if (isLocal) {
                        img.removeAttribute('src');
                        img.setAttribute('alt', TD.t('note.imgBlocked'));
                        img.classList.add('img-blocked');
                    }
                    return;
                }
                if (/^(data:|blob:)/i.test(srcAttr)) {
                    return;
                }
                var resolved = TD.links.resolveTarget(path, srcAttr);
                if (!resolved) {
                    return;
                }
                src.mediaUrl(resolved).then(function (url) {
                    if (!destroyed && url) {
                        img.setAttribute('src', url);
                    }
                }).catch(function () { /* leave the broken image icon */ });
            });

            return wrapper;
        }

        function makePrettyRenderer() {
            var context = {
                src: loadedSource || TD.sources.get(),
                index: TD.links.buildWikilinkIndex(TD.main ? TD.main.notePaths() : [])
            };
            return function (renderedText) {
                return renderPrettyFragment(renderedText, context);
            };
        }

        function renderPretty() {
            if (text === null) {
                return;
            }
            resetDirectBlocks();
            var renderer = makePrettyRenderer();
            var highlightRoot = null;
            if (canEditLoadedNote() && inlineSupported()) {
                try {
                    var blocks = TD.inlineEditor.splitBlocks(text);
                    content.innerHTML = '';
                    blocks.forEach(function (block, index) {
                        content.appendChild(TD.inlineEditor.makeBlockElement(blocks, index, renderer));
                    });
                    directBlocks = true;
                    content.classList.add('direct-edit');
                    highlightRoot = content;
                } catch (err) {
                    // A block rendering failure must not make the note unreadable.
                    resetDirectBlocks();
                }
            }
            if (!directBlocks) {
                var wrapper = renderer(text);
                content.innerHTML = '';
                content.appendChild(wrapper);
                highlightRoot = wrapper;
            }
            if (highlight) {
                highlightMatches(highlightRoot, highlight);
            }
        }

        // Wrap case-insensitive matches of q in <mark> inside text nodes.
        function highlightMatches(rootEl, q) {
            var needle = q.toLowerCase();
            if (!needle) {
                return;
            }
            var walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, null);
            var nodes = [];
            while (walker.nextNode()) {
                nodes.push(walker.currentNode);
            }
            nodes.forEach(function (node) {
                var text = node.nodeValue;
                var lower = text.toLowerCase();
                var idx = lower.indexOf(needle);
                if (idx === -1) {
                    return;
                }
                var frag = document.createDocumentFragment();
                var pos = 0;
                while (idx !== -1) {
                    frag.appendChild(document.createTextNode(text.slice(pos, idx)));
                    var mark = document.createElement('mark');
                    mark.className = 'search-hit';
                    mark.textContent = text.slice(idx, idx + q.length);
                    frag.appendChild(mark);
                    pos = idx + q.length;
                    idx = lower.indexOf(needle, pos);
                }
                frag.appendChild(document.createTextNode(text.slice(pos)));
                node.parentNode.replaceChild(frag, node);
            });
        }

        function renderRaw() {
            resetDirectBlocks();
            content.innerHTML = '';
            var pre = document.createElement('pre');
            pre.className = 'raw-md';
            pre.textContent = text === null ? '' : text;
            content.appendChild(pre);
        }

        function startInline(initialIndex) {
            if (inline || mode !== 'pretty' || !canEditLoadedNote() || !inlineSupported()) {
                TD.ui.toast(TD.t('note.editUnavailable'), 'error');
                return false;
            }
            var editorSource = loadedSource;
            closeMenus();
            if (find) {
                find.close();
            }
            resetDirectBlocks();
            try {
                inline = TD.inlineEditor.start({
                    container: content,
                    path: path,
                    text: text,
                    expectedSha: versionSha,
                    source: editorSource,
                    renderBlock: makePrettyRenderer(),
                    isActive: function () {
                        return !destroyed && panel.classList.contains('active');
                    },
                    onDirtyChange: function (isDirty) {
                        if (!destroyed && TD.tabs && typeof TD.tabs.setNoteDirty === 'function') {
                            TD.tabs.setNoteDirty(path, isDirty);
                        }
                    },
                    onSaved: async function (result, savedText) {
                        // applyEntry() may now update the canonical tab state,
                        // but must not render over the locked inline editor.
                        inlineSavePending = true;
                        loadedSource = editorSource;
                        text = savedText;
                        versionSha = String(result.sha);
                        await TD.main.refreshAfterSave(path, editorSource, {
                            text: savedText,
                            sha: String(result.sha)
                        });
                    },
                    onExit: function () {
                        inline = null;
                        inlineSavePending = false;
                        syncInlineControls();
                        if (!destroyed) {
                            render();
                        }
                    }
                });
                syncInlineControls();
                if (Number.isInteger(initialIndex) && !inline.activateBlock(initialIndex)) {
                    throw new Error(TD.t('note.editUnavailable'));
                }
                return true;
            } catch (err) {
                if (inline && typeof inline.destroy === 'function') {
                    try {
                        inline.destroy();
                    } catch (destroyError) {
                        // Preserve the error that prevented the editor from opening.
                    }
                }
                inline = null;
                inlineSavePending = false;
                resetDirectBlocks();
                content.classList.remove('inline-editing');
                if (TD.tabs && typeof TD.tabs.setNoteDirty === 'function') {
                    TD.tabs.setNoteDirty(path, false);
                }
                try {
                    render();
                } catch (renderError) {
                    status(renderError.message, true);
                }
                TD.ui.toast(err.message, 'error');
                return false;
            }
        }

        function render() {
            if (inline) {
                return;
            }
            if (mode === 'raw') {
                renderRaw();
            } else {
                renderPretty();
            }
            if (find) {
                find.refresh();
            }
        }

        function beginLoad(src) {
            // Invalidate older reads before clearing the visible note. A slow
            // response must never paint over a newer reload or a confirmed save.
            loadGeneration += 1;
            text = null;
            versionSha = null;
            loadedSource = src;
            syncEditAction();
            status(TD.t('note.loading', { path: path }));
            return loadGeneration;
        }

        async function load(force) {
            if (inline) {
                TD.ui.toast(TD.t('inline.reloadBlocked'), 'error');
                return false;
            }
            var src = TD.sources.get();
            var generation = beginLoad(src);
            try {
                var entry;
                if (src && typeof src.readTextEntry === 'function') {
                    entry = await src.readTextEntry(path, force);
                } else {
                    entry = { text: await src.readText(path, force), sha: null };
                }
                if (destroyed || generation !== loadGeneration || TD.sources.get() !== src) {
                    // A newer load owns the view now; this is not a read failure.
                    return null;
                }
                text = entry.text;
                versionSha = entry.sha || null;
                render();
                syncEditAction();
                return true;
            } catch (err) {
                if (!destroyed && generation === loadGeneration && TD.sources.get() === src) {
                    status(err.message, true);
                    syncEditAction();
                    if (find) {
                        find.refresh();
                    }
                }
                return (destroyed || generation !== loadGeneration || TD.sources.get() !== src) ? null : false;
            }
        }

        function prepareReload() {
            if (inline) {
                return false;
            }
            // Clear stale content synchronously while the source index is read.
            beginLoad(TD.sources.get());
            return true;
        }

        function applyEntry(entry, expectedSource) {
            var src = TD.sources.get();
            if (destroyed || (inline && !inlineSavePending) ||
                (expectedSource && src !== expectedSource) ||
                !entry || typeof entry.text !== 'string' ||
                typeof entry.sha !== 'string' || !entry.sha) {
                return false;
            }
            // A confirmed write is already a fresh, authoritative note version.
            // Invalidate any older read before publishing its text and version.
            loadGeneration += 1;
            loadedSource = src;
            text = entry.text;
            versionSha = entry.sha;
            if (!inline) {
                render();
            }
            syncEditAction();
            return true;
        }

        setMode('pretty');
        syncEditAction();
        load(false);

        return {
            reload: function () {
                return load(true);
            },
            prepareReload: prepareReload,
            applyEntry: applyEntry,
            canReload: function () {
                return !destroyed && !inline;
            },
            hasUnsavedChanges: function () {
                return Boolean(inline && inline.isDirty());
            },
            destroy: function () {
                destroyed = true;
                loadGeneration += 1;
                resetDirectBlocks();
                content.removeEventListener('click', onContentClick, true);
                if (inline) {
                    inline.destroy();
                    inline = null;
                    inlineSavePending = false;
                }
                if (TD.tabs && typeof TD.tabs.setNoteDirty === 'function') {
                    TD.tabs.setNoteDirty(path, false);
                }
                if (find) {
                    find.destroy();
                }
                document.removeEventListener('click', onDocClick, true);
                document.removeEventListener('keydown', onDocKeydown, true);
            },
            openFind: function () {
                if (inline) {
                    TD.ui.toast(TD.t('inline.findBlocked'), 'error');
                    return false;
                }
                if (find) {
                    find.open();
                    return true;
                }
                return false;
            },
            closeFind: function () {
                if (find) {
                    find.close();
                }
            },
            clearHighlight: function () {
                highlight = '';
                if (inline) {
                    return;
                }
                var findIndex = find ? find.prepareForGlobalClear() : -1;
                clearHighlightMarks(panel);
                if (find) {
                    find.refresh(findIndex);
                }
            },
            setHighlight: function (q) {
                highlight = String(q || '');
                if (!inline) {
                    render();
                }
            }
        };
    }

    return { mount: mount };
})();
