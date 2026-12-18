// App entry point: applies the persisted UI preferences, loads the note index
// from GitHub, renders the sidebar and restores the open tabs. Also owns the
// settings modal (repo + token) and the quick note picker.
window.TD = window.TD || {};

TD.main = (function () {
    var allFiles = []; // every file under the notes root (for the explorer and picker)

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
        btn.textContent = theme === 'light' ? '☀️' : theme === 'dark' ? '🌙' : '🌓';
        btn.title = 'Tema actual: ' + (theme === 'auto' ? 'automático (según el sistema)' : theme === 'light' ? 'claro' : 'oscuro') +
            '. Clic para cambiar.';
    }

    function applySidebar() {
        document.body.classList.toggle('sidebar-hidden', !TD.getSidebarVisible());
    }

    function updateRepoBadge() {
        var c = TD.api.config();
        var badge = document.getElementById('repo-badge');
        badge.textContent = c.owner + '/' + c.repo + '@' + c.branch + ' · ' + (c.notesRoot || '.') + '/';
        badge.title = 'Repositorio leído: ' + c.owner + '/' + c.repo + ' (rama ' + c.branch + '), raíz de notas: ' + (c.notesRoot || '(raíz)');
    }

    // ---- Settings modal ----

    function openSettings() {
        var modal = document.getElementById('settings-modal');
        var c = TD.api.config();
        document.getElementById('cfg-owner').value = c.owner;
        document.getElementById('cfg-repo').value = c.repo;
        document.getElementById('cfg-branch').value = c.branch;
        document.getElementById('cfg-root').value = c.notesRoot;
        document.getElementById('cfg-token').value = TD.getToken();
        document.getElementById('cfg-status').textContent = '';
        document.getElementById('cfg-status').className = '';
        modal.classList.remove('hidden');
    }

    function initSettings() {
        var modal = document.getElementById('settings-modal');
        document.getElementById('btn-settings').addEventListener('click', openSettings);
        document.getElementById('cfg-close').addEventListener('click', function () {
            modal.classList.add('hidden');
        });
        document.getElementById('cfg-save').addEventListener('click', function () {
            TD.store.set('tdgna_config', {
                owner: document.getElementById('cfg-owner').value.trim(),
                repo: document.getElementById('cfg-repo').value.trim(),
                branch: document.getElementById('cfg-branch').value.trim(),
                notesRoot: document.getElementById('cfg-root').value.trim().replace(/^\/+|\/+$/g, '')
            });
            TD.setToken(document.getElementById('cfg-token').value.trim());
            // Reload so every module picks up the new config and token.
            window.location.reload();
        });
        document.getElementById('cfg-defaults').addEventListener('click', function () {
            document.getElementById('cfg-owner').value = TD.DEFAULT_CONFIG.owner;
            document.getElementById('cfg-repo').value = TD.DEFAULT_CONFIG.repo;
            document.getElementById('cfg-branch').value = TD.DEFAULT_CONFIG.branch;
            document.getElementById('cfg-root').value = TD.DEFAULT_CONFIG.notesRoot;
        });
        document.getElementById('cfg-test').addEventListener('click', async function () {
            var status = document.getElementById('cfg-status');
            status.className = '';
            status.textContent = 'Probando conexión…';
            try {
                // Use the values currently in the form, without saving them.
                TD.store.set('tdgna_config', {
                    owner: document.getElementById('cfg-owner').value.trim(),
                    repo: document.getElementById('cfg-repo').value.trim(),
                    branch: document.getElementById('cfg-branch').value.trim(),
                    notesRoot: document.getElementById('cfg-root').value.trim().replace(/^\/+|\/+$/g, '')
                });
                TD.setToken(document.getElementById('cfg-token').value.trim());
                TD.api.reloadConfig();
                var files = await TD.api.listFiles(true);
                var notes = files.filter(function (f) { return /\.md$/i.test(f.path); }).length;
                status.textContent = 'OK: ' + files.length + ' archivos (' + notes + ' notas) en ' +
                    TD.api.config().notesRoot + '/';
            } catch (err) {
                status.className = 'error';
                status.textContent = err.message;
            }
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
        updateRepoBadge();
        TD.tabs.init();
        initSettings();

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
            TD.api.clearCaches();
            window.location.reload();
        });

        try {
            allFiles = await TD.api.listFiles();
            TD.explorer.render(allFiles);
            var restored = TD.tabs.restore();
            if (!restored) {
                // First visit: land on the graph view.
                TD.tabs.openGraph();
            }
        } catch (err) {
            TD.ui.toast(err.message, 'error');
            TD.explorer.render([]);
            if (err.status === 401 || err.status === 403 || err.status === 404) {
                openSettings();
            }
        }
    }

    document.addEventListener('DOMContentLoaded', init);

    return {
        notePaths: notePaths,
        openQuickpick: openQuickpick
    };
})();
