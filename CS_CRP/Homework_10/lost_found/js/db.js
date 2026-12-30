/**
 * Lost & Found Vision — IndexedDB Persistence Layer
 * Stores saved items and compressed image data URLs locally in the browser.
 */

const DB_NAME = "LostAndFoundVisionDB";
const DB_VERSION = 1;
const STORE_NAME = "items";

function openDB() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("IndexedDB is not supported in this browser."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("category", "category", { unique: false });
        store.createIndex("status", "status", { unique: false });
        store.createIndex("createdAt", "createdAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Failed to open IndexedDB."));
    req.onblocked = () => reject(new Error("IndexedDB open was blocked by another tab."));
  });
}

export async function getAllItems() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error || new Error("Failed to read items from IndexedDB."));
  });
}

export async function saveItem(item) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(item);
    req.onsuccess = () => resolve(item);
    tx.onerror = () => reject(tx.error || new Error("Failed to save item to IndexedDB."));
    tx.onabort = () => reject(tx.error || new Error("Storage transaction aborted (quota may be full)."));
  });
}

export async function deleteItemById(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(id);
    req.onsuccess = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("Failed to delete item from IndexedDB."));
  });
}
