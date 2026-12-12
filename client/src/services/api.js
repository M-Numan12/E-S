import axios from 'axios';
import {
  getCachedResponse,
  setCachedResponse,
  enqueueRequest,
  syncQueue
} from './offlineStore';

const api = axios.create({
  baseURL: process.env.REACT_APP_API_URL ? `${process.env.REACT_APP_API_URL}/api` : 'https://erp-backend-3rf8.onrender.com/api',
  headers: {
    'Content-Type': 'application/json'
  }
});

const isAuthOrSyncUrl = (url = '') =>
  url.includes('/auth/') || url.includes('/sync/version');

const getCacheKey = (config) => {
  const params = config.params ? JSON.stringify(config.params) : '';
  return `${config.url || ''}${params ? `?${params}` : ''}`;
};

// Add a request interceptor to attach the JWT token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token') || sessionStorage.getItem('token');
    if (token) {
      config.headers['Authorization'] = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Add a response interceptor for auth handling + offline cache/queue fallback
api.interceptors.response.use(
  (response) => {
    const method = (response.config?.method || 'get').toLowerCase();
    if (method === 'get' && !isAuthOrSyncUrl(response.config?.url)) {
      setCachedResponse(getCacheKey(response.config), response.data);
    }
    return response;
  },
  async (error) => {
    if (error.response && error.response.status === 401) {
      localStorage.removeItem('token');
      sessionStorage.removeItem('token');
      return Promise.reject(error);
    }

    const config = error.config || {};
    const method = (config.method || 'get').toLowerCase();
    const isNetworkError = !error.response || (typeof navigator !== 'undefined' && !navigator.onLine);

    if (isNetworkError && !config._skipOfflineQueue && !isAuthOrSyncUrl(config.url)) {
      if (method === 'get') {
        const cached = await getCachedResponse(getCacheKey(config));
        if (cached !== null) {
          return Promise.resolve({
            data: cached,
            status: 200,
            statusText: 'OK (Offline Cache)',
            headers: {},
            config,
            fromOfflineCache: true
          });
        }
      } else if (['post', 'put', 'patch', 'delete'].includes(method)) {
        let parsedData = config.data;
        if (typeof parsedData === 'string') {
          try {
            parsedData = JSON.parse(parsedData);
          } catch (e) {}
        }
        await enqueueRequest({
          method,
          url: config.url,
          data: parsedData
        });
        return Promise.resolve({
          data: {
            offlineQueued: true,
            msg: 'Saved offline. Will sync automatically when internet returns.'
          },
          status: 202,
          statusText: 'Accepted (Offline Queue)',
          headers: {},
          config,
          fromOfflineQueue: true
        });
      }
    }

    return Promise.reject(error);
  }
);

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    syncQueue(api);
  });

  if (navigator.onLine) {
    setTimeout(() => {
      syncQueue(api);
    }, 1500);
  }
}

export default api;
