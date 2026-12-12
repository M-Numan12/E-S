const DB_NAME = 'hct_offline_db';
const DB_VERSION = 1;
const CACHE_STORE = 'cache';
const QUEUE_STORE = 'queue';

const openDB = () => {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      return reject(new Error('IndexedDB not supported'));
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(CACHE_STORE)) {
        db.createObjectStore(CACHE_STORE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        db.createObjectStore(QUEUE_STORE, { keyPath: 'id', autoIncrement: true });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

export const notifySyncState = (detail = {}) => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('offline-sync-update', { detail }));
  }
};

export const setCachedResponse = async (key, data) => {
  try {
    const db = await openDB();
    const tx = db.transaction(CACHE_STORE, 'readwrite');
    tx.objectStore(CACHE_STORE).put({ key, data, updatedAt: Date.now() });
    await new Promise((res, rej) => {
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    console.warn('Offline cache write failed:', err);
  }
};

export const getCachedResponse = async (key) => {
  try {
    const db = await openDB();
    const tx = db.transaction(CACHE_STORE, 'readonly');
    const req = tx.objectStore(CACHE_STORE).get(key);
    const result = await new Promise((res, rej) => {
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
    return result ? result.data : null;
  } catch (err) {
    console.warn('Offline cache read failed:', err);
    return null;
  }
};

export const enqueueRequest = async ({ method, url, data }) => {
  const db = await openDB();
  const tx = db.transaction(QUEUE_STORE, 'readwrite');
  tx.objectStore(QUEUE_STORE).add({
    method: (method || 'post').toLowerCase(),
    url,
    data,
    createdAt: Date.now()
  });
  await new Promise((res, rej) => {
    tx.oncomplete = res;
    tx.onerror = () => rej(tx.error);
  });
  const count = await getQueueCount();
  notifySyncState({ pendingCount: count, syncing: false });
  return count;
};

export const getQueuedRequests = async () => {
  try {
    const db = await openDB();
    const tx = db.transaction(QUEUE_STORE, 'readonly');
    const req = tx.objectStore(QUEUE_STORE).getAll();
    return await new Promise((res, rej) => {
      req.onsuccess = () => res(req.result || []);
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    return [];
  }
};

export const getQueueCount = async () => {
  try {
    const db = await openDB();
    const tx = db.transaction(QUEUE_STORE, 'readonly');
    const req = tx.objectStore(QUEUE_STORE).count();
    return await new Promise((res, rej) => {
      req.onsuccess = () => res(req.result || 0);
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    return 0;
  }
};

export const removeQueuedRequest = async (id) => {
  const db = await openDB();
  const tx = db.transaction(QUEUE_STORE, 'readwrite');
  tx.objectStore(QUEUE_STORE).delete(id);
  await new Promise((res, rej) => {
    tx.oncomplete = res;
    tx.onerror = () => rej(tx.error);
  });
};

let isSyncing = false;

export const syncQueue = async (apiInstance) => {
  if (isSyncing || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return { synced: 0, remaining: await getQueueCount() };
  }

  const items = await getQueuedRequests();
  if (!items.length) {
    notifySyncState({ pendingCount: 0, syncing: false });
    return { synced: 0, remaining: 0 };
  }

  isSyncing = true;
  notifySyncState({ pendingCount: items.length, syncing: true });
  let synced = 0;

  try {
    for (const item of items) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) break;
      try {
        await apiInstance.request({
          method: item.method,
          url: item.url,
          data: item.data,
          _skipOfflineQueue: true
        });
        await removeQueuedRequest(item.id);
        synced += 1;
        const remaining = await getQueueCount();
        notifySyncState({ pendingCount: remaining, syncing: remaining > 0 });
      } catch (err) {
        // If it's a network error, stop syncing and retry later
        if (!err.response) {
          break;
        }
        // If server rejected with 4xx (e.g. validation error), drop from queue to avoid blocking
        if (err.response.status >= 400 && err.response.status < 500) {
          console.warn('Dropping invalid queued request:', item.url, err.response.status);
          await removeQueuedRequest(item.id);
          synced += 1;
        } else {
          break;
        }
      }
    }
  } finally {
    isSyncing = false;
    const remaining = await getQueueCount();
    notifySyncState({ pendingCount: remaining, syncing: false, justSynced: synced > 0 && remaining === 0 });
  }

  return { synced, remaining: await getQueueCount() };
};
