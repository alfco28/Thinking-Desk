// Pure helpers for repo paths and note-to-note links.
// Supported link syntaxes (both are resolved against the notes index):
//   - standard Markdown links  [text](relative/path.md)  (Capacities export style)
//   - wikilinks                [[Note]]  [[path/to/Note|alias]]  [[Note#section]]
window.TD = window.TD || {};

TD.links = (function () {
    // Matches inline Markdown links: [text](href) or [text](<href> "title").
    var MD_LINK_RE = /\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
    // Matches wikilinks: [[target]], [[target|alias]], [[target#anchor]].
    var WIKILINK_RE = /\[\[([^\]]+)\]\]/g;

    // Normalise a repo-relative path: drop leading slashes, resolve '.' and '..'.
    function normalizePath(path) {
        var out = [];
        String(path).split('/').forEach(function (part) {
            if (part === '' || part === '.') {
                return;
            }
            if (part === '..') {
                out.pop();
            } else {
                out.push(part);
            }
        });
        return out.join('/');
    }

    // Directory part of a repo-relative path ('' for files at the root).
    function dirname(path) {
        var idx = String(path).lastIndexOf('/');
        return idx === -1 ? '' : path.slice(0, idx);
    }

    function basename(path) {
        var idx = String(path).lastIndexOf('/');
        return idx === -1 ? path : path.slice(idx + 1);
    }

    // Resolve a link target against the path of the note that contains it.
    // Returns a repo-relative path, or null for external/absolute links.
    function resolveTarget(fromPath, target) {
        if (!target) {
            return null;
        }
        // Absolute URLs (https://…, mailto:…) and protocol-relative //… are external.
        if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.indexOf('//') === 0) {
            return null;
        }
        var clean = target.split('#')[0].split('?')[0];
        if (!clean) {
            return null;
        }
        var decoded;
        try {
            decoded = decodeURIComponent(clean);
        } catch (err) {
            decoded = clean; // Malformed percent-encoding: use the raw target.
        }
        var base = dirname(fromPath);
        return normalizePath((base ? base + '/' : '') + decoded);
    }

    // Index used to resolve wikilinks quickly: maps several keys of a note
    // (full path, path without extension, basename without extension, all
    // lower-cased) to the canonical repo path of the note.
    function buildWikilinkIndex(notePaths) {
        var index = new Map();
        notePaths.forEach(function (path) {
            var noExt = path.replace(/\.md$/i, '');
            var base = basename(noExt);
            [path, noExt, base].forEach(function (key) {
                var k = key.toLowerCase();
                if (!index.has(k)) {
                    index.set(k, path);
                }
            });
        });
        return index;
    }

    // Resolve the target of a wikilink against the index. Returns null when unknown.
    function resolveWikilink(target, index) {
        var clean = target.split('|')[0].split('#')[0].trim();
        var decoded;
        try {
            decoded = decodeURIComponent(clean);
        } catch (err) {
            decoded = clean;
        }
        var k = decoded.toLowerCase();
        if (index.has(k)) {
            return index.get(k);
        }
        if (index.has(k + '.md')) {
            return index.get(k + '.md');
        }
        // Also allow suffix matches like [[Graph-Recolouring/KNOWLEDGE]].
        for (var entry of index.entries()) {
            if (entry[0].endsWith('/' + k) || entry[0].endsWith('/' + k + '.md')) {
                return entry[1];
            }
        }
        return null;
    }

    // All note-to-note links of a note, as a deduplicated array of repo paths
    // that exist in notePaths (a Set of .md paths). An optional prebuilt wikilink
    // index (from buildWikilinkIndex) avoids rebuilding it once per note.
    function noteLinks(fromPath, mdText, notePaths, wikilinkIndex) {
        var found = new Set();
        var m;
        MD_LINK_RE.lastIndex = 0;
        while ((m = MD_LINK_RE.exec(mdText)) !== null) {
            var resolved = resolveTarget(fromPath, m[2]);
            if (resolved && /\.md$/i.test(resolved) && notePaths.has(resolved)) {
                found.add(resolved);
            }
        }
        var index = wikilinkIndex || buildWikilinkIndex(Array.from(notePaths));
        WIKILINK_RE.lastIndex = 0;
        while ((m = WIKILINK_RE.exec(mdText)) !== null) {
            var target = resolveWikilink(m[1], index);
            if (target) {
                found.add(target);
            }
        }
        return Array.from(found);
    }

    // Rewrite wikilinks as standard Markdown links so marked renders them as
    // clickable anchors. Unknown wikilinks become a marked span.
    // Limitation: the replacement is textual, so a [[…]] inside a code fence
    // would also be rewritten (acceptable for the current notes format).
    function wikilinksToMdLinks(mdText, index) {
        return mdText.replace(WIKILINK_RE, function (whole, inner) {
            var parts = inner.split('|');
            var target = parts[0].split('#')[0].trim();
            var alias = (parts[1] || target).trim();
            var resolved = resolveWikilink(inner, index);
            if (!resolved) {
                return '<span class="wikilink-missing" title="Nota no encontrada: ' +
                    TD.ui.escapeHtml(target) + '">' + TD.ui.escapeHtml(alias) + '</span>';
            }
            return '[' + alias + '](' + encodeURI(resolved) + ')';
        });
    }

    return {
        normalizePath: normalizePath,
        dirname: dirname,
        basename: basename,
        resolveTarget: resolveTarget,
        buildWikilinkIndex: buildWikilinkIndex,
        resolveWikilink: resolveWikilink,
        noteLinks: noteLinks,
        wikilinksToMdLinks: wikilinksToMdLinks
    };
})();
