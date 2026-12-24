// Sidebar file explorer. It is rooted at the active source root (the picked
// local folder, or the notes root inside the repo) and there is deliberately no
// way to navigate above it: the tree is built only from the files under it.
// All paths handled here are relative to that root.
window.TD = window.TD || {};

TD.explorer = (function () {
    var files = []; // [{ path, size, sha }] relative to the source root

    function src() {
        return TD.sources.get();
    }

    // Human-readable size: 812 B, 4.2 KB, 1.3 MB…
    function formatSize(bytes) {
        if (bytes === null || bytes === undefined || !isFinite(Number(bytes))) {
            return ''; // unknown size (GitLab tree entries carry no size)
        }
        var n = Number(bytes);
        var units = ['B', 'KB', 'MB', 'GB', 'TB'];
        var u = 0;
        while (n >= 1024 && u < units.length - 1) {
            n /= 1024;
            u++;
        }
        var val = u === 0 ? String(n) : String(Math.round(n * 10) / 10);
        return val + ' ' + units[u];
    }

    // Build a nested tree from the flat list of root-relative paths.
    function buildTree() {
        var root = { name: '', relPath: '', type: 'dir', children: [] };
        var dirs = { '': root };
        var hideDot = TD.getHideDotfiles();
        files.forEach(function (f) {
            // With "hide dotfiles" on, skip dotfiles and anything inside dotfolders.
            if (hideDot && f.path.split('/').some(function (p) { return p.charAt(0) === '.'; })) {
                return;
            }
            var parts = f.path.split('/');
            var node = root;
            var acc = '';
            for (var i = 0; i < parts.length; i++) {
                acc = acc ? acc + '/' + parts[i] : parts[i];
                var isFile = i === parts.length - 1;
                if (!dirs[acc]) {
                    var child = {
                        name: parts[i],
                        relPath: acc,
                        type: isFile ? 'file' : 'dir',
                        children: [],
                        file: isFile ? f : null
                    };
                    dirs[acc] = child;
                    node.children.push(child);
                }
                node = dirs[acc];
            }
        });
        // Aggregate sizes bottom-up so every folder shows its total size.
        function sumSizes(node) {
            var total = 0;
            node.children.forEach(function (c) {
                total += c.type === 'file' ? (c.file ? c.file.size : 0) : sumSizes(c);
            });
            node.size = total;
            return total;
        }
        sumSizes(root);
        // Sort according to the configured order (Spanish locale for names).
        function sortRec(node) {
            var order = TD.getSortOrder();
            node.children.sort(function (a, b) {
                if (order !== 'mixed' && a.type !== b.type) {
                    // foldersFirst / type / size keep folders on top; filesFirst does not.
                    if (order === 'filesFirst') {
                        return a.type === 'file' ? -1 : 1;
                    }
                    return a.type === 'dir' ? -1 : 1;
                }
                if (order === 'type' && a.type === 'file' && b.type === 'file') {
                    var ea = (a.name.split('.').pop() || '').toLowerCase();
                    var eb = (b.name.split('.').pop() || '').toLowerCase();
                    if (ea !== eb) {
                        return ea.localeCompare(eb, 'es');
                    }
                }
                if (order === 'size') {
                    var sa = a.type === 'file' ? (a.file ? Number(a.file.size) || 0 : 0) : (Number(a.size) || 0);
                    var sb = b.type === 'file' ? (b.file ? Number(b.file.size) || 0 : 0) : (Number(b.size) || 0);
                    if (sa !== sb) {
                        return sb - sa; // largest first (folders by their aggregated size)
                    }
                }
                return a.name.localeCompare(b.name, 'es');
            });
            node.children.forEach(sortRec);
        }
        sortRec(root);
        return root;
    }

    function openFolders() {
        return new Set(TD.store.get('tdgna_open_folders', null) || []);
    }

    function saveOpenFolders(set) {
        TD.store.set('tdgna_open_folders', Array.from(set));
    }

    function renderRow(node, container, open) {
        var row = document.createElement('div');
        row.className = 'exp-row ' + node.type;
        row.setAttribute('role', 'treeitem');
        var toggle = document.createElement('span');
        toggle.className = 'exp-toggle';
        var icon = document.createElement('span');
        icon.className = 'exp-icon';
        var name = document.createElement('span');
        name.className = 'exp-name';
        // With the "show extensions" setting off, files display without their
        // extension (folders always keep their full name; dotfiles like
        // ".gitignore" are not stripped either).
        var shown = node.name;
        if (node.type === 'file' && !TD.getShowExtensions()) {
            var m = /^(.+?)(\.[^./]+)$/.exec(node.name);
            if (m) {
                shown = m[1];
            }
        }
        name.textContent = shown;
        name.title = node.relPath;
        var size = document.createElement('span');
        size.className = 'exp-size';
        size.textContent = formatSize(node.type === 'file' ? (node.file ? node.file.size : 0) : (node.size || 0));
        row.appendChild(toggle);
        row.appendChild(icon);
        row.appendChild(name);
        row.appendChild(size);

        if (node.type === 'dir') {
            var isOpen = open.has(node.relPath);
            toggle.innerHTML = TD.icons.chevron;
            icon.innerHTML = isOpen ? TD.icons.folderOpen : TD.icons.folder;
            row.classList.toggle('open', isOpen);
            row.addEventListener('click', function () {
                if (isOpen) {
                    open.delete(node.relPath);
                } else {
                    open.add(node.relPath);
                }
                saveOpenFolders(open);
                render(files);
            });
            container.appendChild(row);
            if (isOpen) {
                var children = document.createElement('div');
                children.className = 'exp-children';
                node.children.forEach(function (child) {
                    renderRow(child, children, open);
                });
                container.appendChild(children);
            }
        } else {
            var isMd = /\.md$/i.test(node.name);
            icon.innerHTML = isMd ? TD.icons.note : TD.icons.file;
            if (!isMd) {
                row.classList.add('disabled');
                row.title = TD.t('explorer.onlyMd');
            } else {
                row.addEventListener('click', function () {
                    TD.tabs.openNote(node.relPath);
                });
            }
            container.appendChild(row);
        }
    }

    function render(fileList) {
        if (fileList) {
            files = fileList;
        }
        var rootEl = document.getElementById('explorer');
        var rootLabel = document.getElementById('explorer-root');
        var s = src();
        // Root folder name in the header row; the reload button sits on its right.
        rootLabel.textContent = s ? s.rootLabel : '…';
        rootLabel.title = s ? s.rootLabel : '';
        rootEl.innerHTML = '';
        if (!s) {
            var empty0 = document.createElement('div');
            empty0.className = 'exp-empty';
            empty0.textContent = TD.t('explorer.noSource');
            rootEl.appendChild(empty0);
            return;
        }
        if (!files.length) {
            var empty = document.createElement('div');
            empty.className = 'exp-empty';
            empty.textContent = TD.t('explorer.noFiles', { root: s.rootLabel });
            rootEl.appendChild(empty);
            return;
        }
        var tree = buildTree();
        var savedOpen = TD.store.get('tdgna_open_folders', null);
        var open = new Set(Array.isArray(savedOpen) ? savedOpen : []);
        if (!Array.isArray(savedOpen)) {
            // First run only: expand the top level so the structure is visible.
            // Afterwards the saved state is respected, so top-level folders can
            // be collapsed like any other folder.
            tree.children.forEach(function (child) {
                if (child.type === 'dir') {
                    open.add(child.relPath);
                }
            });
            saveOpenFolders(open);
        }
        tree.children.forEach(function (child) {
            renderRow(child, rootEl, open);
        });
    }

    return { render: render };
})();
