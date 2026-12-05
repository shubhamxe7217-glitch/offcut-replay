const test = require('node:test');
const assert = require('node:assert/strict');
const { createLibrary } = require('../library.js');

function memoryStore() {
  const values = new Map();
  return {
    get length() { return values.size; },
    key: i => [...values.keys()][i] ?? null,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
}
const remnant = { key: 'plan-1', name: 'Shelf remnant', material: 'Plywood', width: 175.5, height: 84, rate: 600 };

test('persists one remnant per source plan across library instances', () => {
  const store = memoryStore();
  const first = createLibrary(() => store);
  const second = createLibrary(() => store);
  assert.equal(first.save(remnant), true);
  assert.equal(second.save({ ...remnant, width: 1 }), false);
  assert.deepEqual(second.list(), [remnant]);
  assert.equal(second.save({ ...remnant, key: 'plan-2' }), true);
  assert.equal(second.remove(remnant.key), true);
  assert.equal(first.remove(remnant.key), false);
  assert.equal(first.list()[0].key, 'plan-2');
  assert.equal(first.save(remnant), true);
});

test('skips unrelated and damaged entries and can replace an unreadable record', () => {
  const store = memoryStore();
  store.setItem('another-app', 'retain me');
  store.setItem('offcut-replay.library.v1:plan-1', 'incomplete data');
  const library = createLibrary(() => store);
  assert.deepEqual(library.list(), []);
  assert.equal(library.save(remnant), true);
  assert.deepEqual(library.list(), [remnant]);
  assert.equal(store.getItem('another-app'), 'retain me');
});

test('rejects unmeasured rectangles and reports storage failures', () => {
  const denied = createLibrary(() => { throw Error('blocked'); });
  assert.throws(() => denied.save({ ...remnant, width: NaN }), /width and height/);
  assert.throws(() => denied.save(remnant), /Allow local storage/);
  assert.throws(() => denied.list(), /Allow local storage/);
  const store = memoryStore();
  store.setItem = () => { throw Object.assign(Error('quota'), { name: 'QuotaExceededError' }); };
  const full = createLibrary(() => store);
  assert.throws(() => full.save(remnant), /library is full/);
  assert.deepEqual(full.list(), []);
});
