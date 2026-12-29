// Tab bar management. Two tab types exist for now:
//   - "markdown": shows one note (pretty rendered or plain text) and edits it on
//   writable providers
//   - "graph":    the force-directed graph view of all notes under the notes root
// Open tabs and the active one are persisted in localStorage and restored on load.
window.TD = window.TD || {};

TD.tabs = (function () {
    var state = { tabs: [], activeId: null, nextId: 1 };

    // Tabs never shrink: each one keeps its full title (ellipsis only when the
    // name itself is very long). Overflow is hidden and a fixed down-chevron at
    // the end of the row opens a dropdown with every tab (Capacities pattern).
    var suppressClick = false; // set after a touch drag so the trailing click does not activate the tab

    function persist() {
        TD.store.set('tdgna_tabs', state.tabs.map(function (t) {
            return { type: t.type, path: t.path || null };
        }));
        TD.store.set('tdgna_active_tab', state.activeId);
    }

    function titleOf(tab) {
        if (tab.type === 'graph') {
            return TD.t('tabs.graph');
        }
        return TD.displayFileName(TD.links.basename(tab.path));
    }

    // Apply the current extension preference to every open tab. Rebuild a visible
    // overflow menu and recalculate which tabs fit after their titles change width.
    function refreshTitles() {
        state.tabs.forEach(function (tab) {
            var title = tab.tabEl.querySelector('.tab-title');
            if (title) {
                title.textContent = titleOf(tab);
            }
        });
        var menu = document.getElementById('tab-overflow-menu');
        if (menu && !menu.classList.contains('hidden')) {
            buildOverflowMenu();
        }
        refreshRail();
    }

    function mountView(tab) {
        if (tab.type === 'markdown') {
            tab.view = TD.markdownTab.mount(tab.panel, tab.path, tab.opts);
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
        if (TD.sidebar && TD.sidebar.refresh) {
            TD.sidebar.refresh();
        }
    }

    function setNoteDirty(path, isDirty) {
        var found = false;
        state.tabs.forEach(function (tab) {
            if (tab.type !== 'markdown' || tab.path !== path) {
                return;
            }
            found = true;
            tab.dirty = Boolean(isDirty);
            tab.tabEl.classList.toggle('dirty', tab.dirty);
            tab.tabEl.dataset.dirty = tab.dirty ? 'true' : 'false';
        });
        return found;
    }

    function hasUnsavedChanges() {
        return state.tabs.some(function (tab) {
            return Boolean(tab.dirty || (tab.view &&
                typeof tab.view.hasUnsavedChanges === 'function' &&
                tab.view.hasUnsavedChanges()));
        });
    }

    function canReload() {
        if (hasUnsavedChanges()) {
            return false;
        }
        return state.tabs.every(function (tab) {
            return tab.type !== 'markdown' || !tab.view ||
                typeof tab.view.canReload !== 'function' || tab.view.canReload() !== false;
        });
    }

    function addTab(type, path, opts) {
        var tab = {
            id: state.nextId++,
            type: type,
            path: path || null,
            opts: opts || null,
            tabEl: null,
            panel: null,
            view: null,
            dirty: false
        };
        // Tab strip element.
        var el = document.createElement('div');
        el.className = 'tab';
        el.draggable = true;
        var icon = document.createElement('span');
        icon.className = 'tab-icon ic';
        icon.innerHTML = type === 'graph' ? TD.icons.graph : TD.icons.note;
        var title = document.createElement('span');
        title.className = 'tab-title';
        title.textContent = titleOf(tab);
        title.title = tab.path || TD.t('tabs.graphTip');
        var close = document.createElement('button');
        close.className = 'tab-close';
        close.textContent = '×';
        close.title = TD.t('tabs.closeTab');
        close.addEventListener('click', function (ev) {
            ev.stopPropagation();
            closeTab(tab.id);
        });
        el.appendChild(icon);
        el.appendChild(title);
        el.appendChild(close);
        el.addEventListener('click', function () {
            if (suppressClick) {
                suppressClick = false;
                return;
            }
            activate(tab.id);
        });
        // Drag & drop to reorder the tabs.
        el.addEventListener('dragstart', function (ev) {
            ev.dataTransfer.effectAllowed = 'move';
            ev.dataTransfer.setData('text/plain', String(tab.id));
            el.classList.add('dragging');
        });
        el.addEventListener('dragend', function () {
            el.classList.remove('dragging');
            document.querySelectorAll('.tab.drop-before, .tab.drop-after').forEach(function (x) {
                x.classList.remove('drop-before', 'drop-after');
            });
        });
        el.addEventListener('dragover', function (ev) {
            ev.preventDefault();
            ev.dataTransfer.dropEffect = 'move';
            var rect = el.getBoundingClientRect();
            var after = (ev.clientX - rect.left) > rect.width / 2;
            el.classList.toggle('drop-after', after);
            el.classList.toggle('drop-before', !after);
        });
        el.addEventListener('dragleave', function () {
            el.classList.remove('drop-after', 'drop-before');
        });
        el.addEventListener('drop', function (ev) {
            ev.preventDefault();
            el.classList.remove('drop-after', 'drop-before');
            var fromId = parseInt(ev.dataTransfer.getData('text/plain'), 10);
            var rect = el.getBoundingClientRect();
            var after = (ev.clientX - rect.left) > rect.width / 2;
            moveTab(fromId, tab.id, after);
        });
        // Touch reordering (Capacities pattern): a long-press of 450 ms starts
        // the drag; moving more than 12 px before that cancels it and lets the
        // strip scroll instead. Only attached on touch devices.
        if ('ontouchstart' in window) {
            var touch = null; // {startX, startY, timer, dragging, targetId, after}
            el.addEventListener('touchstart', function (ev) {
                if (ev.touches.length !== 1) {
                    return;
                }
                var t = ev.touches[0];
                touch = { startX: t.clientX, startY: t.clientY, timer: null, dragging: false, targetId: null, after: false };
                touch.timer = setTimeout(function () {
                    if (touch && !touch.dragging) {
                        touch.dragging = true;
                        el.classList.add('dragging');
                        el.style.zIndex = '30';
                    }
                }, 450);
            }, { passive: true });
            el.addEventListener('touchmove', function (ev) {
                if (!touch) {
                    return;
                }
                var t = ev.touches[0];
                if (!touch.dragging) {
                    var dx = t.clientX - touch.startX;
                    var dy = t.clientY - touch.startY;
                    if (Math.sqrt(dx * dx + dy * dy) > 12) { // touchStartThreshold
                        clearTimeout(touch.timer);
                        touch = null;
                    }
                    return;
                }
                ev.preventDefault(); // dragging: block the native strip scroll
                el.style.transform = 'translateX(' + (t.clientX - touch.startX) + 'px)';
                var found = null;
                state.tabs.forEach(function (other) {
                    if (found || other.id === tab.id) {
                        return;
                    }
                    var rect = other.tabEl.getBoundingClientRect();
                    if (t.clientX < rect.left + rect.width / 2) {
                        found = { id: other.id, after: false };
                    }
                });
                if (!found && state.tabs.length) {
                    var last = state.tabs[state.tabs.length - 1];
                    found = { id: last.id, after: true };
                }
                document.querySelectorAll('.tab.drop-before, .tab.drop-after').forEach(function (x) {
                    x.classList.remove('drop-before', 'drop-after');
                });
                if (found) {
                    touch.targetId = found.id;
                    touch.after = found.after;
                    state.tabs.forEach(function (other) {
                        if (other.id === found.id) {
                            other.tabEl.classList.add(found.after ? 'drop-after' : 'drop-before');
                        }
                    });
                }
            }, { passive: false });
            el.addEventListener('contextmenu', function (ev) {
                if (touch && touch.dragging) {
                    ev.preventDefault(); // the long-press menu would interrupt the drag
                }
            });
            function endTouch(commit) {
                if (!touch) {
                    return;
                }
                clearTimeout(touch.timer);
                if (touch.dragging) {
                    el.classList.remove('dragging');
                    el.style.transform = '';
                    el.style.zIndex = '';
                    document.querySelectorAll('.tab.drop-before, .tab.drop-after').forEach(function (x) {
                        x.classList.remove('drop-before', 'drop-after');
                    });
                    if (commit && touch.targetId != null && touch.targetId !== tab.id) {
                        moveTab(tab.id, touch.targetId, touch.after);
                        suppressClick = true;
                    }
                }
                touch = null;
            }
            el.addEventListener('touchend', function () { endTouch(true); });
            el.addEventListener('touchcancel', function () { endTouch(false); });
        }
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
        refreshRail();
        return tab;
    }

    // Remove search marks from every open note and forget their transient queries.
    function clearSearchHighlights() {
        state.tabs.forEach(function (tab) {
            if (tab.view && typeof tab.view.clearHighlight === 'function') {
                tab.view.clearHighlight();
            }
            if (tab.opts && tab.opts.highlight) {
                delete tab.opts.highlight;
                if (!Object.keys(tab.opts).length) {
                    tab.opts = null;
                }
            }
        });
    }

    // Open a note: focus its tab if already open, otherwise create a new one.
    // opts.highlight (optional) is a transient search query for the note.
    function openNote(path, opts) {
        // On phones / portrait tablets the sidebar takes the whole screen, so
        // opening a note closes it to leave the full width to the note.
        if (TD.layout.isMobile()) {
            TD.setSidebarVisible(false);
            TD.ui.applySidebar();
        }
        var existing = state.tabs.find(function (t) {
            return t.type === 'markdown' && t.path === path;
        });
        if (existing) {
            if (opts && opts.highlight) {
                existing.opts = opts;
                if (existing.view && typeof existing.view.setHighlight === 'function') {
                    existing.view.setHighlight(opts.highlight);
                }
            }
            activate(existing.id);
            return existing;
        }
        return addTab('markdown', path, opts);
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
            return false;
        }
        var tab = state.tabs[idx];
        if (tab.dirty || (tab.view && typeof tab.view.hasUnsavedChanges === 'function' &&
            tab.view.hasUnsavedChanges())) {
            TD.ui.toast(TD.t('err.dirtySource'), 'error');
            return false;
        }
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
        refreshRail();
        if (TD.sidebar && TD.sidebar.refresh) {
            TD.sidebar.refresh();
        }
        return true;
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

    // Move the tab with id "fromId" next to the tab "toId" (before or after it)
    // and re-render the strip in the new order.
    function moveTab(fromId, toId, after) {
        if (fromId === toId) {
            return;
        }
        var fromIdx = state.tabs.findIndex(function (t) { return t.id === fromId; });
        if (fromIdx === -1) {
            return;
        }
        var tab = state.tabs.splice(fromIdx, 1)[0];
        var toIdx = state.tabs.findIndex(function (t) { return t.id === toId; });
        if (toIdx === -1) {
            state.tabs.splice(fromIdx, 0, tab);
            return;
        }
        state.tabs.splice(after ? toIdx + 1 : toIdx, 0, tab);
        var tabsEl = document.getElementById('tabs');
        state.tabs.forEach(function (t) { tabsEl.appendChild(t.tabEl); });
        persist();
        refreshRail();
    }

    // Hide the first tab that would be cut off by the strip's right edge, and
    // every tab after it: a tab is either fully visible or not shown at all
    // (it stays reachable through the down-chevron dropdown). The strip never
    // scrolls horizontally.
    function updateVisibleTabs() {
        var strip = document.getElementById('tabs');
        if (!strip) {
            return;
        }
        state.tabs.forEach(function (t) { t.tabEl.classList.remove('tab-hidden'); });
        var stripRight = strip.getBoundingClientRect().right;
        var cut = false;
        state.tabs.forEach(function (t) {
            if (cut) {
                t.tabEl.classList.add('tab-hidden');
                return;
            }
            var r = t.tabEl.getBoundingClientRect();
            if (r.width > 0 && r.right > stripRight + 0.5) {
                cut = true;
                t.tabEl.classList.add('tab-hidden');
            }
        });
    }

    // Keep the rail in sync: hide the overflow chevron when there are no tabs
    // and hide the tabs that do not fit in the strip.
    function refreshRail() {
        var tabbar = document.getElementById('tabbar');
        if (tabbar) {
            tabbar.classList.toggle('no-tabs', state.tabs.length === 0);
        }
        updateVisibleTabs();
    }

    // Dropdown behind the down-chevron at the end of the strip: one item per
    // tab, a check on the active one, and a small "×" to close a tab from the
    // menu itself.
    function buildOverflowMenu() {
        var menu = document.getElementById('tab-overflow-menu');
        if (!menu) {
            return;
        }
        menu.innerHTML = '';
        state.tabs.forEach(function (t) {
            var item = document.createElement('button');
            item.type = 'button';
            var ic = document.createElement('span');
            ic.className = 'tc-icon ic';
            ic.innerHTML = t.type === 'graph' ? TD.icons.graph : TD.icons.note;
            var title = document.createElement('span');
            title.className = 'tc-title';
            title.textContent = titleOf(t);
            var check = document.createElement('span');
            check.className = 'tc-check';
            check.textContent = t.id === state.activeId ? '✓' : '';
            var close = document.createElement('span');
            close.className = 'tc-close';
            close.textContent = '×';
            close.title = TD.t('tabs.closeTab');
            close.addEventListener('click', function (ev) {
                ev.stopPropagation();
                closeTab(t.id);
                var m = document.getElementById('tab-overflow-menu');
                if (m && !m.classList.contains('hidden')) {
                    buildOverflowMenu();
                }
            });
            item.appendChild(ic);
            item.appendChild(title);
            item.appendChild(check);
            item.appendChild(close);
            item.addEventListener('click', function () {
                activate(t.id);
                document.getElementById('tab-overflow-menu').classList.add('hidden');
            });
            menu.appendChild(item);
        });
    }

    // Clear old marks in the capture phase, before the click reaches its target.
    // This also covers buttons that stop propagation; marks created by opening
    // a result appear afterwards and therefore survive that same click.
    function wireSearchHighlightClearance() {
        document.addEventListener('click', function (ev) {
            var target = ev.target;
            var element = target && typeof target.closest === 'function' ? target : target && target.parentNode;
            var onSearchHit = element && typeof element.closest === 'function' &&
                element.closest('mark.search-hit');
            if (onSearchHit) {
                return;
            }
            clearSearchHighlights();
        }, true);
    }

    // Toggle the new-tab menu from its button or keyboard shortcut. Keyboard
    // opening focuses the first action; closing returns focus to the trigger.
    function toggleNewTabMenu(focusFirst) {
        var btn = document.getElementById('btn-new-tab');
        var menu = document.getElementById('new-tab-menu');
        if (!btn || !menu) {
            return false;
        }
        var opening = TD.ui.toggleContextMenu(menu);
        if (focusFirst) {
            if (opening) {
                var first = menu.querySelector('button');
                if (first) {
                    first.focus();
                }
            } else {
                btn.focus();
            }
        }
        return true;
    }

    // Wire the "+" button and its menu (graph view / pick a note).
    function init() {
        var btn = document.getElementById('btn-new-tab');
        var menu = document.getElementById('new-tab-menu');
        btn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            toggleNewTabMenu(false);
        });
        menu.querySelectorAll('button').forEach(function (b) {
            b.addEventListener('click', function () {
                menu.classList.add('hidden');
                btn.focus();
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
        // Dropping on the empty strip area moves the tab to the end.
        var tabsEl = document.getElementById('tabs');
        tabsEl.addEventListener('dragover', function (ev) {
            if (ev.target === tabsEl) {
                ev.preventDefault();
                ev.dataTransfer.dropEffect = 'move';
            }
        });
        tabsEl.addEventListener('drop', function (ev) {
            if (ev.target === tabsEl && state.tabs.length) {
                ev.preventDefault();
                var fromId = parseInt(ev.dataTransfer.getData('text/plain'), 10);
                moveTab(fromId, state.tabs[state.tabs.length - 1].id, true);
            }
        });
        // Overflow dropdown: the down-chevron at the end of the strip toggles
        // the menu with all tabs.
        var overflowBtn = document.getElementById('tab-overflow-btn');
        var overflowMenu = document.getElementById('tab-overflow-menu');
        overflowBtn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            if (overflowMenu.classList.contains('hidden')) {
                buildOverflowMenu();
            }
            TD.ui.toggleContextMenu(overflowMenu);
        });
        document.addEventListener('click', function () {
            overflowMenu.classList.add('hidden');
        });
        wireSearchHighlightClearance();
        // Re-hide cut-off tabs whenever the strip changes width (window
        // resize, sidebar toggle or drag).
        if (window.ResizeObserver) {
            new ResizeObserver(updateVisibleTabs).observe(document.getElementById('main'));
        }
        window.addEventListener('resize', updateVisibleTabs);
        window.addEventListener('load', updateVisibleTabs);
        refreshRail();
    }

    function prepareReload() {
        // Check every view before clearing any of them. A dirty draft or an
        // active block editor must leave the current source untouched.
        if (!canReload()) {
            return false;
        }
        var prepared = true;
        state.tabs.forEach(function (tab) {
            if (tab.type === 'markdown' &&
                (!tab.view || typeof tab.view.prepareReload !== 'function')) {
                prepared = false;
            }
        });
        if (!prepared) {
            return false;
        }
        // Start every note's loading state before awaiting the source index.
        state.tabs.forEach(function (tab) {
            if (tab.type === 'markdown' && tab.view.prepareReload() === false) {
                prepared = false;
            }
        });
        return prepared;
    }

    function applyNoteEntry(path, entry, expectedSource) {
        var applied = false;
        state.tabs.forEach(function (tab) {
            if (tab.type === 'markdown' && tab.path === path && tab.view &&
                typeof tab.view.applyEntry === 'function') {
                applied = tab.view.applyEntry(entry, expectedSource) || applied;
            }
        });
        return applied;
    }

    function reloadAll() {
        var pending = [];
        state.tabs.forEach(function (tab) {
            if (tab.type !== 'markdown') {
                return;
            }
            if (!tab.view || typeof tab.view.reload !== 'function') {
                pending.push(Promise.reject(new Error(TD.t('err.refreshNote', { path: tab.path }))));
                return;
            }
            var reloadResult;
            try {
                reloadResult = tab.view.reload();
            } catch (err) {
                pending.push(Promise.reject(err));
                return;
            }
            pending.push(Promise.resolve(reloadResult).then(function (reloaded) {
                // null means a newer load superseded this one; every other
                // result except an explicit true is a refresh failure.
                if (reloaded !== true && reloaded !== null) {
                    throw new Error(TD.t('err.refreshNote', { path: tab.path }));
                }
                return true;
            }));
        });
        return Promise.all(pending);
    }

    function hasOpenTabs() {
        return state.tabs.length > 0;
    }

    function reloadNote(path) {
        var tab = state.tabs.find(function (t) {
            return t.type === 'markdown' && t.path === path;
        });
        if (!tab || !tab.view || typeof tab.view.reload !== 'function') {
            return Promise.resolve(false);
        }
        return Promise.resolve(tab.view.reload());
    }

    function reloadGraphs() {
        var pending = [];
        state.tabs.forEach(function (tab) {
            if (tab.type === 'graph' && tab.view && typeof tab.view.reload === 'function') {
                pending.push(Promise.resolve(tab.view.reload()));
            }
        });
        return Promise.all(pending);
    }

    function activeTab() {
        return state.tabs.find(function (t) { return t.id === state.activeId; }) || null;
    }

    // Open find only in an active Markdown view; return false for graph/no tabs.
    function openFindInActiveNote() {
        var tab = activeTab();
        if (!tab || tab.type !== 'markdown' || !tab.view || typeof tab.view.openFind !== 'function') {
            return false;
        }
        return tab.view.openFind() !== false;
    }

    // Path of the note in the active tab (null for the graph tab or no
    // tabs): used by search to rank results by graph proximity.
    function activePath() {
        var tab = activeTab();
        return tab && tab.type === 'markdown' ? tab.path : null;
    }

    return {
        init: init,
        activePath: activePath,
        setNoteDirty: setNoteDirty,
        hasUnsavedChanges: hasUnsavedChanges,
        canReload: canReload,
        prepareReload: prepareReload,
        applyNoteEntry: applyNoteEntry,
        reloadAll: reloadAll,
        hasOpenTabs: hasOpenTabs,
        reloadNote: reloadNote,
        reloadGraphs: reloadGraphs,
        openFindInActiveNote: openFindInActiveNote,
        toggleNewTabMenu: toggleNewTabMenu,
        openNote: openNote,
        clearSearchHighlights: clearSearchHighlights,
        openGraph: openGraph,
        closeTab: closeTab,
        activate: activate,
        refreshTitles: refreshTitles,
        restore: restore
    };
})();
