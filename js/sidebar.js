// Sidebar view controller: switches between the file explorer and the directed
// neighbourhood of the note in the active tab. The choice lasts for this page
// session only; the settings footer stays outside both panels and always visible.
window.TD = window.TD || {};

TD.sidebar = (function () {
    var mode = 'explorer';
    var elements = null;
    var graphView = null;
    var currentPath = null;

    function destroyGraph() {
        if (graphView) {
            graphView.destroy();
            graphView = null;
        }
        if (elements && elements.graph) {
            elements.graph.innerHTML = '';
        }
    }

    function syncModeButtons() {
        if (!elements) {
            return;
        }
        var explorerActive = mode === 'explorer';
        elements.explorerButton.classList.toggle('active', explorerActive);
        elements.neighbourhoodButton.classList.toggle('active', !explorerActive);
        elements.explorerButton.setAttribute('aria-pressed', String(explorerActive));
        elements.neighbourhoodButton.setAttribute('aria-pressed', String(!explorerActive));
    }

    function syncPanels() {
        var explorerActive = mode === 'explorer';
        elements.explorerHeader.classList.toggle('hidden', !explorerActive);
        elements.explorer.classList.toggle('hidden', !explorerActive);
        elements.container.classList.toggle('hidden', explorerActive);
    }

    function updateRootLabel() {
        if (currentPath) {
            elements.root.textContent = TD.displayFileName(TD.links.basename(currentPath));
            elements.root.title = TD.t('sidebar.activeNote') + ': ' + currentPath;
        } else {
            elements.root.textContent = '';
            elements.root.title = TD.t('sidebar.activeNote');
        }
    }

    function showEmpty(message) {
        destroyGraph();
        elements.graph.classList.add('hidden');
        elements.empty.classList.remove('hidden');
        elements.empty.textContent = message;
        elements.reload.disabled = true;
    }

    function refresh() {
        if (!elements) {
            return;
        }
        // activePath() is null for a graph tab or when there are no tabs. Stay in
        // neighbourhood mode and explain the empty state instead of switching back.
        currentPath = TD.tabs.activePath();
        updateRootLabel();
        syncModeButtons();
        syncPanels();
        if (mode === 'explorer') {
            destroyGraph();
            return;
        }
        if (!currentPath) {
            showEmpty(TD.t('sidebar.neighbourhoodEmpty'));
            return;
        }
        elements.empty.classList.add('hidden');
        elements.graph.classList.remove('hidden');
        elements.reload.disabled = false;
        if (!graphView) {
            graphView = TD.graphTab.mount(elements.graph, {
                neighbourhood: true,
                directed: true,
                rootPath: currentPath
            });
        } else {
            // The renderer reuses its per-source node cache and current positions.
            graphView.setRootPath(currentPath);
        }
    }

    function setMode(nextMode) {
        if (nextMode !== 'explorer' && nextMode !== 'neighbourhood') {
            return;
        }
        if (mode === nextMode) {
            refresh();
            return;
        }
        mode = nextMode;
        refresh();
    }

    function reset() {
        if (!elements) {
            return;
        }
        // A source change invalidates both the visible view and the renderer cache.
        destroyGraph();
        currentPath = null;
        updateRootLabel();
        syncModeButtons();
        syncPanels();
        if (mode === 'neighbourhood') {
            showEmpty(TD.t('graph.loading'));
        }
    }

    function init() {
        if (elements) {
            return;
        }
        elements = {
            container: document.getElementById('sidebar-neighbourhood'),
            explorerHeader: document.getElementById('explorer-header'),
            explorer: document.getElementById('explorer'),
            explorerButton: document.getElementById('sidebar-mode-explorer'),
            neighbourhoodButton: document.getElementById('sidebar-mode-neighbourhood'),
            mode: document.getElementById('sidebar-mode'),
            root: document.getElementById('neighbourhood-root'),
            empty: document.getElementById('neighbourhood-empty'),
            graph: document.getElementById('neighbourhood-graph'),
            reload: document.getElementById('btn-neighbourhood-reload')
        };
        if (!elements.container || !elements.explorer || !elements.graph || !elements.empty) {
            elements = null;
            return;
        }
        elements.mode.setAttribute('aria-label', TD.t('sidebar.mode'));
        elements.container.setAttribute('aria-label', TD.t('sidebar.neighbourhoodLabel'));
        elements.explorerButton.addEventListener('click', function () { setMode('explorer'); });
        elements.neighbourhoodButton.addEventListener('click', function () { setMode('neighbourhood'); });
        elements.reload.addEventListener('click', function () {
            if (graphView && currentPath) {
                graphView.reload();
            }
        });
        refresh();
    }

    return {
        init: init,
        reset: reset,
        refresh: refresh,
        setMode: setMode
    };
})();
