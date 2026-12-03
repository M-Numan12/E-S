const KEY = 'erp_device_id_v1';
let memoryFallbackId = null;

const generateUUIDv4 = () => {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

export const getDeviceId = () => {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  let id = null;

  try {
    id = localStorage.getItem(KEY);
  } catch (e) {}

  if (!id || !uuidRegex.test(id)) {
    try {
      id = sessionStorage.getItem(KEY);
    } catch (e) {}
  }

  if (!id || !uuidRegex.test(id)) {
    id = memoryFallbackId || generateUUIDv4();
    memoryFallbackId = id;
    try {
      localStorage.setItem(KEY, id);
    } catch (e) {
      try {
        sessionStorage.setItem(KEY, id);
      } catch (e2) {}
    }
  }

  return id;
};
