(function () {
  'use strict';
  const prefix = 'offcut-replay.library.v1:';

  function validate(record) {
    const { key, name, material, width, height, rate } = record || {};
    if (![key, name, material].every(value => typeof value === 'string' && value.trim())) {
      throw new Error('The remnant needs a source plan, a name and a material.');
    }
    if (![width, height].every(value => Number.isFinite(value) && value > 0)) {
      throw new Error('The remnant must have a positive, finite width and height.');
    }
    if (!Number.isFinite(rate) || rate < 0) throw new Error('Enter a valid material rate.');
    const checked = { key: key.trim(), name: name.trim(), material: material.trim(), width, height, rate };
    if (typeof record.rootStockId === 'string' && record.rootStockId.trim()) checked.rootStockId = record.rootStockId.trim();
    return checked;
  }

  function decode(value, key) {
    if (!value) return null;
    try {
      const saved = JSON.parse(value);
      const record = validate(saved.record);
      if (record.key !== key || !Number.isFinite(saved.savedAt)) return null;
      return { record, savedAt: saved.savedAt };
    } catch {
      return null;
    }
  }

  function createLibrary(getStorage) {
    let activeDialog;
    function withStorage(work) {
      try {
        return work(getStorage());
      } catch (error) {
        const message = error?.name === 'QuotaExceededError'
          ? 'The library is full. Free some browser storage and save again.'
          : 'The offcut library is unavailable. Allow local storage for this browser and try again.';
        throw new Error(message, { cause: error });
      }
    }
    function save(input) {
      const record = validate(input);
      return withStorage(storage => {
        const storageKey = prefix + record.key;
        if (decode(storage.getItem(storageKey), record.key)) return false;
        storage.setItem(storageKey, JSON.stringify({ record, savedAt: Date.now() }));
        return true;
      });
    }
    function list() {
      return withStorage(storage => {
        const saved = [];
        for (let i = 0; i < storage.length; i++) {
          const storageKey = storage.key(i);
          if (!storageKey?.startsWith(prefix)) continue;
          const item = decode(storage.getItem(storageKey), storageKey.slice(prefix.length));
          if (item) saved.push(item);
        }
        saved.sort((a, b) => b.savedAt - a.savedAt || a.record.key.localeCompare(b.record.key));
        return saved.map(item => item.record);
      });
    }
    function remove(key) {
      return withStorage(storage => {
        const storageKey = prefix + String(key).trim();
        if (storage.getItem(storageKey) === null) return false;
        storage.removeItem(storageKey);
        return true;
      });
    }

    function open(onUse) {
      if (activeDialog?.open) activeDialog.close();
      const opener = document.activeElement;
      const dialog = document.createElement('dialog');
      dialog.className = 'ocl-modal';
      dialog.setAttribute('aria-labelledby', 'ocl-title');
      dialog.innerHTML = `
        <div class="ocl-heading"><h2 id="ocl-title">Offcut library</h2>
          <button type="button" class="ocl-close" aria-label="Close offcut library">×</button></div>
        <ul aria-label="Saved remnants"></ul>
        <p class="ocl-empty" hidden>No saved offcuts yet. Save a reusable rectangle from a cutting layout to use it in another plan.</p>
        <p class="ocl-feedback" role="status"></p>`;
      const close = dialog.querySelector('.ocl-close');
      const items = dialog.querySelector('ul');
      const empty = dialog.querySelector('.ocl-empty');
      const status = dialog.querySelector('[role="status"]');
      function draw() {
        items.replaceChildren();
        empty.hidden = true;
        let records;
        try { records = list(); }
        catch (error) { status.textContent = error.message; return; }
        empty.hidden = records.length !== 0;
        const dimension = n => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
        records.forEach((record, i) => {
          const row = document.createElement('li');
          row.innerHTML = `
            <span class="ocl-shape" aria-hidden="true"><i></i></span>
            <div class="ocl-details"><strong></strong><span></span></div>
            <div class="ocl-actions"><button type="button" class="ocl-use">Use</button><button type="button" class="ocl-remove">Remove</button></div>`;
          row.querySelector('strong').textContent = record.name;
          row.querySelector('.ocl-details span').textContent = record.material + ' · ' + dimension(record.width) + ' × ' + dimension(record.height) + ' mm';
          const icon = row.querySelector('.ocl-shape i');
          const size = Math.max(record.width, record.height);
          icon.style.width = Math.max(3, 25 * record.width / size) + 'px';
          icon.style.height = Math.max(3, 25 * record.height / size) + 'px';
          const use = row.querySelector('.ocl-use');
          use.setAttribute('aria-label', 'Use ' + record.name);
          use.addEventListener('click', () => {
            dialog.close();
            onUse(record);
          });
          const discard = row.querySelector('.ocl-remove');
          discard.setAttribute('aria-label', 'Remove ' + record.name);
          discard.addEventListener('click', () => {
            try {
              remove(record.key);
              status.textContent = record.name + ' removed.';
              draw();
              const next = items.querySelectorAll('.ocl-use');
              (next[Math.min(i, next.length - 1)] || close).focus();
            } catch (error) { status.textContent = error.message; }
          });
          items.appendChild(row);
        });
      }
      function otherTabChanged(event) {
        if (event.key !== null && !event.key?.startsWith(prefix)) return;
        status.textContent = '';
        draw();
      }
      close.addEventListener('click', () => dialog.close());
      dialog.addEventListener('close', () => {
        window.removeEventListener('storage', otherTabChanged);
        dialog.remove();
        if (activeDialog === dialog) {
          activeDialog = null;
          if (document.activeElement === document.body) opener?.focus();
        }
      }, { once: true });
      window.addEventListener('storage', otherTabChanged);
      activeDialog = dialog;
      document.body.appendChild(dialog);
      draw();
      dialog.showModal();
      close.focus();
    }
    return { save, list, remove, open };
  }
  if (typeof window !== 'undefined') window.OffcutLibrary = createLibrary(() => window.localStorage);
  if (typeof module === 'object' && module.exports) module.exports = { createLibrary };
})();
