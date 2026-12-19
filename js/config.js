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

// Project settings for the GitLab source (overridable by URL params).
TD.DEFAULT_GITLAB = {
    host: 'gitlab.com',
    project: '',
    branch: 'main',
    notesRoot: 'notes'
};

TD.loadGitlabConfig = function () {
    var cfg = Object.assign({}, TD.DEFAULT_GITLAB, TD.store.get('tdgna_gitlab_config', {}));
    var params = new URLSearchParams(window.location.search);
    var map = { host: 'host', project: 'project', branch: 'branch', notesRoot: 'root' };
    Object.keys(map).forEach(function (key) {
        if (params.has(map[key])) {
            cfg[key] = params.get(map[key]);
        }
    });
    cfg.host = String(cfg.host || 'gitlab.com').replace(/^https?:\/\//i, '').replace(/\/+$/g, '');
    cfg.project = String(cfg.project || '').replace(/^\/+|\/+$/g, '');
    cfg.notesRoot = String(cfg.notesRoot || '').replace(/^\/+|\/+$/g, '');
    return cfg;
};

TD.getGitlabToken = function () {
    return TD.store.get('tdgna_gitlab_token', '');
};

TD.setGitlabToken = function (token) {
    TD.store.set('tdgna_gitlab_token', token || '');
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

TD.DEFAULT_ACCENT = '#f97316'; // orange by default

TD.getAccent = function () {
    return TD.store.get('tdgna_accent', TD.DEFAULT_ACCENT);
};

TD.setAccent = function (colour) {
    TD.store.set('tdgna_accent', colour || TD.DEFAULT_ACCENT);
};

// Layout mode: "mobile" for phones and portrait tablets, "desktop" for anything
// else (landscape tablets, laptops, desktop computers). It drives the body.mobile
// class and the default sidebar visibility.
TD.layout = (function () {
    var mq = null;
    function query() {
        if (!mq && window.matchMedia) {
            // Narrow screens (phones, even in landscape) or a coarse pointer in
            // portrait (tablets held vertically).
            mq = window.matchMedia('(max-width: 900px), (orientation: portrait) and (pointer: coarse)');
        }
        return mq;
    }
    function isMobile() {
        var q = query();
        return !!(q && q.matches);
    }
    function apply() {
        document.body.classList.toggle('mobile', isMobile());
    }
    function init() {
        apply();
        var q = query();
        if (q && q.addEventListener) {
            q.addEventListener('change', apply);
        } else if (q && q.addListener) {
            q.addListener(apply); // older Safari
        }
    }
    return { isMobile: isMobile, apply: apply, init: init };
})();

TD.getSidebarVisible = function () {
    var saved = TD.store.get('tdgna_sidebar_visible', null);
    if (saved === null) {
        return !TD.layout.isMobile(); // hidden by default on phones / portrait tablets
    }
    return !!saved;
};

TD.setSidebarVisible = function (visible) {
    TD.store.set('tdgna_sidebar_visible', !!visible);
};

// ---- Inline SVG icon set (stroke = currentColor, so icons follow the theme) ----
function svgIcon(inner) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
        'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg>';
}

TD.icons = {
    menu: svgIcon('<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>'),
    folder: svgIcon('<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>'),
    folderOpen: svgIcon('<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><line x1="2" y1="10" x2="22" y2="10"/>'),
    reload: svgIcon('<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>'),
    sliders: svgIcon('<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>'),
    sun: svgIcon('<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>'),
    moon: svgIcon('<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>'),
    contrast: svgIcon('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none"/>'),
    plus: svgIcon('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>'),
    graph: svgIcon('<circle cx="5" cy="6" r="2.5"/><circle cx="19" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><line x1="7.5" y1="6" x2="16.5" y2="6"/><line x1="6.2" y1="8.2" x2="10.9" y2="15.9"/><line x1="17.8" y1="8.2" x2="13.1" y2="15.9"/>'),
    note: svgIcon('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>'),
    file: svgIcon('<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/>'),
    chevron: svgIcon('<polyline points="9 18 15 12 9 6"/>'),
    lock: svgIcon('<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'),
    branch: svgIcon('<line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>')
};

// Small helpers shared by the modules.
TD.ui = TD.ui || {};

// Replace every <span data-icon="..."> placeholder with its SVG icon.
TD.ui.fillIcons = function (root) {
    (root || document).querySelectorAll('[data-icon]').forEach(function (el) {
        el.innerHTML = TD.icons[el.getAttribute('data-icon')] || '';
    });
};

// Reflect the persisted sidebar visibility on <body> (class sidebar-hidden).
TD.ui.applySidebar = function () {
    document.body.classList.toggle('sidebar-hidden', !TD.getSidebarVisible());
};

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

// ---- Network guard for the local-folder source ----
// With a local folder active the app must perform NO network request at all, so
// the notes never leave the device: any http(s) fetch is rejected.
TD.net = {
    offline: false,
    installOfflineGuard: function () {
        if (TD.net.offline || !window.fetch) {
            return;
        }
        TD.net.offline = true;
        var origFetch = window.fetch.bind(window);
        window.fetch = function (input, init) {
            var url = typeof input === 'string' ? input : (input && input.url) || '';
            if (/^https?:/i.test(url)) {
                return Promise.reject(new Error(TD.t('err.offlineBlocked', { url: url })));
            }
            return origFetch(input, init);
        };
    }
};
