// Tab bar management. Two tab types exist for now:
//   - "markdown": shows one note (pretty rendered or plain text, no editing yet)
//   - "graph":    the force-directed graph view of all notes under the notes root
// Open tabs and the active one are persisted in localStorage and restored on load.
window.TD = window.TD || {};

TD.tabs = (function () {
    var state = { tabs: [], activeId: null, nextId: 1 };

    function persist() {
        TD.store.set('tdgna_tabs', state.tabs.map(function (t) {
            return { type: t.type, path: t.path || null };
        }));
        TD.store.set('tdgna_active_tab', state.activeId);
    }

    function titleOf(tab) {
        if (tab.type === 'graph') {
            return 'Grafo';
        }
        return TD.links.basename(tab.path);
    }

    function mountView(tab) {
        if (tab.type === 'markdown') {
            tab.view = TD.markdownTab.mount(tab.panel, tab.path);
        } else if (tab.type === 'graph') {
            tab.view = TD.graphTab.mount(tab.panel);
        }
    }

    function activate(id) {
        var tab = state.tabs.find(function (t) { return t.id === id; });
        if (!tab) {
            return;
        }
        state.activeId = id;
        state.tabs.forEach(function (t) {
            t.tabEl.classList.toggle('active', t.id === id);
            t.panel.classList.toggle('active', t.id === id);
        });
        // Notify views (e.g. the graph) that the visible area may have changed size.
        window.dispatchEvent(new Event('resize'));
        persist();
    }

    function addTab(type, path) {
        var tab = {
            id: state.nextId++,
            type: type,
            path: path || null,
            tabEl: null,
            panel: null,
            view: null
        };
        // Tab strip element.
        var el = document.createElement('div');
        el.className = 'tab';
        var icon = document.createElement('span');
        icon.className = 'tab-icon ic';
        icon.innerHTML = type === 'graph' ? TD.icons.graph : TD.icons.note;
        var title = document.createElement('span');
        title.className = 'tab-title';
        title.textContent = titleOf(tab);
        title.title = tab.path || 'Vista de grafo de las notas';
        var close = document.createElement('button');
        close.className = 'tab-close';
        close.textContent = '×';
        close.title = 'Cerrar pestaña';
        close.addEventListener('click', function (ev) {
            ev.stopPropagation();
            closeTab(tab.id);
        });
        el.appendChild(icon);
        el.appendChild(title);
        el.appendChild(close);
        el.addEventListener('click', function () {
            activate(tab.id);
        });
        tab.tabEl = el;
        // Content panel.
        var panel = document.createElement('div');
        panel.className = 'tab-panel';
        tab.panel = panel;
        document.getElementById('tabs').appendChild(el);
        document.getElementById('tab-contents').appendChild(panel);
        state.tabs.push(tab);
        mountView(tab);
        activate(tab.id);
        return tab;
    }

    // Open a note: focus its tab if already open, otherwise create a new one.
    function openNote(path) {
        var existing = state.tabs.find(function (t) {
            return t.type === 'markdown' && t.path === path;
        });
        if (existing) {
            activate(existing.id);
            return existing;
        }
        return addTab('markdown', path);
    }

    // Open the graph view: focus the existing graph tab if there is one.
    function openGraph() {
        var existing = state.tabs.find(function (t) { return t.type === 'graph'; });
        if (existing) {
            activate(existing.id);
            return existing;
        }
        return addTab('graph', null);
    }

    function closeTab(id) {
        var idx = state.tabs.findIndex(function (t) { return t.id === id; });
        if (idx === -1) {
            return;
        }
        var tab = state.tabs[idx];
        if (tab.view && typeof tab.view.destroy === 'function') {
            tab.view.destroy();
        }
        tab.tabEl.remove();
        tab.panel.remove();
        state.tabs.splice(idx, 1);
        if (state.activeId === id) {
            var next = state.tabs[Math.min(idx, state.tabs.length - 1)];
            state.activeId = next ? next.id : null;
            state.tabs.forEach(function (t) {
                var on = t.id === state.activeId;
                t.tabEl.classList.toggle('active', on);
                t.panel.classList.toggle('active', on);
            });
        }
        persist();
    }

    // Restore the tabs saved in the previous session.
    function restore() {
        var saved = TD.store.get('tdgna_tabs', []);
        var activeId = TD.store.get('tdgna_active_tab', null);
        if (!Array.isArray(saved) || !saved.length) {
            return false;
        }
        saved.forEach(function (s) {
            if (s.type === 'markdown' && s.path) {
                addTab('markdown', s.path);
            } else if (s.type === 'graph') {
                addTab('graph', null);
            }
        });
        if (activeId) {
            activate(activeId);
        }
        return true;
    }

    // Wire the "+" button and its menu (graph view / pick a note).
    function init() {
        var btn = document.getElementById('btn-new-tab');
        var menu = document.getElementById('new-tab-menu');
        btn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            menu.classList.toggle('hidden');
        });
        menu.querySelectorAll('button').forEach(function (b) {
            b.addEventListener('click', function () {
                menu.classList.add('hidden');
                if (b.dataset.action === 'graph') {
                    openGraph();
                } else if (b.dataset.action === 'pick-note') {
                    TD.main.openQuickpick();
                }
            });
        });
        document.addEventListener('click', function () {
            menu.classList.add('hidden');
        });
    }

    return {
        init: init,
        openNote: openNote,
        openGraph: openGraph,
        closeTab: closeTab,
        activate: activate,
        restore: restore
    };
})();
