// Custom dropdowns for settings selects. The native select stays in the DOM as
// the value holder and change-event source, while the visible button and menu
// provide the same appearance and exclusive behaviour as context menus.
window.TD = window.TD || {};

TD.customSelect = (function () {
    var instances = [];
    var initialised = false;

    function syncExpanded(instance) {
        var expanded = !instance.menu.classList.contains('hidden');
        instance.button.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    }

    function close(instance, returnFocus) {
        instance.menu.classList.add('hidden');
        instance.menu.classList.remove('open-upward');
        syncExpanded(instance);
        if (returnFocus) {
            instance.button.focus();
        }
    }

    function closeAll() {
        instances.forEach(function (instance) {
            close(instance, false);
        });
    }

    function optionElements(instance) {
        return Array.from(instance.menu.querySelectorAll('.custom-select-option'));
    }

    function enabledOptions(instance) {
        return optionElements(instance).filter(function (item) {
            return !item.disabled;
        });
    }

    function focusItem(items, index) {
        if (!items.length) {
            return;
        }
        var next = Math.max(0, Math.min(items.length - 1, index));
        items.forEach(function (item, itemIndex) {
            item.tabIndex = itemIndex === next ? 0 : -1;
        });
        items[next].focus();
    }

    function focusOption(instance, index) {
        var items = enabledOptions(instance);
        var target = items.find(function (item) {
            return Number(item.dataset.index) === index;
        }) || items[0];
        if (target) {
            focusItem(items, items.indexOf(target));
        }
    }

    function syncSelection(instance) {
        var selectedIndex = instance.select.selectedIndex;
        var selectedOption = instance.select.options[selectedIndex];
        instance.value.textContent = selectedOption ? selectedOption.textContent : '';
        optionElements(instance).forEach(function (item) {
            var selected = Number(item.dataset.index) === selectedIndex;
            item.classList.toggle('selected', selected);
            item.setAttribute('aria-selected', selected ? 'true' : 'false');
            item.querySelector('.custom-select-option-check').textContent = selected ? '✓' : '';
        });
    }

    function refresh(instance) {
        instance.menu.innerHTML = '';
        Array.from(instance.select.options).forEach(function (option, index) {
            var item = document.createElement('button');
            item.type = 'button';
            item.className = 'custom-select-option';
            item.dataset.index = String(index);
            item.disabled = option.disabled;
            item.tabIndex = -1;
            item.setAttribute('role', 'option');
            var label = document.createElement('span');
            label.className = 'custom-select-option-label';
            label.textContent = option.textContent;
            var check = document.createElement('span');
            check.className = 'custom-select-option-check';
            item.appendChild(label);
            item.appendChild(check);
            item.addEventListener('click', function (ev) {
                ev.preventDefault();
                ev.stopPropagation();
                choose(instance, index);
            });
            instance.menu.appendChild(item);
        });
        syncSelection(instance);
        syncExpanded(instance);
    }

    function choose(instance, index) {
        var option = instance.select.options[index];
        if (!option || option.disabled) {
            return;
        }
        instance.select.selectedIndex = index;
        syncSelection(instance);
        close(instance, false);
        instance.button.focus();
        instance.select.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function positionMenu(instance) {
        instance.menu.classList.remove('open-upward');
        var container = instance.wrapper.closest('.settings-content') || instance.wrapper.closest('.modal-box');
        if (!container || !window.innerHeight) {
            return;
        }
        var buttonRect = instance.button.getBoundingClientRect();
        var containerRect = container.getBoundingClientRect();
        var desiredHeight = Math.min(instance.menu.scrollHeight, window.innerHeight * 0.5);
        var spaceBelow = containerRect.bottom - buttonRect.bottom;
        var spaceAbove = buttonRect.top - containerRect.top;
        if (spaceBelow < desiredHeight + 8 && spaceAbove > spaceBelow) {
            instance.menu.classList.add('open-upward');
        }
    }

    function toggle(instance, focusIndex) {
        refresh(instance);
        var opening = TD.ui.toggleContextMenu(instance.menu);
        if (opening) {
            positionMenu(instance);
            if (focusIndex !== undefined && focusIndex !== null) {
                focusOption(instance, focusIndex);
            }
        } else {
            close(instance, false);
        }
        syncExpanded(instance);
        return opening;
    }

    function enhance(select) {
        if (!select || !select.parentNode || select._customSelect) {
            return select ? select._customSelect : null;
        }
        var wrapper = document.createElement('div');
        wrapper.className = 'custom-select';
        select.parentNode.insertBefore(wrapper, select);
        wrapper.appendChild(select);
        select.classList.add('custom-select-native');
        select.setAttribute('aria-hidden', 'true');
        select.tabIndex = -1;

        var button = document.createElement('button');
        button.type = 'button';
        button.id = select.id + '-button';
        button.className = 'custom-select-button';
        button.setAttribute('aria-haspopup', 'listbox');
        button.setAttribute('aria-expanded', 'false');
        var value = document.createElement('span');
        value.id = select.id + '-value';
        value.className = 'custom-select-value';
        var chevron = document.createElement('span');
        chevron.className = 'custom-select-chevron ic';
        chevron.setAttribute('aria-hidden', 'true');
        chevron.innerHTML = TD.icons.chevron;
        button.appendChild(value);
        button.appendChild(chevron);

        var menu = document.createElement('div');
        menu.id = select.id + '-menu';
        menu.className = 'custom-select-menu context-menu hidden';
        menu.setAttribute('role', 'listbox');
        button.setAttribute('aria-controls', menu.id);
        var labelIds = select.getAttribute('aria-labelledby');
        button.setAttribute('aria-labelledby', ((labelIds ? labelIds + ' ' : '') + value.id).trim());
        menu.setAttribute('aria-labelledby', labelIds || value.id);
        wrapper.appendChild(button);
        wrapper.appendChild(menu);

        var instance = {
            select: select,
            wrapper: wrapper,
            button: button,
            value: value,
            menu: menu
        };
        select._customSelect = instance;
        instances.push(instance);

        select.addEventListener('change', function () {
            syncSelection(instance);
        });
        button.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            toggle(instance);
        });
        button.addEventListener('keydown', function (ev) {
            if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
                ev.preventDefault();
                ev.stopPropagation();
                var index = Math.max(0, select.selectedIndex);
                if (menu.classList.contains('hidden')) {
                    toggle(instance, index);
                } else {
                    focusOption(instance, index);
                }
            } else if (ev.key === 'Escape' && !menu.classList.contains('hidden')) {
                ev.preventDefault();
                ev.stopPropagation();
                close(instance, true);
            }
        });
        menu.addEventListener('click', function (ev) {
            ev.stopPropagation();
        });
        menu.addEventListener('keydown', function (ev) {
            var items = enabledOptions(instance);
            var current = items.indexOf(document.activeElement);
            if (ev.key === 'Escape') {
                ev.preventDefault();
                ev.stopPropagation();
                close(instance, true);
                return;
            }
            var next = null;
            if (ev.key === 'ArrowDown') {
                next = Math.min(items.length - 1, current + 1);
            } else if (ev.key === 'ArrowUp') {
                next = Math.max(0, current - 1);
            } else if (ev.key === 'Home') {
                next = 0;
            } else if (ev.key === 'End') {
                next = items.length - 1;
            }
            if (next !== null && next >= 0) {
                ev.preventDefault();
                ev.stopPropagation();
                focusItem(items, next);
            }
        });
        wrapper.addEventListener('focusout', function (ev) {
            if (!ev.relatedTarget || !wrapper.contains(ev.relatedTarget)) {
                close(instance, false);
            }
        });
        refresh(instance);
        return instance;
    }

    function refreshAll() {
        instances.forEach(function (instance) {
            close(instance, false);
            refresh(instance);
        });
    }

    function init() {
        if (!initialised) {
            initialised = true;
            document.querySelectorAll('select[data-custom-select]').forEach(function (select) {
                enhance(select);
            });
            document.addEventListener('click', function () {
                closeAll();
            });
            window.addEventListener('resize', function () {
                closeAll();
            });
        }
        refreshAll();
    }

    return { init: init, refreshAll: refreshAll, closeAll: closeAll };
})();
