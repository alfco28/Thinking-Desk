// Global namespace, localStorage helpers, UI helpers and the persisted UI state.
// The note source (local folder or GitHub repo) is chosen at runtime and saved
// in localStorage under 'tdgna_source'; see js/source.js.
window.TD = window.TD || {};

TD.DEFAULT_CONFIG = {
    owner: 'alfco28',
    repo: 'Thinking-Desk-Graph-Notes-App',
    branch: 'main',
    notesRoot: 'notes'
};

// Thin JSON wrapper around localStorage; failures (quota, disabled storage) are
// non-fatal, the app simply keeps the value in memory for the session.
TD.store = {
    get: function (key, fallback) {
        try {
            var raw = localStorage.getItem(key);
            return raw === null ? fallback : JSON.parse(raw);
        } catch (err) {
            return fallback;
        }
    },
    set: function (key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch (err) {
            // Ignore: caching is best-effort.
        }
    },
    remove: function (key) {
        try {
            localStorage.removeItem(key);
        } catch (err) {
            // Ignore.
        }
    }
};

// Repo settings for the GitHub source (overridable by URL params, see source.js).
TD.loadConfig = function () {
    var cfg = Object.assign({}, TD.DEFAULT_CONFIG, TD.store.get('tdgna_config', {}));
    var params = new URLSearchParams(window.location.search);
    var map = { owner: 'owner', repo: 'repo', branch: 'branch', notesRoot: 'root' };
    Object.keys(map).forEach(function (key) {
        if (params.has(map[key])) {
            cfg[key] = params.get(map[key]);
        }
    });
    cfg.notesRoot = String(cfg.notesRoot || '').replace(/^\/+|\/+$/g, '');
    return cfg;
};

TD.getToken = function () {
    return TD.store.get('tdgna_token', '');
};

TD.setToken = function (token) {
    TD.store.set('tdgna_token', token || '');
};

// Which source the app is reading: { kind: 'github' } or { kind: 'local' }.
TD.getSavedSource = function () {
    return TD.store.get('tdgna_source', null);
};

TD.setSavedSource = function (meta) {
    TD.store.set('tdgna_source', meta);
};

TD.getTheme = function () {
    return TD.store.get('tdgna_theme', 'auto'); // 'auto' | 'light' | 'dark'
};

TD.setTheme = function (theme) {
    TD.store.set('tdgna_theme', theme);
};

TD.getSidebarVisible = function () {
    return TD.store.get('tdgna_sidebar_visible', true);
};

TD.setSidebarVisible = function (visible) {
    TD.store.set('tdgna_sidebar_visible', !!visible);
};

// Small helpers shared by the modules.
TD.ui = TD.ui || {};

TD.ui.toast = function (message, kind) {
    var toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = kind === 'error' ? 'error' : '';
    toast.classList.remove('hidden');
    clearTimeout(TD.ui._toastTimer);
    TD.ui._toastTimer = setTimeout(function () {
        toast.classList.add('hidden');
    }, 6000);
};

TD.ui.escapeHtml = function (str) {
    return String(str).replace(/[&<>"']/g, function (ch) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
};
