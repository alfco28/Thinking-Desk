// Global namespace, localStorage helpers, UI helpers and the persisted UI state.
// The note source (local folder or Git repository) is chosen at runtime and saved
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
    // While a reset is running, late async callbacks must not recreate cleared data.
    resetting: false,
    get: function (key, fallback) {
        try {
            var raw = localStorage.getItem(key);
            return raw === null ? fallback : JSON.parse(raw);
        } catch (err) {
            return fallback;
        }
    },
    set: function (key, value) {
        if (TD.store.resetting) {
            return;
        }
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
    },
    // Delete only Thinking Desk keys; other apps on the same origin must survive.
    clearAppData: function () {
        var doomed = [];
        for (var i = 0; i < localStorage.length; i++) {
            var key = localStorage.key(i);
            if (key && key.indexOf('tdgna_') === 0) {
                doomed.push(key);
            }
        }
        doomed.forEach(function (key) {
            localStorage.removeItem(key);
        });
        return doomed.length;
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

// Accent is fixed by the theme; discard the obsolete saved preference.
TD.store.remove('tdgna_accent');

// Layout mode: "mobile" for phones and portrait tablets, "desktop" for anything
// else (landscape tablets, laptops, desktop computers). It drives the body.mobile
// class, the default sidebar visibility and orientation-specific controls.
TD.layout = (function () {
    var mq = null;
    var changeCallbacks = [];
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
        var mobile = isMobile();
        document.body.classList.toggle('mobile', mobile);
        // Copy the list so a callback can unsubscribe without skipping the next one.
        changeCallbacks.slice().forEach(function (callback) {
            callback(mobile);
        });
    }
    function onChange(callback) {
        if (typeof callback !== 'function') {
            return function () {};
        }
        changeCallbacks.push(callback);
        return function () {
            changeCallbacks = changeCallbacks.filter(function (registered) {
                return registered !== callback;
            });
        };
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
    return { isMobile: isMobile, apply: apply, init: init, onChange: onChange };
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

// Sidebar width in px (null = the 250px default of the --sidebar-w CSS var).
TD.getSidebarWidth = function () {
    var w = TD.store.get('tdgna_sidebar_width', null);
    return (typeof w === 'number' && isFinite(w)) ? w : null;
};

TD.setSidebarWidth = function (w) {
    TD.store.set('tdgna_sidebar_width', (typeof w === 'number' && isFinite(w)) ? Math.round(w) : null);
};

// Show the size of every note and folder in the explorer (off by default).
TD.getShowSizes = function () {
    return TD.store.get('tdgna_show_sizes', false);
};

TD.setShowSizes = function (visible) {
    TD.store.set('tdgna_show_sizes', !!visible);
};

// Show file extensions in the explorer and tab titles (off by default).
TD.getShowExtensions = function () {
    return TD.store.get('tdgna_show_extensions', false);
};

TD.setShowExtensions = function (visible) {
    TD.store.set('tdgna_show_extensions', !!visible);
};

// Format a file name according to the shared extension preference. Dotfiles
// such as ".gitignore" keep their full name when extensions are hidden.
TD.displayFileName = function (name) {
    var fileName = String(name);
    if (TD.getShowExtensions()) {
        return fileName;
    }
    var match = /^(.+?)(\.[^./]+)$/.exec(fileName);
    return match ? match[1] : fileName;
};

// Explorer sort order: 'foldersFirst' | 'mixed' | 'filesFirst' | 'type' | 'size'.
TD.SORT_ORDERS = ['foldersFirst', 'mixed', 'filesFirst', 'type', 'size'];

TD.getSortOrder = function () {
    var order = TD.store.get('tdgna_sort_order', 'foldersFirst');
    return TD.SORT_ORDERS.indexOf(order) === -1 ? 'foldersFirst' : order;
};

TD.setSortOrder = function (order) {
    TD.store.set('tdgna_sort_order', TD.SORT_ORDERS.indexOf(order) === -1 ? 'foldersFirst' : order);
};

// Show dotfiles (files and folders whose name starts with '.') in the explorer.
// Migrate the legacy hide-dotfiles preference by inverting its meaning.
TD.getShowHiddenFiles = function () {
    var saved = TD.store.get('tdgna_show_hidden_files', null);
    if (saved !== null) {
        return saved === true;
    }
    var legacy = TD.store.get('tdgna_hide_dotfiles', null);
    if (legacy === null) {
        return false; // Hidden files stay hidden unless the user opts in.
    }
    var showHidden = legacy !== true;
    TD.store.set('tdgna_show_hidden_files', showHidden);
    TD.store.remove('tdgna_hide_dotfiles');
    return showHidden;
};

TD.setShowHiddenFiles = function (visible) {
    TD.store.set('tdgna_show_hidden_files', !!visible);
    TD.store.remove('tdgna_hide_dotfiles');
};

// Tab close button side: left (default, switch on) or right (switch off).
TD.getTabCloseLeft = function () {
    return TD.store.get('tdgna_tab_close_left', true);
};

TD.setTabCloseLeft = function (left) {
    TD.store.set('tdgna_tab_close_left', !!left);
};

// Graph type: undirected by default; the panel menu can switch to directed.
TD.getGraphDirected = function () {
    return TD.store.get('tdgna_graph_directed', false) === true;
};

TD.setGraphDirected = function (directed) {
    TD.store.set('tdgna_graph_directed', !!directed);
};

// ---- Icon set: Lucide (https://lucide.dev), embedded inline ----
// License: ISC, Copyright (c) 2026 Lucide Icons and Contributors.
// Icons derived from Feather: MIT, Copyright (c) Cole Bemis 2013-2022.
// Full license text: https://github.com/lucide-icons/lucide/blob/main/LICENSE
// (stroke = currentColor, so icons follow the light/dark theme)
function svgIcon(inner) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
        'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg>';
}

TD.icons = {
    panelLeft: svgIcon('<rect width="18" height="18" x="3" y="3" rx="2" /> <path d="M9 3v18" />'),
    folder: svgIcon('<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />'),
    folderOpen: svgIcon('<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />'),
    reload: svgIcon('<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" /> <path d="M21 3v5h-5" />'),
    settings: svgIcon('<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" /> <circle cx="12" cy="12" r="3" />'),
    sun: svgIcon('<circle cx="12" cy="12" r="4" /> <path d="M12 2v2" /> <path d="M12 20v2" /> <path d="m4.93 4.93 1.41 1.41" /> <path d="m17.66 17.66 1.41 1.41" /> <path d="M2 12h2" /> <path d="M20 12h2" /> <path d="m6.34 17.66-1.41 1.41" /> <path d="m19.07 4.93-1.41 1.41" />'),
    moon: svgIcon('<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401" />'),
    contrast: svgIcon('<circle cx="12" cy="12" r="10" /> <path d="M12 18a6 6 0 0 0 0-12z" />'),
    plus: svgIcon('<path d="M5 12h14" /> <path d="M12 5v14" />'),
    graph: svgIcon('<path d="m12.342 9.316 1.764-3.527" /> <path d="m12.59 14.545 2.35 3.759" /> <path d="m13.982 12.332 4.03.447" /> <path d="M5.414 17.586 8.88 14.12" /> <path d="M9.025 9.742 5.317 5.505" /> <circle cx="11" cy="12" r="3" /> <circle cx="15" cy="4" r="2" /> <circle cx="16" cy="20" r="2" /> <circle cx="20" cy="13" r="2" /> <circle cx="4" cy="19" r="2" /> <circle cx="4" cy="4" r="2" />'),
    note: svgIcon('<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" /> <path d="M14 2v5a1 1 0 0 0 1 1h5" /> <path d="M10 9H8" /> <path d="M16 13H8" /> <path d="M16 17H8" />'),
    edit: svgIcon('<path d="M12 20h9" /> <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />'),
    file: svgIcon('<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" /> <path d="M14 2v5a1 1 0 0 0 1 1h5" />'),
    chevron: svgIcon('<path d="m9 18 6-6-6-6" />'),
    lock: svgIcon('<rect width="18" height="11" x="3" y="11" rx="2" ry="2" /> <path d="M7 11V7a5 5 0 0 1 10 0v4" />'),
    branch: svgIcon('<path d="M15 6a9 9 0 0 0-9 9V3" /> <circle cx="18" cy="6" r="3" /> <circle cx="6" cy="18" r="3" />'),
    dots: svgIcon('<circle cx="12" cy="5" r="1" /> <circle cx="12" cy="12" r="1" /> <circle cx="12" cy="19" r="1" />'),
    search: svgIcon('<circle cx="11" cy="11" r="8" /> <path d="m21 21-4.3-4.3" />'),
    close: svgIcon('<path d="M18 6 6 18" /> <path d="m6 6 12 12" />')
};

// Small helpers shared by the modules.
TD.ui = TD.ui || {};

// Toggle a contextual menu and close every other one. All contextual menus
// carry the "context-menu" class. Returns true when this menu was opened
// and keeps any trigger linked with aria-controls in sync.
TD.ui.toggleContextMenu = function (menu) {
    var opening = menu.classList.contains('hidden');

    function syncTrigger(target, expanded) {
        if (!target.id) {
            return;
        }
        var trigger = document.querySelector('[aria-controls="' + target.id + '"]');
        if (trigger) {
            trigger.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        }
    }

    document.querySelectorAll('.context-menu').forEach(function (other) {
        if (other !== menu) {
            other.classList.add('hidden');
            syncTrigger(other, false);
        }
    });
    menu.classList.toggle('hidden', !opening);
    syncTrigger(menu, opening);
    return opening;
};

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

// Reflect the persisted sidebar width on #sidebar as the --sidebar-w CSS var.
TD.ui.applySidebarWidth = function () {
    var sidebar = document.getElementById('sidebar');
    if (!sidebar) {
        return;
    }
    var w = TD.getSidebarWidth();
    if (w) {
        sidebar.style.setProperty('--sidebar-w', w + 'px');
    } else {
        sidebar.style.removeProperty('--sidebar-w');
    }
};

// Reflect the persisted "show sizes" preference on <body> (class hide-sizes).
TD.ui.applyShowSizes = function () {
    document.body.classList.toggle('hide-sizes', !TD.getShowSizes());
};

// Reflect the persisted tab close-button side on <body> (class tab-close-right
// when the button is on the right; left is the default, no class needed).
TD.ui.applyTabClose = function () {
    document.body.classList.toggle('tab-close-right', !TD.getTabCloseLeft());
};

// Show the current version without duplicating it in the HTML.
TD.ui.applyVersion = function () {
    var indicator = document.getElementById('app-version');
    if (indicator) {
        indicator.textContent = 'v' + TD.version;
    }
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

// ---------------------------------------------------------------------------
// Version indicator, shown discreetly in the sidebar footer. Since 23-12-2026
// Thinking Desk uses the same versioning pattern as GadirE: x.y.z and commit
// messages formatted as "vX.Y.Z: message". Since 24-12-2026 the choice of bumping
// x, y or z is left to Vibe, according to the size and impact of each change; no
// counter resets. The version below matches the commit that contains it.
// Count at v0.3.53 (155116f1): 52 commits on main, 3 notable eras (app birth
// + Pages 18/19-12, identity + settings overhaul 22-12, tab strip + sidebar
// overhaul 23-12).
TD.version = '0.5.102';
