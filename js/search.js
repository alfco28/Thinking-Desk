// Global search in the centred Cmd/Ctrl+K palette: matches note titles (their paths) and note
// contents. Contents are read once per source and cached; the cache is dropped
// when the source changes. Results open in a Markdown tab and the matches are
// highlighted inside the note (<mark class="search-hit">) until an outside click.
// Since v0.3.65 the cache also holds the note-to-note link index (the same
// data the graph tab draws), which feeds the "related notes" section and,
// since v0.3.66, the relevance ranking of the results.
window.TD = window.TD || {};

TD.search = (function () {
    var input = null;
    var dropdown = null;
    var modal = null;
    var cache = null; // { sourceId, texts, neighbours, degree, promise }
    var debounceTimer = null;
    var lastQuery = '';

    function src() {
        return TD.sources.get();
    }

    // Read every note once and cache the texts for the active source.
    function ensureIndex() {
        var s = src();
        if (!s) {
            return Promise.resolve(null);
        }
        if (cache && cache.sourceId === s.sourceId) {
            return cache.promise;
        }
        var entry = { sourceId: s.sourceId, texts: new Map(), neighbours: new Map(), degree: new Map(), promise: null };
        var notePaths = new Set(); // every note of the source, for link resolution
        entry.promise = s.listNotes(true).then(function (notes) {
            notes.forEach(function (f) { notePaths.add(f.path); });
            var limit = 8;
            var idx = 0;
            function worker() {
                if (idx >= notes.length) {
                    return Promise.resolve();
                }
                var f = notes[idx++];
                return s.readText(f.path, false).then(function (text) {
                    entry.texts.set(f.path, text);
                }).catch(function () {
                    // Unreadable note: just skip it.
                }).then(worker);
            }
            var runners = [];
            for (var k = 0; k < Math.min(limit, notes.length); k++) {
                runners.push(worker());
            }
            return Promise.all(runners);
        }).then(function () {
            // Link index: the same note-to-note edges the graph tab draws, so
            // search can use the graph without the graph tab being open. The
            // wikilink index is built once and shared by all the notes.
            var wikilinkIndex = TD.links.buildWikilinkIndex(Array.from(notePaths));
            entry.texts.forEach(function (text, path) {
                var targets = TD.links.noteLinks(path, text, notePaths, wikilinkIndex);
                targets.forEach(function (target) {
                    // Undirected adjacency: a link counts in both directions.
                    if (!entry.neighbours.has(path)) {
                        entry.neighbours.set(path, new Set());
                    }
                    if (!entry.neighbours.has(target)) {
                        entry.neighbours.set(target, new Set());
                    }
                    entry.neighbours.get(path).add(target);
                    entry.neighbours.get(target).add(path);
                });
            });
            entry.neighbours.forEach(function (set, path) {
                entry.degree.set(path, set.size);
            });
            return entry;
        });
        cache = entry;
        return entry.promise;
    }

    function invalidate() {
        cache = null;
    }

    // Short excerpt of text around the first match of q.
    function snippet(text, q) {
        var i = text.toLowerCase().indexOf(q.toLowerCase());
        if (i === -1) {
            return '';
        }
        var start = Math.max(0, i - 40);
        var end = Math.min(text.length, i + q.length + 60);
        return (start > 0 ? '…' : '') + text.slice(start, end).replace(/\s+/g, ' ') + (end < text.length ? '…' : '');
    }

    // Relevance ranking with the link index (v0.3.66): results close to the
    // note open in the active tab come first (1 hop, then 2 hops); inside each
    // ring, the most connected notes (degree) go first, then by name.
    function makeComparator(entry) {
        var active = TD.tabs.activePath ? TD.tabs.activePath() : null;
        var near1 = new Set();
        var near2 = new Set();
        if (entry && active && entry.neighbours.has(active)) {
            var first = entry.neighbours.get(active);
            first.forEach(function (p) { near1.add(p); });
            first.forEach(function (p) {
                var second = entry.neighbours.get(p);
                if (second) {
                    second.forEach(function (q) {
                        if (q !== active && !near1.has(q)) {
                            near2.add(q);
                        }
                    });
                }
            });
        }
        function ring(path) {
            if (near1.has(path)) {
                return 2;
            }
            if (near2.has(path)) {
                return 1;
            }
            return 0;
        }
        return function (a, b) {
            var ra = ring(a);
            var rb = ring(b);
            if (ra !== rb) {
                return rb - ra;
            }
            var da = (entry && entry.degree.get(a)) || 0;
            var db = (entry && entry.degree.get(b)) || 0;
            if (da !== db) {
                return db - da;
            }
            return TD.links.basename(a).localeCompare(TD.links.basename(b), 'es');
        };
    }

    // Search titles (paths) and contents, plus a "related" section: notes
    // linked (in either direction) to a direct match, even when they do not
    // contain the query themselves.
    // Returns a promise of { q, titles: [path], contents: [{ path, snip }],
    // related: [{ path, via }] }.
    function query(q) {
        q = (q || '').trim();
        if (!q) {
            return Promise.resolve({ q: q, titles: [], contents: [], related: [] });
        }
        var all = TD.main ? TD.main.notePaths() : [];
        var qLower = q.toLowerCase();
        var titles = all.filter(function (p) {
            return p.toLowerCase().indexOf(qLower) !== -1;
        });
        return ensureIndex().then(function (entry) {
            var contents = [];
            if (entry) {
                entry.texts.forEach(function (text, path) {
                    if (titles.indexOf(path) !== -1) {
                        return; // already shown as a title match
                    }
                    if (text.toLowerCase().indexOf(qLower) !== -1) {
                        contents.push({ path: path, snip: snippet(text, q) });
                    }
                });
            }
            // Graph relevance ranking: proximity to the open note, then degree,
            // then name.
            var compare = makeComparator(entry);
            titles.sort(compare);
            contents.sort(function (a, b) { return compare(a.path, b.path); });
            // Related notes: one hop away from any direct match, excluding the
            // matches themselves. "via" records the match that connects them.
            var related = [];
            if (entry) {
                var direct = new Set(titles);
                contents.forEach(function (m) { direct.add(m.path); });
                var seen = new Map(); // related path -> via path
                direct.forEach(function (p) {
                    var near = entry.neighbours.get(p);
                    if (!near) {
                        return;
                    }
                    near.forEach(function (n) {
                        if (!direct.has(n) && !seen.has(n)) {
                            seen.set(n, p);
                        }
                    });
                });
                seen.forEach(function (via, path) {
                    related.push({ path: path, via: via });
                });
                // Same relevance order as the direct matches; capped so the
                // section does not flood the palette.
                related.sort(function (a, b) { return compare(a.path, b.path); });
                related = related.slice(0, 8);
            }
            return { q: q, titles: titles, contents: contents, related: related };
        });
    }

    function close() {
        if (dropdown) {
            dropdown.classList.add('hidden');
        }
        if (modal) {
            modal.classList.add('hidden');
        }
        if (input) {
            input.blur();
        }
    }

    function isOpen() {
        return Boolean(modal && !modal.classList.contains('hidden'));
    }

    // Open the centred search palette and focus its input.
    function open() {
        if (!modal) {
            return;
        }
        modal.classList.remove('hidden');
        if (input) {
            input.value = '';
            input.focus();
        }
        if (dropdown) {
            dropdown.classList.add('hidden');
        }
    }

    function openHit(path) {
        close();
        if (input) {
            input.value = '';
        }
        // Remove marks from earlier results before applying this query.
        if (typeof TD.tabs.clearSearchHighlights === 'function') {
            TD.tabs.clearSearchHighlights();
        }
        TD.tabs.openNote(path, { highlight: lastQuery });
    }

    function row(path, snip, isTitle) {
        var el = document.createElement('div');
        el.className = 'search-row' + (isTitle ? ' title-match' : '');
        var name = document.createElement('div');
        name.className = 'search-name';
        name.innerHTML = TD.icons.note;
        var label = document.createElement('span');
        label.textContent = TD.links.basename(path);
        name.appendChild(label);
        var p = document.createElement('div');
        p.className = 'qp-path';
        p.textContent = path;
        el.appendChild(name);
        el.appendChild(p);
        if (snip) {
            var s = document.createElement('div');
            s.className = 'search-snip';
            s.textContent = snip;
            el.appendChild(s);
        }
        el.addEventListener('click', function () {
            openHit(path);
        });
        return el;
    }

    function render(results) {
        lastQuery = results.q;
        dropdown.innerHTML = '';
        var related = results.related || [];
        var total = results.titles.length + results.contents.length + related.length;
        if (!results.q || !total) {
            var empty = document.createElement('div');
            empty.className = 'search-empty';
            empty.textContent = TD.t('quickpick.empty');
            dropdown.appendChild(empty);
        } else {
            results.titles.forEach(function (path) {
                dropdown.appendChild(row(path, '', true));
            });
            results.contents.forEach(function (m) {
                dropdown.appendChild(row(m.path, m.snip, false));
            });
            if (related.length) {
                var section = document.createElement('div');
                section.className = 'search-section';
                section.textContent = TD.t('search.related');
                dropdown.appendChild(section);
                related.forEach(function (m) {
                    dropdown.appendChild(row(m.path, TD.t('search.relatedVia', { note: TD.links.basename(m.via) }), false));
                });
            }
        }
        dropdown.classList.remove('hidden');
    }

    function init() {
        input = document.getElementById('global-search');
        dropdown = document.getElementById('search-results');
        modal = document.getElementById('search-modal');
        input.addEventListener('input', function () {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(function () {
                query(input.value).then(render);
            }, 250);
        });
        input.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter') {
                ev.preventDefault();
                query(input.value).then(function (results) {
                    var first = results.titles[0] || (results.contents[0] && results.contents[0].path);
                    if (first) {
                        lastQuery = results.q;
                        openHit(first);
                    }
                });
            }
        });
        modal.addEventListener('click', function (ev) {
            if (ev.target === modal) {
                close(); // click on the dimmed backdrop
            }
        });
        // Cmd/Ctrl+K toggles the palette and Escape closes it from any focus.
        document.addEventListener('keydown', function (ev) {
            if ((ev.metaKey || ev.ctrlKey) && (ev.key === 'k' || ev.key === 'K')) {
                ev.preventDefault();
                if (isOpen()) {
                    close();
                } else {
                    open();
                }
            } else if (ev.key === 'Escape' && isOpen()) {
                ev.preventDefault();
                close();
            }
        });
    }

    return { init: init, invalidate: invalidate, query: query, open: open };
})();
