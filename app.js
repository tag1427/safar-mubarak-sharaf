/**
 * SAFAR MUBARAK SHARAF
 * Sharaf Allocation Management System
 *
 * Uses IndexedDB for persistent local storage
 * ExcelJS for Excel import/export with styling
 * Supports multiple events for year-round use
 */

// ============================================================
//  DATABASE MODULE — IndexedDB Wrapper
// ============================================================
const DB = (() => {
    let memoryDB = {
        events: [],
        sharaf: [],
        khidmatguzaar: [],
        allocations: []
    };

    // Helper to generate IDs
    function generateId(storeName) {
        const arr = memoryDB[storeName];
        if (arr.length === 0) return 1;
        return Math.max(...arr.map(x => x.id || 0)) + 1;
    }

    async function saveToServer() {
        try {
            const res = await fetch('/api/data', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(memoryDB)
            });
            if (res.status === 401) {
                showAuthOverlay('Session expired. Please sign in again.');
                return false;
            }
            if (!res.ok) {
                notify("Warning: Failed to save data to the server.", "error");
                return false;
            }
            return true;
        } catch (e) {
            console.error("Failed to save to server", e);
            notify("Warning: Failed to save to server database. Ensure server is running.", "error");
            return false;
        }
    }

    function isEmpty(db) {
        return db.events.length === 0 && db.sharaf.length === 0 && 
               db.khidmatguzaar.length === 0 && db.allocations.length === 0;
    }

    // Legacy IndexedDB reader for migration
    function readFromIndexedDB() {
        return new Promise((resolve) => {
            const request = indexedDB.open('SafarMubarakSharafDB', 2);
            request.onerror = () => resolve({ events:[], sharaf:[], khidmatguzaar:[], allocations:[] });
            request.onupgradeneeded = (e) => {
                e.target.transaction.abort();
                resolve({ events:[], sharaf:[], khidmatguzaar:[], allocations:[] });
            };
            request.onsuccess = (event) => {
                const db = event.target.result;
                const stores = ['events', 'sharaf', 'khidmatguzaar', 'allocations'];
                const data = { events:[], sharaf:[], khidmatguzaar:[], allocations:[] };
                const existingStores = Array.from(db.objectStoreNames);
                const storesToRead = stores.filter(s => existingStores.includes(s));
                
                if (storesToRead.length === 0) {
                    resolve(data);
                    return;
                }

                let completed = 0;
                storesToRead.forEach(storeName => {
                    try {
                        const tx = db.transaction(storeName, 'readonly');
                        const store = tx.objectStore(storeName);
                        const req = store.getAll();
                        req.onsuccess = () => {
                            data[storeName] = req.result || [];
                            completed++;
                            if (completed === storesToRead.length) resolve(data);
                        };
                        req.onerror = () => {
                            completed++;
                            if (completed === storesToRead.length) resolve(data);
                        };
                    } catch (e) {
                        completed++;
                        if (completed === storesToRead.length) resolve(data);
                    }
                });
            };
        });
    }

    async function open() {
        let fetchedOk = false;
        try {
            const res = await fetch('/api/data', { credentials: 'same-origin' });
            if (res.status === 401) {
                return false;
            }
            if (res.ok) {
                memoryDB = await res.json();
                fetchedOk = true;
            }
        } catch (e) {
            console.error("Could not fetch data from server, is it running?", e);
        }

        // MIGRATION CHECK: If memoryDB is empty on localhost, check IndexedDB
        const isLocalhost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
        if (fetchedOk && isEmpty(memoryDB) && isLocalhost) {
            const idbData = await readFromIndexedDB();
            if (!isEmpty(idbData)) {
                memoryDB = idbData;
                await saveToServer();
                notify("Successfully migrated your existing data to the local file system!", "success");
            }
        }
        return fetchedOk;
    }

    async function getAll(storeName) {
        return [...(memoryDB[storeName] || [])];
    }

    async function add(storeName, data) {
        if (!memoryDB[storeName]) memoryDB[storeName] = [];
        if (!data.id) data.id = generateId(storeName);
        memoryDB[storeName].push(data);
        await saveToServer();
        return data.id;
    }

    async function addMany(storeName, items) {
        if (!memoryDB[storeName]) memoryDB[storeName] = [];
        let addedCount = 0;
        for (const item of items) {
            if (!item.id) item.id = generateId(storeName);
            memoryDB[storeName].push(item);
            addedCount++;
        }
        await saveToServer();
        return addedCount;
    }

    async function remove(storeName, id) {
        if (!memoryDB[storeName]) return;
        memoryDB[storeName] = memoryDB[storeName].filter(x => x.id !== id);
        await saveToServer();
    }

    async function clearStore(storeName) {
        memoryDB[storeName] = [];
        await saveToServer();
    }

    async function update(storeName, data) {
        if (!memoryDB[storeName]) return;
        const arr = memoryDB[storeName];
        const idx = arr.findIndex(x => x.id === data.id);
        if (idx !== -1) {
            arr[idx] = data;
            await saveToServer();
        }
    }

    return { open, getAll, add, addMany, remove, update, clearStore };
})();


// ============================================================
//  NOTIFICATION MODULE
// ============================================================
function notify(message, type = 'success') {
    const container = document.getElementById('notification-container');
    const el = document.createElement('div');
    el.className = `notification ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3200);
}


// ============================================================
//  CONFIRMATION MODAL
// ============================================================
function confirmAction(title, message) {
    return new Promise((resolve) => {
        const modal = document.getElementById('confirmModal');
        document.getElementById('modalTitle').textContent = title;
        document.getElementById('modalMessage').textContent = message;
        modal.classList.add('open');

        const confirm = document.getElementById('modalConfirmBtn');
        const cancel = document.getElementById('modalCancelBtn');

        function cleanup() {
            modal.classList.remove('open');
            confirm.removeEventListener('click', onConfirm);
            cancel.removeEventListener('click', onCancel);
            modal.removeEventListener('click', onOverlay);
        }

        function onConfirm() { cleanup(); resolve(true); }
        function onCancel() { cleanup(); resolve(false); }
        function onOverlay(e) { if (e.target === modal) { cleanup(); resolve(false); } }

        confirm.addEventListener('click', onConfirm);
        cancel.addEventListener('click', onCancel);
        modal.addEventListener('click', onOverlay);
    });
}


// ============================================================
//  APPLICATION STATE
// ============================================================
const state = {
    events: [],
    currentEventId: 'all',
    khidmatguzaar: [],
    sharaf: [],
    allAllocations: [],
    allocations: [],
    selectedKhidmatguzaarIds: new Set(),
    allocatedKhidmatguzaarIds: new Set(),
    bulkSelectedKG: new Set(),
    bulkSelectedSharaf: new Set(),
    bulkSelectedAlloc: new Set(),
    // Filters
    filterCategory: '',
    filterGender: '',
    filterAge: '',
    // Allocation tab KG filters
    allocFilterCategory: '',
    allocFilterGender: '',
    allocFilterAge: ''
};


// ============================================================
//  EVENT HELPERS
// ============================================================

function getCurrentEventName() {
    if (state.currentEventId === 'all') return 'All Events';
    const ev = state.events.find(e => e.id === state.currentEventId);
    return ev ? ev.name : 'Unknown';
}

function filterAllocationsByEvent() {
    if (state.currentEventId === 'all') {
        state.allocations = state.allAllocations;
    } else {
        state.allocations = state.allAllocations.filter(a => a.eventId === state.currentEventId);
    }
}

function saveCurrentEvent() {
    localStorage.setItem('sms_currentEventId', JSON.stringify(state.currentEventId));
}

function loadCurrentEvent() {
    try {
        const saved = localStorage.getItem('sms_currentEventId');
        if (saved) state.currentEventId = JSON.parse(saved);
    } catch (e) { /* ignore */ }
}


// ============================================================
//  RENDER: EVENTS
// ============================================================

function renderEventSelect() {
    const select = document.getElementById('eventSelect');
    select.innerHTML = '<option value="all">\u2014 All Events \u2014</option>' +
        state.events.map(ev => `<option value="${ev.id}">${escapeHtml(ev.name)}</option>`).join('');
    select.value = state.currentEventId;
}

function updateEventUI() {
    const isSpecific = state.currentEventId !== 'all';
    const warning = document.getElementById('noEventWarning');
    const formCard = document.getElementById('allocationFormCard');
    const blankCard = document.getElementById('blankLabelCard');

    warning.classList.toggle('show', !isSpecific);
    formCard.style.display = isSpecific ? '' : 'none';
    if (blankCard) blankCard.style.display = isSpecific ? '' : 'none';

    const name = isSpecific ? getCurrentEventName() : '';
    document.getElementById('allocEventBadge').textContent = name;
    document.getElementById('historyEventBadge').textContent =
        state.currentEventId === 'all' ? 'All Events' : name;

    document.getElementById('deleteEventBtn').disabled = !isSpecific;
    document.getElementById('editEventBtn').disabled = !isSpecific;
}


// ============================================================
//  FILTER HELPERS
// ============================================================

function getFilteredKhidmatguzaar(searchText) {
    const lowerSearch = (searchText || '').toLowerCase();
    return state.khidmatguzaar.filter(k => {
        // Search filter
        if (lowerSearch) {
            const matchesSearch = k.name.toLowerCase().includes(lowerSearch) ||
                (k.its && k.its.toLowerCase().includes(lowerSearch)) ||
                (k.arabicName && k.arabicName.includes(lowerSearch)) ||
                (k.category && k.category.toLowerCase().includes(lowerSearch));
            if (!matchesSearch) return false;
        }
        // Category filter
        if (state.filterCategory && (k.category || '') !== state.filterCategory) return false;
        // Gender filter
        if (state.filterGender && (k.gender || '') !== state.filterGender) return false;
        // Age filter
        if (state.filterAge) {
            const age = parseInt(k.age) || 0;
            if (state.filterAge === '0-20' && (age < 1 || age > 20)) return false;
            if (state.filterAge === '21-40' && (age < 21 || age > 40)) return false;
            if (state.filterAge === '41-60' && (age < 41 || age > 60)) return false;
            if (state.filterAge === '61+' && age < 61) return false;
        }
        return true;
    });
}

function populateFilterDropdowns() {
    const categories = [...new Set(state.khidmatguzaar.map(k => k.category).filter(Boolean))].sort();
    const genders = [...new Set(state.khidmatguzaar.map(k => k.gender).filter(Boolean))].sort();

    const catOptions = '<option value="">All</option>' +
        categories.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    const genOptions = '<option value="">All</option>' +
        genders.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(g === 'M' ? 'Male' : g === 'F' ? 'Female' : g)}</option>`).join('');
    const ageOptions = '<option value="">All</option>' +
        '<option value="0-20">0 \u2013 20</option>' +
        '<option value="21-40">21 \u2013 40</option>' +
        '<option value="41-60">41 \u2013 60</option>' +
        '<option value="61+">61+</option>';

    // Master tab filters
    const catSelect = document.getElementById('filterCategory');
    const genSelect = document.getElementById('filterGender');
    const ageSelect = document.getElementById('filterAge');
    const catVal = catSelect.value;
    const genVal = genSelect.value;
    const ageVal = ageSelect.value;
    catSelect.innerHTML = catOptions;
    genSelect.innerHTML = genOptions;
    ageSelect.innerHTML = ageOptions;
    catSelect.value = catVal;
    genSelect.value = genVal;
    ageSelect.value = ageVal;

    // Allocation tab filters
    const aCatSelect = document.getElementById('allocFilterCategory');
    const aGenSelect = document.getElementById('allocFilterGender');
    const aAgeSelect = document.getElementById('allocFilterAge');
    if (aCatSelect) {
        const aCatVal = aCatSelect.value;
        const aGenVal = aGenSelect.value;
        const aAgeVal = aAgeSelect.value;
        aCatSelect.innerHTML = catOptions;
        aGenSelect.innerHTML = genOptions;
        aAgeSelect.innerHTML = ageOptions;
        aCatSelect.value = aCatVal;
        aGenSelect.value = aGenVal;
        aAgeSelect.value = aAgeVal;
    }
}

function applyKGFilters() {
    state.filterCategory = document.getElementById('filterCategory').value;
    state.filterGender = document.getElementById('filterGender').value;
    state.filterAge = document.getElementById('filterAge').value;
    renderKhidmatguzaarList(document.getElementById('searchKhidmatguzaar').value);
}

function clearKGFilters() {
    state.filterCategory = '';
    state.filterGender = '';
    state.filterAge = '';
    document.getElementById('filterCategory').value = '';
    document.getElementById('filterGender').value = '';
    document.getElementById('filterAge').value = '';
    renderKhidmatguzaarList(document.getElementById('searchKhidmatguzaar').value);
}

// Allocation tab KG filters
function getDropdownFilteredKG(searchText) {
    const lowerSearch = (searchText || '').toLowerCase();
    return state.khidmatguzaar.filter(k => {
        if (lowerSearch) {
            const matchesSearch = k.name.toLowerCase().includes(lowerSearch) ||
                (k.its && k.its.toLowerCase().includes(lowerSearch));
            if (!matchesSearch) return false;
        }
        if (state.allocFilterCategory && (k.category || '') !== state.allocFilterCategory) return false;
        if (state.allocFilterGender && (k.gender || '') !== state.allocFilterGender) return false;
        if (state.allocFilterAge) {
            const age = parseInt(k.age) || 0;
            if (state.allocFilterAge === '0-20' && (age < 1 || age > 20)) return false;
            if (state.allocFilterAge === '21-40' && (age < 21 || age > 40)) return false;
            if (state.allocFilterAge === '41-60' && (age < 41 || age > 60)) return false;
            if (state.allocFilterAge === '61+' && age < 61) return false;
        }
        return true;
    });
}

function applyAllocKGFilters() {
    state.allocFilterCategory = document.getElementById('allocFilterCategory').value;
    state.allocFilterGender = document.getElementById('allocFilterGender').value;
    state.allocFilterAge = document.getElementById('allocFilterAge').value;
    renderDropdownOptions(document.getElementById('dropdownSearch').value);
}

function clearAllocKGFilters() {
    state.allocFilterCategory = '';
    state.allocFilterGender = '';
    state.allocFilterAge = '';
    document.getElementById('allocFilterCategory').value = '';
    document.getElementById('allocFilterGender').value = '';
    document.getElementById('allocFilterAge').value = '';
    renderDropdownOptions(document.getElementById('dropdownSearch').value);
}


// ============================================================
//  RENDER FUNCTIONS
// ============================================================

function updateStats() {
    const total = state.khidmatguzaar.length;
    const allocated = state.allocatedKhidmatguzaarIds.size;
    
    // Overall allocated (across all events)
    const overallAllocatedIds = new Set(state.allAllocations.map(a => a.khidmatguzaarId));
    
    document.getElementById('totalKhidmatguzaar').textContent = total;
    document.getElementById('allocatedCount').textContent = allocated;
    document.getElementById('pendingCount').textContent = total - allocated;
    
    const overallEl = document.getElementById('overallAllocatedCount');
    if (overallEl) overallEl.textContent = overallAllocatedIds.size;
}

function computeAllocatedIds() {
    state.allocatedKhidmatguzaarIds = new Set(state.allocations.map(a => a.khidmatguzaarId));
}

function renderKhidmatguzaarList(filter = '') {
    const container = document.getElementById('khidmatguzaarList');
    const filtered = getFilteredKhidmatguzaar(filter);

    if (filtered.length === 0) {
        container.innerHTML = `<div class="empty-state">${filter || state.filterCategory || state.filterGender || state.filterAge ? 'No matches found.' : 'No khidmatguzaar added yet. Add manually or upload Excel.'}</div>`;
        updateBulkKGUI();
        return;
    }

    container.innerHTML = filtered.map(k => {
        const isAllocated = state.allocatedKhidmatguzaarIds.has(k.id);
        const checked = state.bulkSelectedKG.has(k.id) ? 'checked' : '';
        // Build sub-info line
        const subParts = [];
        if (k.its) subParts.push(`ITS: ${escapeHtml(k.its)}`);
        if (k.category) subParts.push(escapeHtml(k.category));
        if (k.gender) subParts.push(k.gender === 'M' ? 'Male' : k.gender === 'F' ? 'Female' : escapeHtml(k.gender));
        if (k.age) subParts.push(`Age: ${escapeHtml(String(k.age))}`);
        const subLine = subParts.join(' · ');

        return `
            <div class="list-item ${isAllocated ? 'allocated' : ''}">
                <div class="list-item-main">
                    <input type="checkbox" class="list-item-checkbox" ${checked} aria-label="Select ${escapeHtml(k.name)}" onchange="toggleBulkKG(${k.id}, this.checked)">
                    <div class="list-item-info">
                        <span class="list-item-name${arabicClass(k.name)}" dir="auto">${escapeHtml(k.name)}</span>
                        ${subLine ? `<span class="list-item-sub">${subLine}</span>` : ''}
                    </div>
                </div>
                <div class="list-item-actions">
                    <span class="list-item-badge ${isAllocated ? 'badge-allocated' : 'badge-pending'}">
                        ${isAllocated ? 'Allocated' : 'Pending'}
                    </span>
                    <button type="button" class="btn btn-sm btn-outline" title="History" onclick="toggleKGHistory(${k.id})">📜 History</button>
                    <button type="button" class="btn btn-icon-only" title="Delete" aria-label="Delete ${escapeHtml(k.name)}" onclick="deleteKhidmatguzaar(${k.id})">🗑️</button>
                </div>
            </div>
            <div id="history-panel-${k.id}" class="history-panel" style="display: none;"></div>
        `;
    }).join('');
    updateBulkKGUI();
}

function renderSharafList() {
    const container = document.getElementById('sharafList');

    if (state.sharaf.length === 0) {
        container.innerHTML = '<div class="empty-state">No sharaf added yet. Add manually or upload Excel.</div>';
        updateBulkSharafUI();
        return;
    }

    container.innerHTML = state.sharaf.map(s => {
        const checked = state.bulkSelectedSharaf.has(s.id) ? 'checked' : '';
        return `
        <div class="list-item sharaf-list-item">
            <div class="list-item-main">
                <input type="checkbox" class="list-item-checkbox" ${checked} aria-label="Select ${escapeHtml(s.name)}" onchange="toggleBulkSharaf(${s.id}, this.checked)">
                <div class="list-item-info">
                    <span class="list-item-name sharaf-title" dir="auto">${escapeHtml(s.name)}</span>
                    ${s.description ? `<span class="list-item-sub${arabicClass(s.description)}" dir="auto">${escapeHtml(s.description)}</span>` : ''}
                </div>
            </div>
            <div class="list-item-actions">
                <button type="button" class="btn btn-icon-only" title="Edit" aria-label="Edit ${escapeHtml(s.name)}" onclick="editSharaf(${s.id})">✏️</button>
                <button type="button" class="btn btn-icon-only" title="Delete" aria-label="Delete ${escapeHtml(s.name)}" onclick="deleteSharaf(${s.id})">🗑️</button>
            </div>
        </div>
    `;
    }).join('');
    updateBulkSharafUI();
}

function renderSharafSelect() {
    const select = document.getElementById('sharafSelect');
    const currentValue = select.value;
    const options = '<option value="">-- Select Sharaf --</option>' +
        state.sharaf.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');
    select.innerHTML = options;
    select.value = currentValue;

    // Also populate blank label sharaf select
    const blankSelect = document.getElementById('blankSharafSelect');
    if (blankSelect) {
        const blankVal = blankSelect.value;
        blankSelect.innerHTML = options;
        blankSelect.value = blankVal;
    }
}

function renderDropdownOptions(filter = '') {
    const container = document.getElementById('dropdownOptions');
    const filtered = getDropdownFilteredKG(filter);

    if (filtered.length === 0) {
        container.innerHTML = '<div class="empty-state" style="padding:16px">No matches found.</div>';
        return;
    }

    container.innerHTML = filtered.map(k => {
        const checked = state.selectedKhidmatguzaarIds.has(k.id) ? 'checked' : '';
        const subParts = [];
        if (k.its) subParts.push(`ITS: ${escapeHtml(k.its)}`);
        if (k.category) subParts.push(escapeHtml(k.category));
        if (k.gender) subParts.push(k.gender === 'M' ? 'M' : k.gender === 'F' ? 'F' : escapeHtml(k.gender));
        return `
            <label class="dropdown-option">
                <input type="checkbox" value="${k.id}" ${checked} onchange="toggleKhidmatguzaarSelection(${k.id}, this.checked)">
                <span class="option-text">
                    <span class="option-name${arabicClass(k.name)}" dir="auto">${escapeHtml(k.name)}</span>
                    ${subParts.length ? `<span class="option-its">${subParts.join(' \u00b7 ')}</span>` : ''}
                </span>
            </label>
        `;
    }).join('');
}

function renderSelectedChips() {
    const container = document.getElementById('selectedChips');
    const trigger = document.getElementById('selectTrigger');
    const histBtn = document.getElementById('allocHistoryToggleBtn');
    const histPanel = document.getElementById('alloc-history-panel');

    if (state.selectedKhidmatguzaarIds.size === 0) {
        container.innerHTML = '';
        trigger.innerHTML = '<span class="placeholder">Click to select Khidmatguzaar...</span><span class="arrow">\u25bc</span>';
        if (histBtn) histBtn.style.display = 'none';
        if (histPanel) histPanel.style.display = 'none';
        return;
    }

    if (histBtn) histBtn.style.display = 'inline-block';
    
    // If the history panel is currently open, we should refresh it
    if (histPanel && histPanel.style.display === 'block') {
        toggleSelectedKGHistory(true); // pass true to just refresh without toggling off
    }

    trigger.innerHTML = `<span class="count">${state.selectedKhidmatguzaarIds.size} selected</span><span class="arrow">\u25bc</span>`;

    const selected = state.khidmatguzaar.filter(k => state.selectedKhidmatguzaarIds.has(k.id));
    container.innerHTML = selected.map(k => `
        <span class="chip">
            <span class="chip-label${arabicClass(k.name)}" dir="auto">${escapeHtml(k.name)}</span>
            <button type="button" class="chip-remove" aria-label="Remove ${escapeHtml(k.name)}" onclick="toggleKhidmatguzaarSelection(${k.id}, false)">\u00d7</button>
        </span>
    `).join('');
}

function renderAllocationTable(filter = '') {
    const tbody = document.getElementById('allocationTableBody');
    const lowerFilter = filter.toLowerCase();

    const filtered = state.allocations.filter(a =>
        a.khidmatguzaarName.toLowerCase().includes(lowerFilter) ||
        a.sharafName.toLowerCase().includes(lowerFilter) ||
        (a.notes && a.notes.toLowerCase().includes(lowerFilter)) ||
        (a.khidmatguzaarITS && a.khidmatguzaarITS.toLowerCase().includes(lowerFilter))
    );

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" class="empty-state">${filter ? 'No matches.' : 'No allocations yet.'}</td></tr>`;
        updateBulkAllocUI();
        return;
    }

    const sorted = [...filtered].reverse();

    tbody.innerHTML = sorted.map((a, i) => {
        const checked = state.bulkSelectedAlloc.has(a.id) ? 'checked' : '';
        
        // Check if duplicate across past events
        const pastMatches = state.allAllocations.filter(past => 
            past.khidmatguzaarId === a.khidmatguzaarId && 
            past.sharafId === a.sharafId && 
            past.eventId !== a.eventId
        );
        const warningHTML = pastMatches.length > 0 
            ? `<span style="cursor:pointer;" title="Click to see details" onclick="showDuplicateWarning(${a.khidmatguzaarId}, ${a.sharafId})">⚠️</span>` 
            : '';

        return `
        <tr>
            <td class="td-check"><input type="checkbox" class="list-item-checkbox" ${checked} aria-label="Select ${escapeHtml(a.khidmatguzaarName)}" onchange="toggleBulkAlloc(${a.id}, this.checked)"></td>
            <td class="td-num">${sorted.length - i}</td>
            <td class="td-kg${arabicClass(a.khidmatguzaarName)}" dir="auto" style="font-weight:600;color:var(--text-primary)">${escapeHtml(a.khidmatguzaarName)}</td>
            <td class="td-its">${a.khidmatguzaarITS ? escapeHtml(a.khidmatguzaarITS) : '\u2014'}</td>
            <td class="td-sharaf"><span class="sharaf-badge badge-allocated" dir="auto">${escapeHtml(a.sharafName)}</span> ${warningHTML}</td>
            <td class="td-date">${a.date || '\u2014'}</td>
            <td class="td-notes${a.notes ? arabicClass(a.notes) : ''}" dir="auto">${a.notes ? escapeHtml(a.notes) : '\u2014'}</td>
            <td class="td-actions">
                <button type="button" class="btn btn-icon-only" title="Print label" aria-label="Print label for ${escapeHtml(a.khidmatguzaarName)}" onclick="printLabel(${a.id})">\ud83d\udda8\ufe0f</button>
                <button type="button" class="btn btn-icon-only" title="Delete allocation" aria-label="Delete allocation for ${escapeHtml(a.khidmatguzaarName)}" onclick="deleteAllocation(${a.id})">\ud83d\uddd1\ufe0f</button>
            </td>
        </tr>
    `;
    }).join('');
    updateBulkAllocUI();
}


// ============================================================
//  FULL UI REFRESH
// ============================================================
async function refreshAll() {
    state.events = await DB.getAll('events');
    state.khidmatguzaar = await DB.getAll('khidmatguzaar');
    state.sharaf = await DB.getAll('sharaf');
    state.allAllocations = await DB.getAll('allocations');
    filterAllocationsByEvent();
    computeAllocatedIds();
    state.bulkSelectedKG.clear();
    state.bulkSelectedSharaf.clear();
    state.bulkSelectedAlloc.clear();
    // Render
    renderEventSelect();
    updateEventUI();
    updateStats();
    populateFilterDropdowns();
    renderKhidmatguzaarList(document.getElementById('searchKhidmatguzaar').value);
    renderSharafList();
    renderSharafSelect();
    renderDropdownOptions(document.getElementById('dropdownSearch').value);
    renderSelectedChips();
    renderAllocationTable(document.getElementById('searchAllocations').value);
}


// ============================================================
//  EVENT CRUD
// ============================================================

async function createEvent() {
    const nameInput = document.getElementById('newEventName');
    const descInput = document.getElementById('newEventDesc');
    const name = nameInput.value.trim();
    if (!name) { notify('Please enter an event name.', 'error'); return; }

    const id = await DB.add('events', {
        name,
        description: descInput.value.trim(),
        createdAt: new Date().toISOString()
    });

    nameInput.value = '';
    descInput.value = '';
    document.getElementById('eventFormContainer').classList.remove('open');

    state.currentEventId = id;
    saveCurrentEvent();
    notify(`Event "${name}" created!`);
    await refreshAll();
}

async function deleteCurrentEvent() {
    if (state.currentEventId === 'all') return;
    const ev = state.events.find(e => e.id === state.currentEventId);
    if (!ev) return;

    const allocCount = state.allAllocations.filter(a => a.eventId === ev.id).length;
    const msg = allocCount > 0
        ? `Delete event "${ev.name}"? This will also delete ${allocCount} allocation(s) linked to it.`
        : `Delete event "${ev.name}"?`;

    const ok = await confirmAction('Delete Event', msg);
    if (!ok) return;

    const toDelete = state.allAllocations.filter(a => a.eventId === ev.id);
    for (const a of toDelete) await DB.remove('allocations', a.id);

    await DB.remove('events', ev.id);
    state.currentEventId = 'all';
    saveCurrentEvent();
    notify(`Event "${ev.name}" deleted.`, 'info');
    await refreshAll();
}


// ============================================================
//  CRUD ACTIONS
// ============================================================

async function addKhidmatguzaar() {
    const nameInput = document.getElementById('newKhidmatguzaarName');
    const itsInput = document.getElementById('newKhidmatguzaarITS');
    const name = nameInput.value.trim();
    if (!name) { notify('Please enter a name.', 'error'); return; }

    await DB.add('khidmatguzaar', {
        name,
        its: itsInput.value.trim(),
        category: '',
        gender: '',
        age: '',
        arabicName: '',
        addedDate: new Date().toISOString()
    });

    nameInput.value = '';
    itsInput.value = '';
    nameInput.focus();
    notify(`${name} added successfully!`);
    await refreshAll();
}

async function addSharaf() {
    const nameInput = document.getElementById('newSharafName');
    const descInput = document.getElementById('newSharafDesc');
    const name = nameInput.value.trim();
    if (!name) { notify('Please enter a sharaf name.', 'error'); return; }

    await DB.add('sharaf', {
        name,
        description: descInput.value.trim(),
        addedDate: new Date().toISOString()
    });

    nameInput.value = '';
    descInput.value = '';
    nameInput.focus();
    notify(`Sharaf "${name}" added!`);
    await refreshAll();
}

async function deleteKhidmatguzaar(id) {
    const k = state.khidmatguzaar.find(x => x.id === id);
    if (!k) return;
    const ok = await confirmAction('Delete Khidmatguzaar', `Delete "${k.name}"? Allocation records will NOT be deleted.`);
    if (!ok) return;
    await DB.remove('khidmatguzaar', id);
    state.selectedKhidmatguzaarIds.delete(id);
    notify(`${k.name} deleted.`, 'info');
    await refreshAll();
}

async function deleteSharaf(id) {
    const s = state.sharaf.find(x => x.id === id);
    if (!s) return;
    const ok = await confirmAction('Delete Sharaf', `Delete "${s.name}"? Allocation records will NOT be deleted.`);
    if (!ok) return;
    await DB.remove('sharaf', id);
    notify(`Sharaf "${s.name}" deleted.`, 'info');
    await refreshAll();
}

async function deleteAllocation(id) {
    const a = state.allocations.find(x => x.id === id);
    if (!a) return;
    const ok = await confirmAction('Delete Allocation', `Delete "${a.sharafName}" for "${a.khidmatguzaarName}"?`);
    if (!ok) return;
    await DB.remove('allocations', id);
    notify('Allocation deleted.', 'info');
    await refreshAll();
}

function toggleKhidmatguzaarSelection(id, checked) {
    if (checked) state.selectedKhidmatguzaarIds.add(id);
    else state.selectedKhidmatguzaarIds.delete(id);
    renderDropdownOptions(document.getElementById('dropdownSearch').value);
    renderSelectedChips();
    updatePreAllocationWarning();
}

async function allocateSharaf() {
    if (state.currentEventId === 'all') {
        notify('Please select a specific event first.', 'error');
        return;
    }

    if (state.selectedKhidmatguzaarIds.size === 0) {
        notify('Please select at least one Khidmatguzaar.', 'error');
        return;
    }

    const sharafId = parseInt(document.getElementById('sharafSelect').value);
    if (!sharafId) {
        notify('Please select a Sharaf.', 'error');
        return;
    }

    const sharaf = state.sharaf.find(s => s.id === sharafId);
    const date = document.getElementById('allocationDate').value;
    const notes = document.getElementById('allocationNotes').value.trim();
    const eventName = getCurrentEventName();

    const allocations = [];
    for (const kId of state.selectedKhidmatguzaarIds) {
        const k = state.khidmatguzaar.find(x => x.id === kId);
        if (k) {
            allocations.push({
                khidmatguzaarId: k.id,
                khidmatguzaarName: k.name,
                khidmatguzaarITS: k.its || '',
                sharafId: sharaf.id,
                sharafName: sharaf.name,
                eventId: state.currentEventId,
                eventName: eventName,
                date,
                notes,
                allocatedAt: new Date().toISOString()
            });
        }
    }

    await DB.addMany('allocations', allocations);

    state.selectedKhidmatguzaarIds.clear();
    document.getElementById('sharafSelect').value = '';
    document.getElementById('allocationNotes').value = '';

    notify(`Sharaf "${sharaf.name}" allocated to ${allocations.length} khidmatguzaar!`);
    await refreshAll();
}


// ============================================================
//  EXCEL IMPORT
// ============================================================

function cleanCellValue(val) {
    const s = String(val || '').trim();
    return (s === 'null' || s === 'undefined') ? '' : s;
}

function detectColumns(headerRow) {
    const cols = { name: -1, its: -1, category: -1, gender: -1, age: -1, arabicName: -1 };

    headerRow.eachCell((cell, colNumber) => {
        const val = String(cell.value || '').toLowerCase().trim();

        // English Name
        if ((val.includes('english') && val.includes('name')) || val === 'name' || val === 'naam' || val.includes('khidmatguzaar')) {
            if (cols.name === -1) cols.name = colNumber;
        }
        // ITS
        if (val.includes('its') || (val.includes('id') && !val.includes('khidmat'))) {
            if (cols.its === -1) cols.its = colNumber;
        }
        // Category
        if (val.includes('category') || val.includes('cat') || val.includes('type') || val.includes('group')) {
            if (cols.category === -1) cols.category = colNumber;
        }
        // Gender
        if (val.includes('gender') || val.includes('sex')) {
            if (cols.gender === -1) cols.gender = colNumber;
        }
        // Age
        if (val.includes('age') || val === 'umar') {
            if (cols.age === -1) cols.age = colNumber;
        }
        // Arabic Name
        if (val.includes('arabic') || val.includes('arabi')) {
            if (cols.arabicName === -1) cols.arabicName = colNumber;
        }
    });

    if (cols.name === -1) cols.name = 1;
    return cols;
}

async function importKhidmatguzaarFromExcel(file) {
    try {
        const buffer = await file.arrayBuffer();
        const workbook = new ExcelJS.Workbook();
        if (file.name.toLowerCase().endsWith('.csv')) {
            const text = await file.text();
            await workbook.csv.read(new ReadableStream({
                start(controller) {
                    controller.enqueue(text);
                    controller.close();
                }
            }));
        } else {
            await workbook.xlsx.load(buffer);
        }
        const sheet = workbook.worksheets[0];

        if (!sheet || sheet.rowCount < 2) {
            notify('Excel file is empty or has no data rows.', 'error');
            return;
        }

        const cols = detectColumns(sheet.getRow(1));

        const existingITS = new Set(
            state.khidmatguzaar.filter(k => k.its && k.its.trim()).map(k => k.its.trim())
        );
        const existingNames = new Set(state.khidmatguzaar.map(k => k.name.toLowerCase().trim()));
        const seenITSInFile = new Set();
        let skippedCount = 0;
        const items = [];

        sheet.eachRow((row, rowNumber) => {
            if (rowNumber === 1) return;
            const name = cleanCellValue(row.getCell(cols.name).value);
            if (!name || name.toLowerCase() === 'name' || name.toLowerCase() === 'naam' || name.toLowerCase() === 'english name') return;

            const its = cols.its > 0 ? cleanCellValue(row.getCell(cols.its).value) : '';
            const category = cols.category > 0 ? cleanCellValue(row.getCell(cols.category).value) : '';
            const gender = cols.gender > 0 ? cleanCellValue(row.getCell(cols.gender).value) : '';
            const age = cols.age > 0 ? cleanCellValue(row.getCell(cols.age).value) : '';
            const arabicName = cols.arabicName > 0 ? cleanCellValue(row.getCell(cols.arabicName).value) : '';

            // Duplicate check by ITS
            if (its) {
                if (existingITS.has(its) || seenITSInFile.has(its)) { skippedCount++; return; }
                seenITSInFile.add(its);
                existingITS.add(its);
            } else {
                if (existingNames.has(name.toLowerCase())) { skippedCount++; return; }
                existingNames.add(name.toLowerCase());
            }

            items.push({
                name, its, category, gender, age, arabicName,
                addedDate: new Date().toISOString()
            });
        });

        if (items.length === 0) {
            notify(`No new khidmatguzaar found. ${skippedCount} duplicate(s) skipped.`, 'info');
            return;
        }

        await DB.addMany('khidmatguzaar', items);
        const msg = skippedCount > 0
            ? `${items.length} imported, ${skippedCount} duplicate(s) skipped!`
            : `${items.length} khidmatguzaar imported from Excel!`;
        notify(msg);
        await refreshAll();
    } catch (err) {
        console.error('Import error:', err);
        alert('Error importing file: ' + err.message + '\nPlease check the file format (Excel/CSV) and try again.');
        notify('Error importing file. Check format and try again.', 'error');
    }
}

async function importSharafFromExcel(file) {
    try {
        const buffer = await file.arrayBuffer();
        const workbook = new ExcelJS.Workbook();
        if (file.name.toLowerCase().endsWith('.csv')) {
            const text = await file.text();
            await workbook.csv.read(new ReadableStream({
                start(controller) {
                    controller.enqueue(text);
                    controller.close();
                }
            }));
        } else {
            await workbook.xlsx.load(buffer);
        }
        const sheet = workbook.worksheets[0];

        if (!sheet || sheet.rowCount < 2) {
            notify('Excel file is empty or has no data rows.', 'error');
            return;
        }

        const headerRow = sheet.getRow(1);
        let nameCol = -1;
        let descCol = -1;

        headerRow.eachCell((cell, colNumber) => {
            const val = String(cell.value || '').toLowerCase().trim();
            if (val.includes('name') || val.includes('sharaf')) {
                if (nameCol === -1) nameCol = colNumber;
            }
            if (val.includes('desc') || val.includes('detail')) {
                if (descCol === -1) descCol = colNumber;
            }
        });

        if (nameCol === -1) nameCol = 1;

        const items = [];
        const existingNames = new Set(state.sharaf.map(s => s.name.toLowerCase().trim()));

        sheet.eachRow((row, rowNumber) => {
            if (rowNumber === 1) return;
            const name = cleanCellValue(row.getCell(nameCol).value);
            if (!name || name.toLowerCase() === 'name' || name.toLowerCase() === 'sharaf') return;
            if (existingNames.has(name.toLowerCase())) return;
            existingNames.add(name.toLowerCase());

            const desc = descCol > 0 ? cleanCellValue(row.getCell(descCol).value) : '';
            items.push({ name, description: desc, addedDate: new Date().toISOString() });
        });

        if (items.length === 0) {
            notify('No new sharaf found in the file.', 'info');
            return;
        }

        await DB.addMany('sharaf', items);
        notify(`${items.length} sharaf imported from Excel!`);
        await refreshAll();
    } catch (err) {
        console.error('Import error:', err);
        notify('Error importing file. Check format and try again.', 'error');
    }
}


// ============================================================
//  EXCEL EXPORT
// ============================================================

async function exportAllToExcel() {
    try {
        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'SAFAR MUBARAK SHARAF';
        workbook.created = new Date();
        const eventLabel = getCurrentEventName();

        // --- Sheet 1: Khidmatguzaar Master ---
        const masterSheet = workbook.addWorksheet('Khidmatguzaar Master', {
            properties: { tabColor: { argb: '10B981' } }
        });

        masterSheet.columns = [
            { header: '#', key: 'sr', width: 6 },
            { header: 'Khidmatguzaar Name', key: 'name', width: 30 },
            { header: 'ITS Number', key: 'its', width: 18 },
            { header: 'Category', key: 'category', width: 22 },
            { header: 'Gender', key: 'gender', width: 10 },
            { header: 'Age', key: 'age', width: 8 },
            { header: 'Status', key: 'status', width: 14 },
            { header: `Sharaf (${eventLabel})`, key: 'sharafNames', width: 40 },
        ];

        masterSheet.getRow(1).eachCell(cell => {
            cell.font = { bold: true, color: { argb: 'FFFFFF' }, size: 12 };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '065F46' } };
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
            cell.border = { bottom: { style: 'thin', color: { argb: '10B981' } } };
        });

        state.khidmatguzaar.forEach((k, i) => {
            const isAllocated = state.allocatedKhidmatguzaarIds.has(k.id);
            const sharafList = state.allocations
                .filter(a => a.khidmatguzaarId === k.id)
                .map(a => a.sharafName)
                .join(', ');

            const row = masterSheet.addRow({
                sr: i + 1,
                name: k.name,
                its: k.its || '',
                category: k.category || '',
                gender: k.gender || '',
                age: k.age || '',
                status: isAllocated ? '\u2705 Allocated' : '\u23f3 Pending',
                sharafNames: sharafList || '\u2014'
            });

            if (isAllocated) {
                row.eachCell(cell => {
                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'DCFCE7' } };
                    cell.font = { color: { argb: '166534' } };
                });
            }
        });

        // --- Sheet 2: Allocation Records ---
        const allocSheet = workbook.addWorksheet(`Allocations (${eventLabel})`, {
            properties: { tabColor: { argb: 'F59E0B' } }
        });

        allocSheet.columns = [
            { header: '#', key: 'sr', width: 6 },
            { header: 'Khidmatguzaar', key: 'kName', width: 28 },
            { header: 'ITS Number', key: 'kITS', width: 18 },
            { header: 'Sharaf', key: 'sName', width: 28 },
            { header: 'Event', key: 'event', width: 24 },
            { header: 'Date', key: 'date', width: 14 },
            { header: 'Notes', key: 'notes', width: 30 },
        ];

        allocSheet.getRow(1).eachCell(cell => {
            cell.font = { bold: true, color: { argb: 'FFFFFF' }, size: 12 };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'D97706' } };
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
            cell.border = { bottom: { style: 'thin', color: { argb: 'F59E0B' } } };
        });

        state.allocations.forEach((a, i) => {
            allocSheet.addRow({
                sr: i + 1,
                kName: a.khidmatguzaarName,
                kITS: a.khidmatguzaarITS || '',
                sName: a.sharafName,
                event: a.eventName || '\u2014',
                date: a.date || '',
                notes: a.notes || ''
            });
        });

        // --- Sheet 3: Sharaf List ---
        const sharafSheet = workbook.addWorksheet('Sharaf List', {
            properties: { tabColor: { argb: '3B82F6' } }
        });

        sharafSheet.columns = [
            { header: '#', key: 'sr', width: 6 },
            { header: 'Sharaf Name', key: 'name', width: 30 },
            { header: 'Description', key: 'description', width: 40 },
        ];

        sharafSheet.getRow(1).eachCell(cell => {
            cell.font = { bold: true, color: { argb: 'FFFFFF' }, size: 12 };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '1E40AF' } };
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
        });

        state.sharaf.forEach((s, i) => {
            sharafSheet.addRow({ sr: i + 1, name: s.name, description: s.description || '' });
        });

        const buf = await workbook.xlsx.writeBuffer();
        const safeEvent = eventLabel.replace(/[^a-zA-Z0-9]/g, '_');
        downloadBlob(buf, `SAFAR_MUBARAK_SHARAF_${safeEvent}_${formatDateForFile()}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        notify('Excel exported successfully!', 'success');
    } catch (err) {
        console.error('Export error:', err);
        notify('Error exporting. Please try again.', 'error');
    }
}

async function exportAllocationsToExcel() {
    try {
        const workbook = new ExcelJS.Workbook();
        const eventLabel = getCurrentEventName();

        const sheet = workbook.addWorksheet(`Allocations (${eventLabel})`);
        sheet.columns = [
            { header: '#', key: 'sr', width: 6 },
            { header: 'Khidmatguzaar', key: 'kName', width: 28 },
            { header: 'ITS Number', key: 'kITS', width: 18 },
            { header: 'Sharaf', key: 'sName', width: 28 },
            { header: 'Event', key: 'event', width: 24 },
            { header: 'Date', key: 'date', width: 14 },
            { header: 'Notes', key: 'notes', width: 30 },
        ];

        sheet.getRow(1).eachCell(cell => {
            cell.font = { bold: true, color: { argb: 'FFFFFF' }, size: 12 };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '065F46' } };
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
        });

        state.allocations.forEach((a, i) => {
            sheet.addRow({
                sr: i + 1,
                kName: a.khidmatguzaarName,
                kITS: a.khidmatguzaarITS || '',
                sName: a.sharafName,
                event: a.eventName || '\u2014',
                date: a.date || '',
                notes: a.notes || ''
            });
        });

        const buf = await workbook.xlsx.writeBuffer();
        const safeEvent = eventLabel.replace(/[^a-zA-Z0-9]/g, '_');
        downloadBlob(buf, `Allocations_${safeEvent}_${formatDateForFile()}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        notify('Allocation records exported!', 'success');
    } catch (err) {
        console.error('Export error:', err);
        notify('Error exporting. Please try again.', 'error');
    }
}


// ============================================================
//  UTILITY FUNCTIONS
// ============================================================

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function hasArabic(text) {
    return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(String(text || ''));
}

function arabicClass(text) {
    return hasArabic(text) ? ' arabic-text' : '';
}

function formatDateForFile() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function downloadBlob(buffer, filename, mimeType) {
    const blob = new Blob([buffer], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}


// ============================================================
//  DOM EVENT SETUP
// ============================================================

function setupEventListeners() {
    // Tab switching
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
            btn.classList.add('active');
            document.getElementById(`${btn.dataset.tab}-tab`).classList.add('active');
        });
    });

    // --- Event management ---
    document.getElementById('eventSelect').addEventListener('change', (e) => {
        const val = e.target.value;
        state.currentEventId = val === 'all' ? 'all' : parseInt(val);
        saveCurrentEvent();
        filterAllocationsByEvent();
        computeAllocatedIds();
        state.bulkSelectedAlloc.clear();
        updateEventUI();
        updateStats();
        renderKhidmatguzaarList(document.getElementById('searchKhidmatguzaar').value);
        renderAllocationTable(document.getElementById('searchAllocations').value);
    });

    document.getElementById('showCreateEventBtn').addEventListener('click', () => {
        document.getElementById('eventFormContainer').classList.toggle('open');
        document.getElementById('newEventName').focus();
    });

    document.getElementById('cancelEventBtn').addEventListener('click', () => {
        document.getElementById('eventFormContainer').classList.remove('open');
    });

    document.getElementById('saveEventBtn').addEventListener('click', createEvent);
    document.getElementById('newEventName').addEventListener('keydown', e => {
        if (e.key === 'Enter') createEvent();
    });

    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {
            try {
                await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
            } catch (e) { /* ignore */ }
            showAuthOverlay();
        });
    }

    document.getElementById('deleteEventBtn').addEventListener('click', deleteCurrentEvent);
    document.getElementById('editEventBtn').addEventListener('click', editCurrentEvent);

    // --- Khidmatguzaar ---
    document.getElementById('addKhidmatguzaarBtn').addEventListener('click', addKhidmatguzaar);
    document.getElementById('newKhidmatguzaarName').addEventListener('keydown', e => {
        if (e.key === 'Enter') addKhidmatguzaar();
    });

    // --- Sharaf ---
    document.getElementById('addSharafBtn').addEventListener('click', addSharaf);
    document.getElementById('newSharafName').addEventListener('keydown', e => {
        if (e.key === 'Enter') addSharaf();
    });

    // --- Upload Excel ---
    document.getElementById('uploadKhidmatguzaarBtn').addEventListener('click', () => {
        document.getElementById('khidmatguzaarFileInput').click();
    });
    document.getElementById('khidmatguzaarFileInput').addEventListener('change', (e) => {
        if (e.target.files[0]) { importKhidmatguzaarFromExcel(e.target.files[0]); e.target.value = ''; }
    });

    document.getElementById('uploadSharafBtn').addEventListener('click', () => {
        document.getElementById('sharafFileInput').click();
    });
    document.getElementById('sharafFileInput').addEventListener('change', (e) => {
        if (e.target.files[0]) { importSharafFromExcel(e.target.files[0]); e.target.value = ''; }
    });

    // --- Search ---
    document.getElementById('searchKhidmatguzaar').addEventListener('input', (e) => {
        renderKhidmatguzaarList(e.target.value);
    });
    document.getElementById('searchAllocations').addEventListener('input', (e) => {
        renderAllocationTable(e.target.value);
    });

    // --- Multi-select dropdown ---
    const trigger = document.getElementById('selectTrigger');
    const dropdown = document.getElementById('selectDropdown');

    trigger.addEventListener('click', () => {
        const isOpen = dropdown.classList.toggle('open');
        trigger.classList.toggle('open', isOpen);
        if (isOpen) {
            document.getElementById('dropdownSearch').value = '';
            renderDropdownOptions();
            document.getElementById('dropdownSearch').focus();
        }
    });

    document.getElementById('dropdownSearch').addEventListener('input', (e) => {
        renderDropdownOptions(e.target.value);
    });

    document.addEventListener('click', (e) => {
        const multiSelect = document.getElementById('khidmatguzaarMultiSelect');
        if (!multiSelect.contains(e.target)) {
            dropdown.classList.remove('open');
            trigger.classList.remove('open');
        }
    });

    // --- Allocate ---
    document.getElementById('allocateBtn').addEventListener('click', allocateSharaf);
    document.getElementById('allocationDate').valueAsDate = new Date();
    document.getElementById('sharafSelect').addEventListener('change', updatePreAllocationWarning);

    // --- Export ---
    document.getElementById('exportAllBtn').addEventListener('click', exportAllToExcel);
    document.getElementById('exportAllocationsBtn').addEventListener('click', exportAllocationsToExcel);
}


// ============================================================
//  BULK SELECT / DELETE — KHIDMATGUZAAR
// ============================================================

function toggleBulkKG(id, checked) {
    if (checked) state.bulkSelectedKG.add(id);
    else state.bulkSelectedKG.delete(id);
    updateBulkKGUI();
}

function toggleSelectAllKG(checked) {
    if (checked) {
        const filtered = getFilteredKhidmatguzaar(document.getElementById('searchKhidmatguzaar').value);
        filtered.forEach(k => state.bulkSelectedKG.add(k.id));
    } else {
        state.bulkSelectedKG.clear();
    }
    renderKhidmatguzaarList(document.getElementById('searchKhidmatguzaar').value);
}

function updateBulkKGUI() {
    const count = state.bulkSelectedKG.size;
    document.getElementById('selectedKGCount').textContent = count;
    document.getElementById('deleteSelectedKGBtn').disabled = count === 0;
    const cb = document.getElementById('selectAllKG');
    cb.checked = state.khidmatguzaar.length > 0 && count === state.khidmatguzaar.length;
    cb.indeterminate = count > 0 && count < state.khidmatguzaar.length;
}

async function deleteSelectedKG() {
    const count = state.bulkSelectedKG.size;
    if (count === 0) return;
    const ok = await confirmAction('Delete Selected', `Delete ${count} selected khidmatguzaar?`);
    if (!ok) return;
    for (const id of state.bulkSelectedKG) {
        await DB.remove('khidmatguzaar', id);
        state.selectedKhidmatguzaarIds.delete(id);
    }
    state.bulkSelectedKG.clear();
    notify(`${count} khidmatguzaar deleted.`, 'info');
    await refreshAll();
}

async function deleteAllKG() {
    if (state.khidmatguzaar.length === 0) return;
    const ok = await confirmAction('Delete All Khidmatguzaar', `Delete ALL ${state.khidmatguzaar.length} khidmatguzaar? Cannot be undone.`);
    if (!ok) return;
    await DB.clearStore('khidmatguzaar');
    state.selectedKhidmatguzaarIds.clear();
    state.bulkSelectedKG.clear();
    notify('All khidmatguzaar deleted.', 'info');
    await refreshAll();
}


// ============================================================
//  BULK SELECT / DELETE — SHARAF
// ============================================================

function toggleBulkSharaf(id, checked) {
    if (checked) state.bulkSelectedSharaf.add(id);
    else state.bulkSelectedSharaf.delete(id);
    updateBulkSharafUI();
}

function toggleSelectAllSharaf(checked) {
    if (checked) state.sharaf.forEach(s => state.bulkSelectedSharaf.add(s.id));
    else state.bulkSelectedSharaf.clear();
    renderSharafList();
}

function updateBulkSharafUI() {
    const count = state.bulkSelectedSharaf.size;
    document.getElementById('selectedSharafCount').textContent = count;
    document.getElementById('deleteSelectedSharafBtn').disabled = count === 0;
    const cb = document.getElementById('selectAllSharaf');
    cb.checked = state.sharaf.length > 0 && count === state.sharaf.length;
    cb.indeterminate = count > 0 && count < state.sharaf.length;
}

async function deleteSelectedSharaf() {
    const count = state.bulkSelectedSharaf.size;
    if (count === 0) return;
    const ok = await confirmAction('Delete Selected', `Delete ${count} selected sharaf?`);
    if (!ok) return;
    for (const id of state.bulkSelectedSharaf) await DB.remove('sharaf', id);
    state.bulkSelectedSharaf.clear();
    notify(`${count} sharaf deleted.`, 'info');
    await refreshAll();
}

async function deleteAllSharaf() {
    if (state.sharaf.length === 0) return;
    const ok = await confirmAction('Delete All Sharaf', `Delete ALL ${state.sharaf.length} sharaf? Cannot be undone.`);
    if (!ok) return;
    await DB.clearStore('sharaf');
    state.bulkSelectedSharaf.clear();
    notify('All sharaf deleted.', 'info');
    await refreshAll();
}


// ============================================================
//  BULK SELECT / DELETE — ALLOCATIONS
// ============================================================

function toggleBulkAlloc(id, checked) {
    if (checked) state.bulkSelectedAlloc.add(id);
    else state.bulkSelectedAlloc.delete(id);
    updateBulkAllocUI();
}

function toggleSelectAllAlloc(checked) {
    if (checked) state.allocations.forEach(a => state.bulkSelectedAlloc.add(a.id));
    else state.bulkSelectedAlloc.clear();
    document.getElementById('selectAllAlloc').checked = checked;
    document.getElementById('selectAllAllocTable').checked = checked;
    renderAllocationTable(document.getElementById('searchAllocations').value);
}

function updateBulkAllocUI() {
    const count = state.bulkSelectedAlloc.size;
    document.getElementById('selectedAllocCount').textContent = count;
    document.getElementById('printSelectedAllocCount').textContent = count;
    document.getElementById('deleteSelectedAllocBtn').disabled = count === 0;
    document.getElementById('printSelectedAllocBtn').disabled = count === 0;
    const cb1 = document.getElementById('selectAllAlloc');
    const cb2 = document.getElementById('selectAllAllocTable');
    const all = state.allocations.length > 0 && count === state.allocations.length;
    const some = count > 0 && count < state.allocations.length;
    cb1.checked = all; cb1.indeterminate = some;
    cb2.checked = all; cb2.indeterminate = some;
}

async function deleteSelectedAlloc() {
    const count = state.bulkSelectedAlloc.size;
    if (count === 0) return;
    const ok = await confirmAction('Delete Selected', `Delete ${count} allocation(s)?`);
    if (!ok) return;
    for (const id of state.bulkSelectedAlloc) await DB.remove('allocations', id);
    state.bulkSelectedAlloc.clear();
    notify(`${count} allocation(s) deleted.`, 'info');
    await refreshAll();
}

async function deleteAllAlloc() {
    if (state.allocations.length === 0) return;
    const scope = state.currentEventId === 'all' ? 'ALL' : "this event's";
    const ok = await confirmAction('Delete Allocations', `Delete ${scope} ${state.allocations.length} allocation(s)? Cannot be undone.`);
    if (!ok) return;
    for (const a of state.allocations) await DB.remove('allocations', a.id);
    state.bulkSelectedAlloc.clear();
    notify('Allocations deleted.', 'info');
    await refreshAll();
}


// ============================================================
//  LABEL PRINTING (4in x 2in)
// ============================================================

function isArabic(text) {
    return /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
}

function fontForText(text) {
    return isArabic(text) ? "'Amiri', serif" : "'Inter', sans-serif";
}

function dirForText(text) {
    return isArabic(text) ? 'rtl' : 'ltr';
}

function buildLabelHTML(allocation, isBlank) {
    const eventName = allocation.eventName || '';
    const sharafName = allocation.sharafName || '';
    const kgName = isBlank ? '' : (allocation.khidmatguzaarName || '');
    const its = isBlank ? '' : (allocation.khidmatguzaarITS || '');
    const date = allocation.date || '';

    const eventFont = fontForText(eventName);
    const sharafFont = fontForText(sharafName);
    const eventDir = dirForText(eventName);
    const sharafDir = dirForText(sharafName);

    // Auto-size: if name is very long, use smaller font
    let kgFontSize = '11pt';
    if (kgName.length > 45) kgFontSize = '7.5pt';
    else if (kgName.length > 35) kgFontSize = '8.5pt';
    else if (kgName.length > 25) kgFontSize = '9.5pt';

    const bottomSection = isBlank
        ? `<div class="label-bottom blank-bottom">
                <div class="blank-line"></div>
                <div class="label-date">${date}</div>
           </div>`
        : `<div class="label-bottom">
                <div class="kg-info">
                    <div class="kg-name" style="font-size:${kgFontSize}">${escapeHtml(kgName)}</div>
                    ${its ? `<div class="kg-its">ITS: ${escapeHtml(its)}</div>` : ''}
                </div>
                <div class="label-date">${date}</div>
           </div>`;

    return `
    <div class="label">
        <div class="label-border">
            <div class="label-top">
                <div class="event-name" style="font-family:${eventFont}; direction:${eventDir}">${escapeHtml(eventName)}</div>
            </div>
            <div class="label-divider"></div>
            <div class="label-middle">
                <div class="sharaf-name" style="font-family:${sharafFont}; direction:${sharafDir}">${escapeHtml(sharafName)}</div>
            </div>
            <div class="label-divider"></div>
            ${bottomSection}
        </div>
    </div>`;
}

function getLabelCSS() {
    return `
        @page {
            size: 4in 2in;
            margin: 0;
        }

        * { box-sizing: border-box; margin: 0; padding: 0; }

        body {
            font-family: 'Inter', sans-serif;
            color: #000;
            background: #fff;
        }

        .label {
            width: 3.8in;
            height: 1.8in;
            margin: 0.1in auto; /* Keep a minimal safe margin */
            page-break-after: always;
            page-break-inside: avoid;
            display: flex;
            align-items: stretch;
            position: relative;
        }

        .label:last-child {
            page-break-after: auto;
        }

        .label-border {
            flex: 1;
            border: 2pt solid #000; /* Thicker solid black border */
            border-radius: 6pt;
            display: flex;
            flex-direction: column;
            overflow: hidden;
        }

        .label-top {
            padding: 6pt 10pt 4pt;
            text-align: center;
            flex-shrink: 0;
        }

        .event-name {
            font-size: 12pt;
            font-weight: 700;
            text-transform: uppercase;
            color: #000; /* Pure black for thermal printing */
            line-height: 1.2;
            text-align: center;
            width: 100%;
        }

        .label-divider {
            height: 0;
            border-bottom: 1pt solid #000; /* Pure black */
            margin: 0 8pt;
            flex-shrink: 0;
        }

        .label-middle {
            flex: 1;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 2pt 10pt;
            text-align: center;
        }

        .sharaf-name {
            font-size: 24pt;
            font-weight: 700;
            color: #000;
            line-height: 1.1;
            word-break: break-word;
            text-align: center;
            width: 100%;
        }

        .label-bottom {
            display: flex;
            align-items: flex-end;
            justify-content: space-between;
            padding: 2pt 10pt 6pt;
            flex-shrink: 0;
            gap: 6pt;
        }

        .kg-info {
            flex: 1;
            min-width: 0;
        }

        .kg-name {
            font-size: 14pt;
            font-weight: 700;
            color: #000;
            line-height: 1.1;
            word-wrap: break-word;
            overflow-wrap: break-word;
        }

        .kg-its {
            font-size: 10pt;
            font-weight: 600;
            color: #000;
            margin-top: 2pt;
        }

        .label-date {
            font-size: 10pt;
            font-weight: 600;
            color: #000;
            white-space: nowrap;
            flex-shrink: 0;
        }

        /* Blank label line */
        .blank-bottom {
            align-items: center;
        }
        .blank-line {
            flex: 1;
            border-bottom: 1.5pt solid #000;
            margin-right: 10pt;
            min-height: 16pt;
        }

        /* Screen preview */
        @media screen {
            body {
                background: #e0e0e0;
                padding: 20px;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 16px;
            }
            .label {
                background: #fff;
                box-shadow: 0 2px 8px rgba(0,0,0,0.15);
                margin: 0; /* Remove print margin for screen preview */
                width: 4in; /* Show full size on screen */
                height: 2in;
                padding: 0.1in;
            }
            .no-print {
                font-family: 'Inter', sans-serif;
                padding: 12px 24px;
                background: #000;
                color: #fff;
                border: none;
                border-radius: 6px;
                font-size: 14px;
                font-weight: 600;
                cursor: pointer;
                margin-bottom: 8px;
            }
            .no-print:hover { background: #333; }
        }

        @media print {
            .no-print { display: none !important; }
            body { background: #fff; padding: 0; margin: 0; }
        }
    `;
}

function openPrintWindow(labelsHTML) {
    const printWin = window.open('', '_blank', 'width=500,height=350');
    if (!printWin) {
        notify('Popup blocked! Please allow popups for this site.', 'error');
        return;
    }

    const html = `<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <title>Print Labels</title>
    <link href="https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet">
    <style>${getLabelCSS()}</style>
</head>
<body>
    <button class="no-print" onclick="window.print()">\ud83d\udda8\ufe0f Print Labels</button>
    ${labelsHTML}
    <script>
        document.fonts.ready.then(() => {
            setTimeout(() => window.print(), 400);
        });
    <\/script>
</body>
</html>`;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
}

function printLabel(allocationId) {
    const alloc = state.allocations.find(a => a.id === allocationId);
    if (!alloc) { notify('Allocation not found.', 'error'); return; }
    const labelHTML = buildLabelHTML(alloc, false);
    openPrintWindow(labelHTML);
}

function printSelectedLabels() {
    if (state.bulkSelectedAlloc.size === 0) {
        notify('Please select allocations to print.', 'error');
        return;
    }
    const selected = state.allocations.filter(a => state.bulkSelectedAlloc.has(a.id));
    const labelsHTML = selected.map(a => buildLabelHTML(a, false)).join('');
    openPrintWindow(labelsHTML);
}

function printBlankLabels() {
    if (state.currentEventId === 'all') {
        notify('Please select a specific event first.', 'error');
        return;
    }

    const sharafId = parseInt(document.getElementById('blankSharafSelect').value);
    if (!sharafId) {
        notify('Please select a Sharaf.', 'error');
        return;
    }

    const qty = parseInt(document.getElementById('blankLabelQty').value) || 10;
    if (qty < 1 || qty > 500) {
        notify('Quantity must be between 1 and 500.', 'error');
        return;
    }

    const sharaf = state.sharaf.find(s => s.id === sharafId);
    const eventName = getCurrentEventName();
    const date = document.getElementById('allocationDate').value || '';

    const fakeAlloc = {
        eventName: eventName,
        sharafName: sharaf.name,
        khidmatguzaarName: '',
        khidmatguzaarITS: '',
        date: date
    };

    let labelsHTML = '';
    for (let i = 0; i < qty; i++) {
        labelsHTML += buildLabelHTML(fakeAlloc, true);
    }
    openPrintWindow(labelsHTML);
    notify(`${qty} blank labels ready to print!`);
}


// ============================================================
//  EDIT FUNCTIONS
// ============================================================

async function editSharaf(id) {
    const s = state.sharaf.find(x => x.id === id);
    if (!s) return;
    const newName = prompt('Edit Sharaf name:', s.name);
    if (newName === null) return; // cancelled
    const trimmed = newName.trim();
    if (!trimmed) { notify('Name cannot be empty.', 'error'); return; }
    if (trimmed === s.name) return; // no change

    const oldName = s.name;
    s.name = trimmed;
    await DB.update('sharaf', s);

    // Update existing allocations that reference this sharaf name
    for (const a of state.allAllocations) {
        if (a.sharafId === id) {
            a.sharafName = trimmed;
            await DB.update('allocations', a);
        }
    }

    notify(`Sharaf renamed: "${oldName}" → "${trimmed}"`);
    await refreshAll();
}

async function editCurrentEvent() {
    if (state.currentEventId === 'all') return;
    const ev = state.events.find(e => e.id === state.currentEventId);
    if (!ev) return;
    const newName = prompt('Edit Event name:', ev.name);
    if (newName === null) return;
    const trimmed = newName.trim();
    if (!trimmed) { notify('Name cannot be empty.', 'error'); return; }
    if (trimmed === ev.name) return;

    const oldName = ev.name;
    ev.name = trimmed;
    await DB.update('events', ev);

    // Update existing allocations that reference this event name
    for (const a of state.allAllocations) {
        if (a.eventId === ev.id) {
            a.eventName = trimmed;
            await DB.update('allocations', a);
        }
    }

    notify(`Event renamed: "${oldName}" → "${trimmed}"`);
    await refreshAll();
}


// ============================================================
//  HISTORY LOGIC (Master & Allocation Tabs)
// ============================================================

function toggleKGHistory(kgId) {
    const panel = document.getElementById(`history-panel-${kgId}`);
    if (!panel) return;
    
    if (panel.style.display === 'block') {
        panel.style.display = 'none';
        return;
    }
    
    panel.innerHTML = generateHistoryHTML(kgId);
    panel.style.display = 'block';
}

function generateHistoryHTML(kgId) {
    // Find allocations for this KG
    const allocs = state.allAllocations.filter(a => a.khidmatguzaarId === kgId);
    
    if (allocs.length === 0) {
        return `<div class="history-empty">No past allocations found.</div>`;
    }
    
    // Group by event
    const html = allocs.map(alloc => {
        const event = state.events.find(e => e.id === alloc.eventId);
        const sharaf = state.sharaf.find(s => s.id === alloc.sharafId) || { name: 'Unknown Sharaf' };
        const eventName = event ? event.name : 'Deleted Event';
        
        return `
            <div class="history-entry">
                <span class="history-event" dir="auto">${escapeHtml(eventName)}</span>
                <strong class="history-sharaf" dir="auto">${escapeHtml(sharaf.name)}</strong>
                ${alloc.date ? `<small class="history-date">(${alloc.date})</small>` : ''}
            </div>
        `;
    }).join('');
    
    return `<div class="history-content">${html}</div>`;
}

function toggleSelectedKGHistory(forceRefresh = false) {
    const panel = document.getElementById('alloc-history-panel');
    if (!panel) return;
    
    if (!forceRefresh && panel.style.display === 'block') {
        panel.style.display = 'none';
        return;
    }
    
    if (state.selectedKhidmatguzaarIds.size === 0) {
        panel.style.display = 'none';
        return;
    }
    
    // Generate history for all selected KGs
    let combinedHTML = '';
    for (const kgId of state.selectedKhidmatguzaarIds) {
        const kg = state.khidmatguzaar.find(k => k.id === kgId);
        if (kg) {
            combinedHTML += `<div style="margin-bottom: 8px;"><strong>${escapeHtml(kg.name)}</strong></div>`;
            combinedHTML += generateHistoryHTML(kgId);
            combinedHTML += `<hr style="border: 0; border-top: 1px dashed rgba(0,0,0,0.1); margin: 10px 0;">`;
        }
    }
    
    panel.innerHTML = combinedHTML;
    panel.style.display = 'block';
}

function showDuplicateWarning(kgId, sharafId) {
    const pastMatches = state.allAllocations.filter(past => 
        past.khidmatguzaarId === kgId && 
        past.sharafId === sharafId && 
        past.eventId !== state.currentEventId
    );
    
    if (pastMatches.length > 0) {
        const events = pastMatches.map(m => {
            const e = state.events.find(ev => ev.id === m.eventId);
            return e ? e.name : 'Unknown Event';
        }).join(', ');
        
        alert(`⚠️ WARNING\n\nThis Khidmatguzaar was already allocated this exact same Sharaf in past event(s):\n${events}`);
    }
}

function updatePreAllocationWarning() {
    const warningDiv = document.getElementById('preAllocationWarning');
    const sharafSelect = document.getElementById('sharafSelect');
    if (!warningDiv || !sharafSelect) return;
    
    const sharafId = parseInt(sharafSelect.value);
    if (!sharafId || state.selectedKhidmatguzaarIds.size === 0) {
        warningDiv.style.display = 'none';
        return;
    }
    
    const warnings = [];
    for (const kgId of state.selectedKhidmatguzaarIds) {
        const pastMatches = state.allAllocations.filter(past => 
            past.khidmatguzaarId === kgId && 
            past.sharafId === sharafId && 
            past.eventId !== state.currentEventId
        );
        if (pastMatches.length > 0) {
            const kg = state.khidmatguzaar.find(k => k.id === kgId);
            warnings.push(`⚠️ ${kg ? kg.name : 'Khidmatguzaar'} received this in a past event.`);
        }
    }
    
    if (warnings.length > 0) {
        warningDiv.innerHTML = warnings.join('<br>');
        warningDiv.style.display = 'block';
    } else {
        warningDiv.style.display = 'none';
    }
}


// ============================================================
//  AUTHENTICATION & INITIALIZATION
// ============================================================
let listenersBound = false;

function showAuthOverlay(errorMsg = '') {
    const overlay = document.getElementById('authOverlay');
    const appRoot = document.getElementById('appRoot');
    const pwInput = document.getElementById('authPassword');
    const errorEl = document.getElementById('authError');

    if (appRoot) appRoot.hidden = true;
    if (overlay) overlay.hidden = false;

    if (errorEl) {
        errorEl.textContent = errorMsg || '';
    }
    if (pwInput) {
        if (errorMsg) {
            pwInput.setAttribute('aria-invalid', 'true');
        } else {
            pwInput.removeAttribute('aria-invalid');
        }
        pwInput.focus();
    }
}

async function unlockAndLoadApp() {
    const overlay = document.getElementById('authOverlay');
    const appRoot = document.getElementById('appRoot');

    const ok = await DB.open();
    if (!ok) {
        showAuthOverlay();
        return;
    }

    if (overlay) overlay.hidden = true;
    if (appRoot) appRoot.hidden = false;

    loadCurrentEvent();
    if (!listenersBound) {
        setupEventListeners();
        listenersBound = true;
    }
    await refreshAll();
    console.log('SAFAR MUBARAK SHARAF initialized.');
}

function bindAuthForm() {
    const form = document.getElementById('authForm');
    const pwInput = document.getElementById('authPassword');
    const toggleBtn = document.getElementById('togglePasswordBtn');
    const errorEl = document.getElementById('authError');
    const submitBtn = document.getElementById('authSubmitBtn');

    if (toggleBtn && pwInput) {
        toggleBtn.addEventListener('click', () => {
            const isMasked = pwInput.type === 'password';
            pwInput.type = isMasked ? 'text' : 'password';
            toggleBtn.setAttribute('aria-pressed', isMasked ? 'true' : 'false');
            toggleBtn.setAttribute('aria-label', isMasked ? 'Hide passcode' : 'Show passcode');
            toggleBtn.textContent = isMasked ? 'Hide' : 'Show';
        });
    }

    if (pwInput && errorEl) {
        pwInput.addEventListener('input', () => {
            errorEl.textContent = '';
            pwInput.removeAttribute('aria-invalid');
        });
    }

    if (form && pwInput && errorEl && submitBtn) {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const password = pwInput.value;
            if (!password.trim()) {
                errorEl.textContent = 'Please enter your passcode.';
                pwInput.setAttribute('aria-invalid', 'true');
                pwInput.focus();
                return;
            }

            submitBtn.disabled = true;
            try {
                const res = await fetch('/api/auth/login', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ password })
                });

                if (res.ok) {
                    pwInput.value = '';
                    pwInput.type = 'password';
                    if (toggleBtn) {
                        toggleBtn.setAttribute('aria-pressed', 'false');
                        toggleBtn.setAttribute('aria-label', 'Show passcode');
                        toggleBtn.textContent = 'Show';
                    }
                    errorEl.textContent = '';
                    pwInput.removeAttribute('aria-invalid');
                    await unlockAndLoadApp();
                } else {
                    let msg = 'Incorrect passcode. Please try again.';
                    try {
                        const data = await res.json();
                        if (data && data.error) msg = data.error;
                    } catch (err) { /* ignore */ }
                    errorEl.textContent = msg;
                    pwInput.setAttribute('aria-invalid', 'true');
                    pwInput.select();
                    pwInput.focus();
                }
            } catch (err) {
                errorEl.textContent = 'Cannot reach server. Please try again.';
                pwInput.focus();
            } finally {
                submitBtn.disabled = false;
            }
        });
    }
}

(async function init() {
    bindAuthForm();
    try {
        const res = await fetch('/api/auth/status', { credentials: 'same-origin' });
        if (res.ok) {
            const data = await res.json();
            if (data && data.authenticated) {
                await unlockAndLoadApp();
                return;
            }
        }
    } catch (e) {
        console.error('Auth status check failed:', e);
    }
    showAuthOverlay();
})();
