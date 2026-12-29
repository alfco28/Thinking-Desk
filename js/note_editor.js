// Modal editor for the first editing phase: existing Markdown files on providers
// that explicitly announce write support. Opening or closing never writes; one
// explicit Save calls writeText() once and the provider creates at most one commit.
window.TD = window.TD || {};

TD.noteEditor = (function () {
    var active = null;

    function canWrite(source) {
        return Boolean(source && typeof source.canWrite === 'function' && source.canWrite() &&
            typeof source.writeText === 'function');
    }

    function isValidRelativePath(path) {
        var parts = String(path).split('/');
        return Boolean(path) && path.charAt(0) !== '/' && path.indexOf('\0') === -1 &&
            parts.every(function (part) {
                return part && part !== '.' && part !== '..';
            });
    }

    function open(options) {
        if (active) {
            active.elements.textarea.focus();
            return active.controller;
        }
        var settings = options || {};
        var path = String(settings.path || '');
        var source = settings.source || TD.sources.get();
        if (!isValidRelativePath(path)) {
            throw new Error(TD.t('err.invalidEditPath', { path: path }));
        }
        if (!/\.md$/i.test(path)) {
            throw new Error(TD.t('err.onlyMarkdownEdit'));
        }
        if (typeof settings.text !== 'string') {
            throw new Error(TD.t('err.writeTextRequired'));
        }
        if (!settings.expectedSha) {
            throw new Error(TD.t('err.expectedShaRequired'));
        }
        if (!canWrite(source)) {
            throw new Error(TD.t('err.writeUnavailable'));
        }
        if (TD.sources.get() !== source) {
            throw new Error(TD.t('err.sourceChanged'));
        }

        var originalText = settings.text;
        var originalMessage = TD.t('editor.defaultCommitMessage', { path: path });
        var expectedSha = String(settings.expectedSha);
        var returnFocus = settings.returnFocus || document.activeElement;
        var saving = false;
        var saveBlocked = false;
        var confirmVisible = false;

        var overlay = document.createElement('div');
        overlay.id = 'note-editor-modal';
        overlay.className = 'modal note-editor-modal';
        var box = document.createElement('div');
        box.className = 'modal-box note-editor-box';
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-modal', 'true');
        box.setAttribute('aria-labelledby', 'note-editor-title');
        box.setAttribute('aria-describedby', 'note-editor-hint');

        var title = document.createElement('h2');
        title.id = 'note-editor-title';
        title.textContent = TD.t('editor.title');
        var pathLabel = document.createElement('div');
        pathLabel.id = 'note-editor-path';
        pathLabel.className = 'note-editor-path';
        pathLabel.textContent = path;
        pathLabel.title = path;
        var hint = document.createElement('p');
        hint.id = 'note-editor-hint';
        hint.className = 'modal-hint';
        hint.textContent = TD.t('editor.hint');

        var textLabel = document.createElement('label');
        textLabel.className = 'note-editor-content';
        textLabel.setAttribute('for', 'note-editor-text');
        var textLabelText = document.createElement('span');
        textLabelText.textContent = TD.t('editor.content');
        var textarea = document.createElement('textarea');
        textarea.id = 'note-editor-text';
        textarea.className = 'note-editor-text';
        textarea.value = originalText;
        textarea.spellcheck = true;
        textarea.setAttribute('aria-label', TD.t('editor.content'));
        textLabel.appendChild(textLabelText);
        textLabel.appendChild(textarea);

        var messageLabel = document.createElement('label');
        messageLabel.className = 'note-editor-commit';
        messageLabel.setAttribute('for', 'note-editor-message');
        var messageLabelText = document.createElement('span');
        messageLabelText.textContent = TD.t('editor.commitMessage');
        var messageInput = document.createElement('input');
        messageInput.id = 'note-editor-message';
        messageInput.type = 'text';
        messageInput.autocomplete = 'off';
        messageInput.value = originalMessage;
        messageLabel.appendChild(messageLabelText);
        messageLabel.appendChild(messageInput);

        var status = document.createElement('p');
        status.id = 'note-editor-status';
        status.className = 'modal-hint note-editor-status';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');

        var confirmRow = document.createElement('div');
        confirmRow.id = 'note-editor-confirm';
        confirmRow.className = 'note-editor-confirm hidden';
        confirmRow.setAttribute('role', 'group');
        confirmRow.setAttribute('aria-labelledby', 'note-editor-confirm-title');
        var confirmTitle = document.createElement('h3');
        confirmTitle.id = 'note-editor-confirm-title';
        confirmTitle.textContent = TD.t('editor.discardTitle');
        var confirmHint = document.createElement('p');
        confirmHint.className = 'modal-hint';
        confirmHint.textContent = TD.t('editor.discardHint');
        var confirmActions = document.createElement('div');
        confirmActions.className = 'modal-actions';
        var keepButton = document.createElement('button');
        keepButton.id = 'note-editor-keep';
        keepButton.type = 'button';
        keepButton.textContent = TD.t('editor.keepEditing');
        var discardButton = document.createElement('button');
        discardButton.id = 'note-editor-discard';
        discardButton.type = 'button';
        discardButton.className = 'danger-button';
        discardButton.textContent = TD.t('editor.discard');
        confirmActions.appendChild(keepButton);
        confirmActions.appendChild(discardButton);
        confirmRow.appendChild(confirmTitle);
        confirmRow.appendChild(confirmHint);
        confirmRow.appendChild(confirmActions);

        var actions = document.createElement('div');
        actions.className = 'modal-actions note-editor-actions';
        var saveButton = document.createElement('button');
        saveButton.id = 'note-editor-save';
        saveButton.type = 'button';
        saveButton.textContent = TD.t('editor.save');
        var cancelButton = document.createElement('button');
        cancelButton.id = 'note-editor-cancel';
        cancelButton.type = 'button';
        cancelButton.textContent = TD.t('editor.cancel');
        actions.appendChild(saveButton);
        actions.appendChild(cancelButton);

        box.appendChild(title);
        box.appendChild(pathLabel);
        box.appendChild(hint);
        box.appendChild(textLabel);
        box.appendChild(messageLabel);
        box.appendChild(status);
        box.appendChild(confirmRow);
        box.appendChild(actions);
        overlay.appendChild(box);
        document.body.appendChild(overlay);
        document.body.classList.add('note-editor-open');

        var session = {
            elements: { textarea: textarea },
            controller: null
        };
        active = session;

        function dirty() {
            return textarea.value !== originalText || messageInput.value !== originalMessage;
        }

        function syncState() {
            textarea.disabled = saving || confirmVisible;
            messageInput.disabled = saving || confirmVisible;
            cancelButton.disabled = saving || confirmVisible;
            saveButton.disabled = saving || confirmVisible || saveBlocked ||
                textarea.value === originalText || !messageInput.value.trim();
            confirmRow.classList.toggle('hidden', !confirmVisible);
        }

        function showError(err) {
            status.className = 'modal-hint note-editor-status error-text';
            status.textContent = err && err.message ? err.message : String(err);
        }

        function clearStatus() {
            status.className = 'modal-hint note-editor-status';
            status.textContent = '';
        }

        function setConfirmVisible(visible, restoreFocus) {
            confirmVisible = visible;
            syncState();
            if (visible) {
                keepButton.focus();
            } else if (restoreFocus) {
                textarea.focus();
            }
        }

        function close() {
            document.removeEventListener('keydown', onKeydown, true);
            window.removeEventListener('beforeunload', onBeforeUnload);
            overlay.removeEventListener('click', onBackdropClick);
            overlay.remove();
            document.body.classList.remove('note-editor-open');
            if (active === session) {
                active = null;
            }
            if (returnFocus && typeof returnFocus.focus === 'function') {
                returnFocus.focus();
            }
        }

        function requestClose() {
            if (saving) {
                return false;
            }
            if (confirmVisible) {
                setConfirmVisible(false, true);
                return false;
            }
            if (dirty()) {
                setConfirmVisible(true, false);
                return false;
            }
            close();
            return true;
        }

        function focusableElements() {
            return Array.from(box.querySelectorAll('button, input, textarea')).filter(function (element) {
                return !element.disabled && !element.closest('.hidden');
            });
        }

        function stopKeydown(ev) {
            ev.preventDefault();
            // Other application shortcuts also listen on document itself. Plain
            // stopPropagation() would not stop those same-node listeners.
            if (typeof ev.stopImmediatePropagation === 'function') {
                ev.stopImmediatePropagation();
            } else {
                ev.stopPropagation();
            }
        }

        function onKeydown(ev) {
            var key = String(ev.key || '');
            if ((ev.metaKey || ev.ctrlKey) && key.toLowerCase() === 'k') {
                // Do not open the global search behind this modal.
                stopKeydown(ev);
                return;
            }
            if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && !ev.shiftKey && key.toLowerCase() === 's') {
                stopKeydown(ev);
                if (!ev.repeat && !confirmVisible) {
                    save();
                }
                return;
            }
            if (key === 'Escape') {
                stopKeydown(ev);
                requestClose();
                return;
            }
            if (key !== 'Tab') {
                return;
            }
            var items = focusableElements();
            if (!items.length) {
                stopKeydown(ev);
                return;
            }
            var first = items[0];
            var last = items[items.length - 1];
            var current = items.indexOf(document.activeElement);
            if (ev.shiftKey && (current <= 0)) {
                stopKeydown(ev);
                last.focus();
            } else if (!ev.shiftKey && (current === -1 || current === items.length - 1)) {
                stopKeydown(ev);
                first.focus();
            }
        }

        function onBeforeUnload(ev) {
            if (!dirty()) {
                return undefined;
            }
            ev.preventDefault();
            ev.returnValue = '';
            return '';
        }

        function onBackdropClick(ev) {
            if (ev.target === overlay) {
                requestClose();
            }
        }

        async function save() {
            if (saving) {
                return false;
            }
            if (saveBlocked || textarea.value === originalText || !messageInput.value.trim()) {
                syncState();
                return false;
            }
            if (TD.sources.get() !== source) {
                showError(new Error(TD.t('err.sourceChanged')));
                return false;
            }
            var draftText = textarea.value;
            var draftMessage = messageInput.value.trim();
            saving = true;
            clearStatus();
            status.textContent = TD.t('editor.saving');
            syncState();
            var result;
            try {
                result = await source.writeText(path, draftText, {
                    expectedSha: expectedSha,
                    message: draftMessage
                });
                if (!result || typeof result.sha !== 'string' || !result.sha ||
                    typeof result.commitSha !== 'string' || !result.commitSha) {
                    var responseError = new Error(TD.t('err.writeResponse'));
                    responseError.code = 'write-response';
                    responseError.mayHaveSaved = true;
                    throw responseError;
                }
            } catch (err) {
                saving = false;
                if (err && err.mayHaveSaved) {
                    // An ambiguous outcome must not be retried blindly: the first
                    // request may already have created a commit on the remote.
                    saveBlocked = true;
                }
                showError(err);
                syncState();
                return false;
            }

            // The commit is already durable. Keep the modal locked while the
            // confirmed text and SHA are applied and the derived views refresh.
            originalText = draftText;
            originalMessage = draftMessage;
            expectedSha = String(result.sha);
            status.textContent = TD.t('note.loading', { path: path });
            syncState();
            var shortSha = String(result.commitSha).slice(0, 7);
            var refreshFailed = false;
            var refreshError = null;
            try {
                if (typeof settings.onSaved === 'function') {
                    await settings.onSaved(result, draftText);
                }
            } catch (err) {
                refreshFailed = true;
                refreshError = err;
            }
            saving = false;
            close();
            if (refreshFailed) {
                // Never present a refresh failure as a failed save or invite
                // the user to create a duplicate commit.
                TD.ui.toast(TD.t('editor.savedRefreshError', {
                    sha: shortSha,
                    message: refreshError && refreshError.message ? refreshError.message : String(refreshError)
                }), 'error');
            } else {
                TD.ui.toast(TD.t('editor.saved', { sha: shortSha }));
            }
            return true;
        }

        textarea.addEventListener('input', function () {
            if (!saveBlocked) {
                clearStatus();
            }
            syncState();
        });
        messageInput.addEventListener('input', function () {
            if (!saveBlocked) {
                clearStatus();
            }
            syncState();
        });
        saveButton.addEventListener('click', save);
        cancelButton.addEventListener('click', requestClose);
        keepButton.addEventListener('click', function () { setConfirmVisible(false, true); });
        discardButton.addEventListener('click', close);
        overlay.addEventListener('click', onBackdropClick);
        document.addEventListener('keydown', onKeydown, true);
        window.addEventListener('beforeunload', onBeforeUnload);

        session.controller = { save: save, cancel: requestClose };
        syncState();
        textarea.focus();
        if (typeof textarea.setSelectionRange === 'function') {
            textarea.setSelectionRange(0, 0);
        }
        return session.controller;
    }

    return {
        open: open,
        isOpen: function () { return Boolean(active); }
    };
})();
