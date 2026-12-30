// Hybrid Markdown editor: rendered blocks stay visible and only the active
// block exposes its exact Markdown in a textarea. The complete Markdown note
// remains canonical; rendered HTML is never serialised back to Markdown.
window.TD = window.TD || {};

TD.inlineEditor = (function () {
    function splitBlocks(text) {
        var source = String(text === null || text === undefined ? '' : text);
        var tokens = [];
        var exact = true;
        try {
            tokens = marked.lexer(source, { gfm: true, breaks: false });
        } catch (err) {
            exact = false;
        }
        var blocks = [];
        var offset = 0;
        tokens.forEach(function (token) {
            if (!token || typeof token.raw !== 'string') {
                exact = false;
                return;
            }
            blocks.push({
                type: token.type || 'paragraph',
                raw: token.raw,
                start: offset,
                end: offset + token.raw.length
            });
            offset += token.raw.length;
        });
        if (offset !== source.length || blocks.map(function (block) {
            return block.raw;
        }).join('') !== source) {
            exact = false;
        }
        var onlySpace = blocks.length > 0 && blocks.every(function (block) {
            return block.type === 'space';
        });
        var fallback = !exact || !blocks.length || onlySpace;
        if (fallback) {
            // Reference definitions, future Marked extensions and whitespace-
            // only notes need one exact block so no source becomes unreachable.
            blocks = [{
                type: 'paragraph',
                raw: source,
                start: 0,
                end: source.length
            }];
        }
        blocks.fallback = fallback;
        return blocks;
    }

    function joinBlocks(blocks) {
        return blocks.map(function (block) {
            return block.raw;
        }).join('');
    }

    function firstEditableIndex(blocks) {
        for (var index = 0; index < blocks.length; index += 1) {
            if (blocks[index].type !== 'space') {
                return index;
            }
        }
        return -1;
    }

    function makeBlockElement(blocks, index, renderBlock) {
        var block = blocks[index];
        if (!block) {
            throw new RangeError('Block index out of range');
        }
        if (block.type === 'space') {
            var space = document.createElement('div');
            space.className = 'inline-space';
            space.dataset.blockIndex = String(index);
            space.setAttribute('aria-hidden', 'true');
            return space;
        }
        if (typeof renderBlock !== 'function') {
            throw new TypeError('The block renderer must be a function');
        }
        var element = renderBlock(block.raw, index);
        if (!element || typeof element.appendChild !== 'function') {
            throw new Error('The block renderer must return a DOM element');
        }
        element.classList.add('inline-block', 'markdown-body');
        element.classList.toggle('inline-block-empty', !block.raw.trim());
        element.dataset.blockIndex = String(index);
        if (index === firstEditableIndex(blocks)) {
            element.classList.add('inline-first-visible');
        }
        var editButton = document.createElement('button');
        editButton.type = 'button';
        editButton.className = 'inline-block-edit icon-btn';
        editButton.title = TD.t('inline.editBlock');
        editButton.setAttribute('aria-label', TD.t('inline.editBlock'));
        if (TD.icons && TD.icons.edit) {
            editButton.innerHTML = '<span class="ic">' + TD.icons.edit + '</span>';
        }
        element.appendChild(editButton);
        return element;
    }

    function replaceBlock(text, index, replacement) {
        var source = String(text);
        var blocks = splitBlocks(source);
        if (!Number.isInteger(index) || index < 0 || index >= blocks.length) {
            throw new RangeError('Block index out of range');
        }
        if (typeof replacement !== 'string') {
            throw new TypeError('Block replacement must be text');
        }
        var block = blocks[index];
        // JavaScript and textarea selections both use UTF-16 code units, so
        // these offsets remain correct when the note contains emoji or accents.
        if (source.slice(block.start, block.end) !== block.raw) {
            throw new Error('Block offsets do not match the source');
        }
        return source.slice(0, block.start) + replacement + source.slice(block.end);
    }

    function start(options) {
        var settings = options || {};
        if (!settings.container || typeof settings.renderBlock !== 'function') {
            throw new Error('Inline editor container and renderer are required');
        }
        if (typeof settings.text !== 'string' || !settings.expectedSha) {
            throw new Error('Inline editor text and expected version are required');
        }
        if (!TD.noteEditor || typeof TD.noteEditor.write !== 'function') {
            throw new Error('The shared note writer is required');
        }

        var container = settings.container;
        var source = settings.source || TD.sources.get();
        var path = String(settings.path || '');
        var fileWrite = TD.noteEditor.isFileWrite(source);
        var originalText = settings.text;
        var expectedText = settings.text;
        var expectedSha = String(settings.expectedSha);
        var draftText = originalText;
        var blocks = splitBlocks(originalText);
        var activeIndex = null;
        var activeTextarea = null;
        var saving = false;
        var saveBlocked = false;
        var confirmVisible = false;
        var closed = false;
        var reportedDirty = null;

        container.innerHTML = '';
        container.classList.add('inline-editing');

        var root = document.createElement('div');
        root.className = 'inline-editor';
        var blocksElement = document.createElement('div');
        blocksElement.className = 'inline-editor-blocks';
        var bar = document.createElement('div');
        bar.className = 'inline-editor-bar';
        var hint = document.createElement('p');
        hint.className = 'inline-editor-hint';
        hint.textContent = TD.t('inline.hint') + (blocks.fallback && originalText ?
            ' ' + TD.t('inline.fallback') : '');

        var messageLabel = document.createElement('label');
        messageLabel.className = 'inline-editor-commit';
        var messageText = document.createElement('span');
        messageText.textContent = TD.t('editor.commitMessage');
        var messageInput = document.createElement('input');
        messageInput.type = 'text';
        messageInput.autocomplete = 'off';
        messageInput.value = fileWrite ? '' : TD.t('editor.defaultCommitMessage', { path: path });
        messageInput.setAttribute('aria-label', TD.t('editor.commitMessage'));
        messageLabel.appendChild(messageText);
        messageLabel.appendChild(messageInput);
        messageLabel.classList.toggle('hidden', fileWrite);

        var status = document.createElement('p');
        status.className = 'inline-editor-status';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');

        var confirmRow = document.createElement('div');
        confirmRow.className = 'inline-editor-confirm hidden';
        confirmRow.setAttribute('role', 'group');
        var confirmText = document.createElement('span');
        confirmText.textContent = TD.t('inline.discardHint');
        var keepButton = document.createElement('button');
        keepButton.type = 'button';
        keepButton.textContent = TD.t('editor.keepEditing');
        var discardButton = document.createElement('button');
        discardButton.type = 'button';
        discardButton.className = 'danger-button';
        discardButton.textContent = TD.t('editor.discard');
        confirmRow.appendChild(confirmText);
        confirmRow.appendChild(keepButton);
        confirmRow.appendChild(discardButton);

        var actions = document.createElement('div');
        actions.className = 'inline-editor-actions';
        var saveButton = document.createElement('button');
        saveButton.type = 'button';
        saveButton.className = 'accent-button';
        saveButton.textContent = TD.t(fileWrite ? 'editor.saveFile' : 'editor.save');
        var cancelButton = document.createElement('button');
        cancelButton.type = 'button';
        cancelButton.textContent = TD.t('inline.cancel');
        actions.appendChild(saveButton);
        actions.appendChild(cancelButton);

        bar.appendChild(hint);
        bar.appendChild(messageLabel);
        bar.appendChild(status);
        bar.appendChild(confirmRow);
        bar.appendChild(actions);
        root.appendChild(blocksElement);
        root.appendChild(bar);
        container.appendChild(root);

        function dirty() {
            return draftText !== originalText;
        }

        function reportDirty(force) {
            var value = dirty();
            if (force || value !== reportedDirty) {
                reportedDirty = value;
                if (typeof settings.onDirtyChange === 'function') {
                    settings.onDirtyChange(value);
                }
            }
        }

        function setStatus(message, isError) {
            status.textContent = message || '';
            status.classList.toggle('error-text', Boolean(isError));
        }

        function clearStatus() {
            if (!saveBlocked) {
                setStatus('', false);
            }
        }

        function syncState() {
            var locked = saving || saveBlocked || confirmVisible;
            if (activeTextarea) {
                activeTextarea.disabled = locked;
            }
            messageInput.disabled = locked || fileWrite;
            saveButton.disabled = locked || !dirty() ||
                (!fileWrite && !messageInput.value.trim());
            cancelButton.disabled = saving || saveBlocked || confirmVisible;
            keepButton.disabled = saving || saveBlocked;
            discardButton.disabled = saving || saveBlocked;
            confirmRow.classList.toggle('hidden', !confirmVisible);
            root.classList.toggle('inline-editor-locked', locked);
            var editButtons = blocksElement.querySelectorAll('.inline-block-edit');
            editButtons.forEach(function (button) {
                button.disabled = locked;
            });
        }

        function renderBlocks() {
            blocksElement.innerHTML = '';
            blocks.forEach(function (block, index) {
                blocksElement.appendChild(makeBlockElement(blocks, index, settings.renderBlock));
            });
            syncState();
        }

        function blockElement(index) {
            var children = Array.from(blocksElement.children);
            for (var position = 0; position < children.length; position += 1) {
                if (children[position].dataset.blockIndex === String(index)) {
                    return children[position];
                }
            }
            return null;
        }

        function resizeTextarea() {
            if (!activeTextarea) {
                return;
            }
            activeTextarea.style.height = 'auto';
            var height = Math.max(120, Math.min(600,
                Number(activeTextarea.scrollHeight) || 120));
            activeTextarea.style.height = height + 'px';
        }

        function storeActiveBlock() {
            if (activeIndex === null || !activeTextarea) {
                return;
            }
            blocks[activeIndex].raw = activeTextarea.value;
            draftText = joinBlocks(blocks);
        }

        function deactivateBlock() {
            if (activeIndex === null) {
                return;
            }
            storeActiveBlock();
            var previousIndex = activeIndex;
            var previousElement = blockElement(previousIndex);
            activeIndex = null;
            activeTextarea = null;
            if (previousElement && previousElement.parentNode) {
                previousElement.parentNode.replaceChild(
                    makeBlockElement(blocks, previousIndex, settings.renderBlock), previousElement);
            }
            reportDirty(false);
            syncState();
        }

        function activateBlock(index) {
            if (saving || saveBlocked || confirmVisible || closed ||
                !Number.isInteger(index) || !blocks[index] || blocks[index].type === 'space') {
                return false;
            }
            if (activeIndex === index) {
                if (activeTextarea) {
                    activeTextarea.focus();
                }
                return true;
            }
            deactivateBlock();
            var element = blockElement(index);
            if (!element) {
                return false;
            }
            activeIndex = index;
            element.classList.add('inline-block-active');
            element.innerHTML = '';
            var textarea = document.createElement('textarea');
            textarea.className = 'inline-block-source';
            textarea.value = blocks[index].raw;
            textarea.spellcheck = true;
            textarea.setAttribute('aria-label', TD.t('inline.sourceLabel'));
            var editingIndex = index;
            textarea.addEventListener('input', function () {
                if (closed || activeIndex !== editingIndex) {
                    return;
                }
                blocks[editingIndex].raw = textarea.value;
                draftText = joinBlocks(blocks);
                clearStatus();
                resizeTextarea();
                reportDirty(false);
                syncState();
            });
            element.appendChild(textarea);
            activeTextarea = textarea;
            syncState();
            resizeTextarea();
            textarea.focus();
            if (typeof textarea.setSelectionRange === 'function') {
                textarea.setSelectionRange(0, 0);
            }
            return true;
        }

        function onBlocksClick(ev) {
            if (activeTextarea && (ev.target === activeTextarea ||
                (typeof activeTextarea.contains === 'function' && activeTextarea.contains(ev.target)))) {
                return;
            }
            var target = ev.target;
            var element = target && typeof target.closest === 'function' ?
                target.closest('.inline-block') : null;
            if (!element) {
                return;
            }
            var index = Number(element.dataset.blockIndex);
            if (blockElement(index) !== element) {
                return;
            }
            // Rendered links open after leaving the block editor. Inside it,
            // clicking a block always edits its source instead of navigating.
            ev.preventDefault();
            ev.stopPropagation();
            activateBlock(index);
        }

        function stopKeydown(ev) {
            ev.preventDefault();
            // Application shortcuts also listen on document itself.
            if (typeof ev.stopImmediatePropagation === 'function') {
                ev.stopImmediatePropagation();
            } else {
                ev.stopPropagation();
            }
        }

        function onKeydown(ev) {
            if (closed || (typeof settings.isActive === 'function' && !settings.isActive()) ||
                document.querySelector('.modal:not(.hidden)')) {
                // A dialog opened above the note keeps its own keyboard behaviour.
                return;
            }
            var key = String(ev.key || '').toLowerCase();
            if ((ev.metaKey || ev.ctrlKey) && (key === 'k' || key === 'f')) {
                stopKeydown(ev);
                if (key === 'f') {
                    setStatus(TD.t('inline.findBlocked'), false);
                }
                return;
            }
            if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && !ev.shiftKey && key === 's') {
                stopKeydown(ev);
                if (!ev.repeat && !confirmVisible) {
                    save();
                }
                return;
            }
            if (key === 'escape') {
                stopKeydown(ev);
                requestClose();
            }
        }

        function onBeforeUnload(ev) {
            if (closed || !dirty()) {
                return undefined;
            }
            ev.preventDefault();
            ev.returnValue = '';
            return '';
        }

        function finish(notifyExit) {
            if (closed) {
                return;
            }
            closed = true;
            document.removeEventListener('keydown', onKeydown, true);
            window.removeEventListener('beforeunload', onBeforeUnload);
            blocksElement.removeEventListener('click', onBlocksClick, true);
            container.classList.remove('inline-editing');
            reportedDirty = false;
            if (typeof settings.onDirtyChange === 'function') {
                settings.onDirtyChange(false);
            }
            if (notifyExit && typeof settings.onExit === 'function') {
                settings.onExit();
            }
        }

        function requestClose() {
            if (saving || saveBlocked || closed) {
                return false;
            }
            if (confirmVisible) {
                confirmVisible = false;
                syncState();
                if (activeTextarea) {
                    activeTextarea.focus();
                }
                return false;
            }
            storeActiveBlock();
            if (dirty()) {
                confirmVisible = true;
                syncState();
                keepButton.focus();
                return false;
            }
            finish(true);
            return true;
        }

        async function save() {
            if (saving || closed) {
                return false;
            }
            storeActiveBlock();
            if (saveBlocked || !dirty() || (!fileWrite && !messageInput.value.trim())) {
                syncState();
                return false;
            }
            var savingText = draftText;
            var savingMessage = messageInput.value.trim();
            saving = true;
            clearStatus();
            setStatus(TD.t(fileWrite ? 'editor.savingLocal' : 'editor.saving'), false);
            syncState();
            var result;
            try {
                result = await TD.noteEditor.write({
                    path: path,
                    text: savingText,
                    expectedSha: expectedSha,
                    expectedText: expectedText,
                    source: source,
                    message: savingMessage
                });
            } catch (err) {
                saving = false;
                if (err && err.mayHaveSaved) {
                    saveBlocked = true;
                }
                setStatus(err && err.message ? err.message : String(err), true);
                syncState();
                return false;
            }

            // The write is durable. Publish its confirmed version to the tab
            // while this editor remains locked, then leave and render that text.
            originalText = savingText;
            expectedText = savingText;
            expectedSha = String(result.sha);
            setStatus(TD.t('note.loading', { path: path }), false);
            syncState();
            var refreshError = null;
            try {
                if (typeof settings.onSaved === 'function') {
                    await settings.onSaved(result, savingText);
                }
            } catch (err) {
                refreshError = err;
            }
            saving = false;
            try {
                finish(true);
            } catch (err) {
                // The write is already durable. A rendering failure is a refresh
                // failure, never a reason to repeat the save.
                refreshError = refreshError || err;
            }
            var shortSha = fileWrite ? '' : String(result.commitSha).slice(0, 7);
            if (refreshError) {
                TD.ui.toast(TD.t(fileWrite ? 'editor.savedRefreshErrorLocal' :
                    'editor.savedRefreshError', {
                    sha: shortSha,
                    message: refreshError.message ? refreshError.message : String(refreshError)
                }), 'error');
            } else {
                TD.ui.toast(TD.t(fileWrite ? 'editor.savedLocal' : 'editor.saved', {
                    sha: shortSha,
                    path: path
                }));
            }
            return true;
        }

        // Build the blocks before registering global listeners. If rendering or
        // the dirty-state callback fails, start() throws without leaking shortcuts
        // or beforeunload handlers that no returned controller could destroy.
        renderBlocks();
        reportDirty(true);
        syncState();

        saveButton.addEventListener('click', save);
        cancelButton.addEventListener('click', requestClose);
        keepButton.addEventListener('click', function () {
            confirmVisible = false;
            syncState();
            if (activeTextarea) {
                activeTextarea.focus();
            }
        });
        discardButton.addEventListener('click', function () {
            if (!saving) {
                finish(true);
            }
        });
        messageInput.addEventListener('input', function () {
            clearStatus();
            syncState();
        });
        blocksElement.addEventListener('click', onBlocksClick, true);
        document.addEventListener('keydown', onKeydown, true);
        window.addEventListener('beforeunload', onBeforeUnload);

        return {
            save: save,
            cancel: requestClose,
            activateBlock: activateBlock,
            getDraftText: function () {
                storeActiveBlock();
                return draftText;
            },
            isDirty: dirty,
            destroy: function () { finish(false); }
        };
    }

    return {
        start: start,
        splitBlocks: splitBlocks,
        joinBlocks: joinBlocks,
        makeBlockElement: makeBlockElement,
        replaceBlock: replaceBlock
    };
})();
