// In-note find bar for the active Markdown view. Matches are independent from
// the global search marks so opening or clicking this bar does not erase them.
window.TD = window.TD || {};

TD.noteFind = (function () {
    function mount(panel, content) {
        var bar = document.createElement('div');
        bar.className = 'note-find hidden';
        bar.setAttribute('role', 'search');

        var input = document.createElement('input');
        input.type = 'text';
        input.className = 'note-find-input';
        input.placeholder = TD.t('note.findPlaceholder');
        input.setAttribute('aria-label', TD.t('note.find'));
        input.autocomplete = 'off';
        input.spellcheck = false;

        var count = document.createElement('span');
        count.className = 'note-find-count';
        count.setAttribute('aria-live', 'polite');
        count.setAttribute('aria-atomic', 'true');

        var previousButton = document.createElement('button');
        previousButton.type = 'button';
        previousButton.className = 'icon-btn note-find-button note-find-previous';
        previousButton.title = TD.t('note.findPrevious');
        previousButton.setAttribute('aria-label', TD.t('note.findPrevious'));
        previousButton.innerHTML = '<span class="ic">' + TD.icons.chevron + '</span>';

        var nextButton = document.createElement('button');
        nextButton.type = 'button';
        nextButton.className = 'icon-btn note-find-button note-find-next';
        nextButton.title = TD.t('note.findNext');
        nextButton.setAttribute('aria-label', TD.t('note.findNext'));
        nextButton.innerHTML = '<span class="ic">' + TD.icons.chevron + '</span>';

        var closeButton = document.createElement('button');
        closeButton.type = 'button';
        closeButton.className = 'icon-btn note-find-button note-find-close';
        closeButton.title = TD.t('source.close');
        closeButton.setAttribute('aria-label', TD.t('source.close'));
        closeButton.textContent = '×';

        bar.appendChild(input);
        bar.appendChild(count);
        bar.appendChild(previousButton);
        bar.appendChild(nextButton);
        bar.appendChild(closeButton);
        panel.appendChild(bar);

        var matches = [];
        var currentIndex = -1;
        var destroyed = false;

        function updateCurrent(scrollCurrent) {
            matches.forEach(function (mark, index) {
                mark.classList.toggle('note-find-current', index === currentIndex);
            });
            var current = currentIndex >= 0 ? currentIndex + 1 : 0;
            count.textContent = TD.t('note.findCount', { current: current, total: matches.length });
            previousButton.disabled = matches.length === 0;
            nextButton.disabled = matches.length === 0;
            if (scrollCurrent && currentIndex >= 0 && matches[currentIndex]) {
                matches[currentIndex].scrollIntoView({ block: 'center', behavior: 'auto' });
            }
        }

        // Unwrap inner marks first: global search marks may contain find marks.
        function unwrapMarks() {
            var marks = Array.from(content.querySelectorAll('mark.note-find-hit'));
            marks.reverse().forEach(function (mark) {
                var parent = mark.parentNode;
                if (!parent) {
                    return;
                }
                parent.replaceChild(document.createTextNode(mark.textContent), mark);
                parent.normalize();
            });
        }

        function clearMarks() {
            unwrapMarks();
            matches = [];
            currentIndex = -1;
            updateCurrent(false);
        }

        // Preserve the active match while the global highlighter unwraps its marks.
        function prepareForGlobalClear() {
            var preservedIndex = currentIndex;
            unwrapMarks();
            matches = [];
            currentIndex = -1;
            updateCurrent(false);
            return preservedIndex;
        }

        function highlight(scrollCurrent, preservedIndex) {
            unwrapMarks();
            matches = [];
            currentIndex = -1;
            var query = input.value;
            if (!query) {
                updateCurrent(false);
                return;
            }
            var needle = query.toLowerCase();
            var walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT, null);
            var nodes = [];
            while (walker.nextNode()) {
                nodes.push(walker.currentNode);
            }
            nodes.forEach(function (node) {
                var value = node.nodeValue;
                var lower = value.toLowerCase();
                var index = lower.indexOf(needle);
                if (index === -1) {
                    return;
                }
                var fragment = document.createDocumentFragment();
                var position = 0;
                while (index !== -1) {
                    if (index > position) {
                        fragment.appendChild(document.createTextNode(value.slice(position, index)));
                    }
                    var mark = document.createElement('mark');
                    mark.className = 'note-find-hit';
                    mark.textContent = value.slice(index, index + query.length);
                    fragment.appendChild(mark);
                    matches.push(mark);
                    position = index + query.length;
                    index = lower.indexOf(needle, position);
                }
                if (position < value.length) {
                    fragment.appendChild(document.createTextNode(value.slice(position)));
                }
                node.parentNode.replaceChild(fragment, node);
            });
            if (matches.length) {
                currentIndex = typeof preservedIndex === 'number' && preservedIndex >= 0 ?
                    Math.min(preservedIndex, matches.length - 1) : 0;
            }
            updateCurrent(scrollCurrent);
        }

        function step(delta) {
            if (!matches.length) {
                return;
            }
            currentIndex = (currentIndex + delta + matches.length) % matches.length;
            updateCurrent(true);
        }

        function open() {
            if (destroyed) {
                return;
            }
            bar.classList.remove('hidden');
            input.focus();
            input.select();
            highlight(true);
        }

        function close() {
            bar.classList.add('hidden');
            clearMarks();
            if (typeof input.blur === 'function') {
                input.blur();
            }
        }

        // Refresh after pretty/raw renders without reopening a closed bar.
        function refresh(preservedIndex) {
            if (!destroyed && !bar.classList.contains('hidden')) {
                var index = typeof preservedIndex === 'number' ? preservedIndex : currentIndex;
                highlight(false, index);
            }
        }

        function onPanelKeydown(ev) {
            if (bar.classList.contains('hidden')) {
                return;
            }
            if (ev.key === 'Escape') {
                ev.preventDefault();
                ev.stopPropagation();
                close();
            } else if (ev.target === input && ev.key === 'Enter') {
                ev.preventDefault();
                step(ev.shiftKey ? -1 : 1);
            }
        }

        input.addEventListener('input', function () { highlight(true); });
        previousButton.addEventListener('click', function () { step(-1); });
        nextButton.addEventListener('click', function () { step(1); });
        closeButton.addEventListener('click', close);
        bar.addEventListener('click', function (ev) { ev.stopPropagation(); });
        panel.addEventListener('keydown', onPanelKeydown);
        updateCurrent(false);

        return {
            open: open,
            close: close,
            refresh: refresh,
            clearMarks: clearMarks,
            prepareForGlobalClear: prepareForGlobalClear,
            destroy: function () {
                if (destroyed) {
                    return;
                }
                close();
                destroyed = true;
                panel.removeEventListener('keydown', onPanelKeydown);
                bar.remove();
            }
        };
    }

    return { mount: mount };
})();
