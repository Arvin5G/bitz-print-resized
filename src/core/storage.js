// Offline persistence: localStorage for preferences + IndexedDB for photo queue.
// Safe try/catch everywhere so private browsing or quota limits never crash the app.

const PREFS_KEY = 'bitz_print_resized_prefs_v1';
const DB_NAME = 'bitz_print_resized_db';
const DB_VERSION = 1;
const STORE_NAME = 'session';

export function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function savePrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveItemsSession(items) {
  try {
    const db = await openDB();
    const clean = items.map((it) => ({
      id: it.id,
      name: it.name,
      dataUrl: it.dataUrl,
      naturalWidth: it.naturalWidth,
      naturalHeight: it.naturalHeight,
      widthMm: it.widthMm,
      heightMm: it.heightMm,
      unit: it.unit,
      lockAspect: it.lockAspect,
      copies: it.copies,
      fitMode: it.fitMode,
      cropX: it.cropX,
      cropY: it.cropY,
      rotation: it.rotation,
      presetId: it.presetId,
    }));
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(clean, 'items');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal offline persistence failure
  }
}

export async function loadItemsSession() {
  try {
    const db = await openDB();
    const data = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get('items');
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export async function clearItemsSession() {
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete('items');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }
}
