// Markdown tab: loads one note and shows it either pretty rendered
// (marked + DOMPurify) or as plain text. Internal links to other .md notes open
// in a new tab; relative images resolve against the repo (raw URL when public,
// data URL through the API when a token is set). Editing is intentionally not
// supported yet.
window.TD = window.TD || {};

TD.markdownTab = (function () {
    // Mount the view for `path` inside `panel`. Returns a handle with destroy().
    function mount(panel, path) {
        var mode = 'pretty'; // 'pretty' | 'raw'
        var text = null;
        var destroyed = false;

        panel.innerHTML = '';
        panel.classList.add('markdown-panel');

        var toolbar = document.createElement('div');
        toolbar.className = 'note-toolbar';
        var pathLabel = document.createElement('span');
        pathLabel.className = 'note-path';
        pathLabel.textContent = path;
        var seg = document.createElement('div');
        seg.className = 'seg';
        var btnPretty = document.createElement('button');
        btnPretty.textContent = 'Bonita';
        btnPretty.dataset.mode = 'pretty';
        var btnRaw = document.createElement('button');
        btnRaw.textContent = 'Texto plano';
        btnRaw.dataset.mode = 'raw';
        seg.appendChild(btnPretty);
        seg.appendChild(btnRaw);
        var reloadBtn = document.createElement('button');
        reloadBtn.className = 'tool-btn';
        reloadBtn.textContent = '⟳ Recargar';
        reloadBtn.title = 'Volver a descargar la nota desde GitHub';
        toolbar.appendChild(pathLabel);
        toolbar.appendChild(seg);
        toolbar.appendChild(reloadBtn);

        var content = document.createElement('div');
        content.className = 'note-content';

        panel.appendChild(toolbar);
        panel.appendChild(content);

        function setMode(next) {
            mode = next;
            btnPretty.classList.toggle('active', mode === 'pretty');
            btnRaw.classList.toggle('active', mode === 'raw');
            render();
        }

        btnPretty.addEventListener('click', function () { setMode('pretty'); });
        btnRaw.addEventListener('click', function () { setMode('raw'); });
        reloadBtn.addEventListener('click', function () { load(true); });

        function status(msg, isError) {
            content.innerHTML = '';
            var div = document.createElement('div');
            div.className = 'note-status' + (isError ? ' error' : '');
            div.textContent = msg;
            content.appendChild(div);
        }

        // Resolve a relative media src (image) against the repo: raw URL for
        // public repos, data URL via the blobs API when a token is set.
        async function resolveMedia(src) {
            if (/^(https?:|data:|blob:)/i.test(src)) {
                return src;
            }
            var resolved = TD.links.resolveTarget(path, src);
            if (!resolved) {
                return src;
            }
            if (TD.api.hasToken()) {
                var tree = await TD.api.getTree();
                var entry = tree.entries.get(resolved);
                if (entry && entry.sha) {
                    return await TD.api.getBlobDataUrl(resolved, entry.sha);
                }
                return src;
            }
            return TD.api.rawUrl(resolved);
        }

        async function renderPretty() {
            if (text === null) {
                return;
            }
            var index = TD.links.buildWikilinkIndex(TD.main ? TD.main.notePaths() : []);
            var md = TD.links.wikilinksToMdLinks(text, index);
            var html = marked.parse(md, { gfm: true, breaks: false });
            // Sanitise before injecting: notes come from a git repo, but we never
            // trust them as raw HTML.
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
                    // Non-markdown file inside the repo: open the raw URL in a new tab
                    // when public; with a token we cannot link directly, so we toast.
                    if (TD.api.hasToken()) {
                        a.addEventListener('click', function (ev) {
                            ev.preventDefault();
                            TD.ui.toast('Archivo del repo (no .md): ' + resolved, '');
                        });
                    } else {
                        a.setAttribute('href', TD.api.rawUrl(resolved));
                        a.setAttribute('target', '_blank');
                        a.setAttribute('rel', 'noopener noreferrer');
                    }
                }
            });

            // Resolve relative image sources.
            var imgs = Array.from(wrapper.querySelectorAll('img[src]'));
            imgs.forEach(function (img) {
                var src = img.getAttribute('src');
                if (!src || /^(https?:|data:|blob:)/i.test(src)) {
                    return;
                }
                resolveMedia(src).then(function (url) {
                    if (!destroyed && url && url !== src) {
                        img.setAttribute('src', url);
                    }
                }).catch(function () { /* leave the broken image icon */ });
            });

            content.innerHTML = '';
            content.appendChild(wrapper);
        }

        function renderRaw() {
            content.innerHTML = '';
            var pre = document.createElement('pre');
            pre.className = 'raw-md';
            pre.textContent = text === null ? '' : text;
            content.appendChild(pre);
        }

        function render() {
            if (mode === 'raw') {
                renderRaw();
            } else {
                renderPretty();
            }
        }

        async function load(force) {
            status('Cargando ' + path + '…');
            try {
                text = await TD.api.getNoteText(path, force);
                render();
            } catch (err) {
                status(err.message, true);
            }
        }

        setMode('pretty');
        load(false);

        return {
            destroy: function () {
                destroyed = true;
            }
        };
    }

    return { mount: mount };
})();
