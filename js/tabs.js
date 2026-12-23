// Tab bar management. Two tab types exist for now:
//   - "markdown": shows one note (pretty rendered or plain text, no editing yet)
//   - "graph":    the force-directed graph view of all notes under the notes root
// Open tabs and the active one are persisted in localStorage and restored on load.
window.TD = window.TD || {};

TD.tabs = (function () {
    var state = { tabs: [], activeId: null, nextId: 1 };

    // Compact rail mode: when #main is narrower than COMPACT_ENTER px the tab
    // strip collapses into a dropdown button (Capacities pattern). The 24 px
    // hysteresis (COMPACT_EXIT) avoids flickering between the two modes.
    var COMPACT_ENTER = 340;
    var COMPACT_EXIT = 364;
    var compactMode = false;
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
        return TD.links.basename(tab.path);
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
        updateCompactLabel();
    }

    function addTab(type, path, opts) {
        var tab = {
            id: state.nextId++,
            type: type,
            path: path || null,
            opts: opts || null,
            tabEl: null,
            panel: null,
            view: null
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
                var strip = document.getElementById('tabs');
                var r = strip.getBoundingClientRect();
                if (t.clientX < r.left + 24) {
                    strip.scrollLeft -= 12; // edge auto-scroll (Capacities dragEdgeScroll)
                } else if (t.clientX > r.right - 24) {
                    strip.scrollLeft += 12;
                }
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

    // Open a note: focus its tab if already open, otherwise create a new one.
    // opts.highlight (optional) is a search query to highlight inside the note.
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
        refreshRail();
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

    // Show the scroll carets only when the strip actually overflows, and only
    // in the direction that still has somewhere to go.
    function updateCarets() {
        var el = document.getElementById('tabs');
        var left = document.getElementById('tab-caret-left');
        var right = document.getElementById('tab-caret-right');
        if (!el || !left || !right) {
            return;
        }
        var scrollable = el.scrollWidth > el.clientWidth + 1;
        var max = el.scrollWidth - el.clientWidth;
        left.classList.toggle('visible', scrollable && el.scrollLeft > 2);
        right.classList.toggle('visible', scrollable && el.scrollLeft < max - 2);
    }

    function updateCompactLabel() {
        var label = document.getElementById('tab-compact-label');
        if (!label) {
            return;
        }
        var tab = state.tabs.find(function (t) { return t.id === state.activeId; }) || state.tabs[0];
        label.textContent = tab ? titleOf(tab) : '';
    }

    function updateCompact() {
        var main = document.getElementById('main');
        var tabbar = document.getElementById('tabbar');
        if (!main || !tabbar) {
            return;
        }
        var w = main.clientWidth;
        if (!compactMode && w > 0 && w < COMPACT_ENTER) {
            compactMode = true;
        } else if (compactMode && w >= COMPACT_EXIT) {
            compactMode = false;
        }
        tabbar.classList.toggle('compact', compactMode);
        if (compactMode) {
            updateCompactLabel();
        }
        updateCarets();
    }

    function refreshRail() {
        updateCompact();
        updateCarets();
        updateCompactLabel();
    }

    // Dropdown shown in compact mode: one item per tab, a check on the active
    // one, and a small "×" to close a tab from the menu itself.
    function buildCompactMenu() {
        var menu = document.getElementById('tab-compact-menu');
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
                var m = document.getElementById('tab-compact-menu');
                if (m && !m.classList.contains('hidden')) {
                    buildCompactMenu();
                }
            });
            item.appendChild(ic);
            item.appendChild(title);
            item.appendChild(check);
            item.appendChild(close);
            item.addEventListener('click', function () {
                activate(t.id);
                document.getElementById('tab-compact-menu').classList.add('hidden');
            });
            menu.appendChild(item);
        });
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
        // Scroll carets: scroll the strip by most of its visible width.
        document.getElementById('tab-caret-left').addEventListener('click', function () {
            tabsEl.scrollBy({ left: -tabsEl.clientWidth * 0.8, behavior: 'smooth' });
        });
        document.getElementById('tab-caret-right').addEventListener('click', function () {
            tabsEl.scrollBy({ left: tabsEl.clientWidth * 0.8, behavior: 'smooth' });
        });
        tabsEl.addEventListener('scroll', updateCarets, { passive: true });
        // Compact dropdown (visible when #tabbar has the "compact" class).
        var compactBtn = document.getElementById('tab-compact-btn');
        var compactMenu = document.getElementById('tab-compact-menu');
        compactBtn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            if (compactMenu.classList.contains('hidden')) {
                buildCompactMenu();
                compactMenu.classList.remove('hidden');
            } else {
                compactMenu.classList.add('hidden');
            }
        });
        document.addEventListener('click', function () {
            compactMenu.classList.add('hidden');
        });
        // Recompute compact mode and carets whenever the main area resizes
        // (window resize, sidebar toggle or drag).
        if (window.ResizeObserver) {
            new ResizeObserver(function () { updateCompact(); }).observe(document.getElementById('main'));
        }
        window.addEventListener('resize', updateCompact);
        updateCompact();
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
