// Export the current note without a server or a build step. Markdown and JSON
// preserve the source text; HTML is a sanitised, standalone document with its
// own small stylesheet. Relative media are references, not embedded assets.
window.TD = window.TD || {};

TD.exporter = (function () {
    var formatDefinitions = {
        markdown: { extension: '.md', mimeType: 'text/markdown;charset=utf-8' },
        html: { extension: '.html', mimeType: 'text/html;charset=utf-8' },
        json: { extension: '.json', mimeType: 'application/json;charset=utf-8' }
    };

    function titleFromPath(path) {
        var base = TD.links && TD.links.basename ? TD.links.basename(path) : String(path).split('/').pop();
        return base.replace(/\.md$/i, '') || 'note';
    }

    // Keep downloads portable across Windows, macOS and Linux while retaining
    // Unicode note names. Avoid hidden names, trailing dots, reserved devices
    // and empty results.
    function sanitiseFileName(title) {
        var cleaned = String(title || 'note')
            .trim()
            .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
            .replace(/^\.+/, '')
            .replace(/[. ]+$/g, '')
            .slice(0, 120)
            .replace(/[. ]+$/g, '');
        if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(cleaned)) {
            cleaned = '_' + cleaned;
        }
        return cleaned || 'note';
    }

    function escapeHtml(value) {
        return TD.ui.escapeHtml(String(value));
    }

    function htmlStyles() {
        return [
            'body { max-width: 860px; margin: 2rem auto; padding: 0 1rem; color: #35231a; background: #ffffff; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; font-size: 16px; line-height: 1.65; }',
            'h1, h2, h3 { line-height: 1.25; margin-top: 1.4em; }',
            'h1:first-child { margin-top: 0; }',
            'a { color: #9c4a28; }',
            'img { max-width: 100%; }',
            'code { padding: 1px 5px; border: 1px solid #ffedd5; border-radius: 4px; background: #fffbeb; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.9em; }',
            'pre { padding: 12px 14px; overflow-x: auto; border: 1px solid #ffedd5; border-radius: 8px; background: #fffbeb; }',
            'pre code { padding: 0; border: none; background: transparent; }',
            'blockquote { margin: 0; padding: 2px 14px; border-left: 3px solid #9c4a28; color: #945424; }',
            'table { border-collapse: collapse; }',
            'th, td { padding: 4px 10px; border: 1px solid #ffedd5; }'
        ].join('\n');
    }

    function renderHtml(path, markdown) {
        var notePaths = TD.main && typeof TD.main.notePaths === 'function' ? TD.main.notePaths() : [];
        var index = TD.links.buildWikilinkIndex(notePaths);
        var linkedMarkdown = TD.links.wikilinksToMdLinks(markdown, index);
        var rendered = marked.parse(linkedMarkdown, { gfm: true, breaks: false });
        // Notes are untrusted input. Only the generated document shell and its
        // static CSS are trusted; the note body always passes through DOMPurify.
        var clean = DOMPurify.sanitize(rendered, {
            USE_PROFILES: { html: true },
            ADD_ATTR: ['target', 'rel']
        });
        var title = titleFromPath(path);
        return '<!doctype html>\n' +
            '<html>\n' +
            '<head>\n' +
            '<meta charset="utf-8">\n' +
            '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
            '<meta name="generator" content="Thinking Desk">\n' +
            '<title>' + escapeHtml(title) + '</title>\n' +
            '<style>\n' + htmlStyles() + '\n</style>\n' +
            '</head>\n' +
            '<body>\n' +
            '<main class="markdown-body">\n' + clean + '\n</main>\n' +
            '</body>\n' +
            '</html>\n';
    }

    // Render one of the supported formats. The returned descriptor contains
    // everything needed by download(), which also makes the pure part testable.
    function render(format, path, markdown) {
        if (!Object.prototype.hasOwnProperty.call(formatDefinitions, format)) {
            throw new Error('Unsupported export format: ' + format);
        }
        if (typeof markdown !== 'string') {
            throw new Error('Markdown is not available');
        }
        var definition = formatDefinitions[format];
        var title = titleFromPath(path);
        var content;
        if (format === 'html') {
            content = renderHtml(path, markdown);
        } else if (format === 'json') {
            content = JSON.stringify({
                format: 'thinking-desk-note',
                version: 1,
                path: path,
                title: title,
                markdown: markdown
            }, null, 2) + '\n';
        } else {
            content = markdown;
        }
        return {
            content: content,
            extension: definition.extension,
            fileName: sanitiseFileName(title) + definition.extension,
            mimeType: definition.mimeType
        };
    }

    // Trigger a local browser download and return the rendered descriptor.
    function download(format, path, markdown) {
        var file = render(format, path, markdown);
        var blob = new Blob([file.content], { type: file.mimeType });
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url;
        link.download = file.fileName;
        link.style.display = 'none';
        document.body.appendChild(link);
        try {
            link.click();
        } finally {
            document.body.removeChild(link);
            // Revoke asynchronously so the browser has time to start the download.
            setTimeout(function () {
                URL.revokeObjectURL(url);
            }, 1000);
        }
        return file;
    }

    return {
        render: render,
        download: download,
        sanitiseFileName: sanitiseFileName
    };
})();
