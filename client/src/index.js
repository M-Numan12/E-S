import React from 'react';
import ReactDOM from 'react-dom/client';
import "primereact/resources/themes/lara-light-blue/theme.css";     
import "primereact/resources/primereact.min.css";
import "primeicons/primeicons.css";                                         
import "primeflex/primeflex.css";
import './index.css';
import App from './App';
import reportWebVitals from './reportWebVitals';
import { PrimeReactProvider } from 'primereact/api';
import { getCachedResponse, setCachedResponse, enqueueRequest } from './services/offlineStore';

// Purge any stale local data caches on startup so screens always show fresh DB data
try {
  Object.keys(localStorage).forEach((k) => {
    if (k.startsWith('cache_')) localStorage.removeItem(k);
  });
  Object.keys(sessionStorage).forEach((k) => {
    if (k.startsWith('cache_')) sessionStorage.removeItem(k);
  });
} catch (_) {}

// Centralized Live API redirect, DB-first no-cache fetch, and 401 response handling
const originalFetch = window.fetch;
window.fetch = async function (url, options) {
  if (typeof url === 'string' && url.includes('https://erp-backend-3rf8.onrender.com')) {
    const apiURL = process.env.REACT_APP_API_URL || 'https://erp-backend-3rf8.onrender.com';
    url = url.replace('https://erp-backend-3rf8.onrender.com', apiURL);
  }

  options = options ? { ...options } : {};
  const method = (options.method || 'GET').toUpperCase();
  if (typeof url === 'string' && url.includes('/api/') && method === 'GET' && !options.cache) {
    options.cache = 'no-store';
  }

  // Auto-inject or correct the Authorization token from sessionStorage if localStorage token is missing/null
  const token = localStorage.getItem('token') || sessionStorage.getItem('token');
  if (token) {
    if (!options.headers) {
      options.headers = {};
    }
    
    if (options.headers instanceof Headers) {
      const auth = options.headers.get('Authorization');
      if (!auth || auth === 'Bearer null' || auth === 'Bearer undefined') {
        options.headers.set('Authorization', `Bearer ${token}`);
      }
    } else if (Array.isArray(options.headers)) {
      let hasAuth = false;
      for (let i = 0; i < options.headers.length; i++) {
        if (options.headers[i][0].toLowerCase() === 'authorization') {
          const val = options.headers[i][1];
          if (val === 'Bearer null' || val === 'Bearer undefined') {
            options.headers[i][1] = `Bearer ${token}`;
          }
          hasAuth = true;
          break;
        }
      }
      if (!hasAuth) {
        options.headers.push(['Authorization', `Bearer ${token}`]);
      }
    } else if (typeof options.headers === 'object') {
      const authKey = Object.keys(options.headers).find(k => k.toLowerCase() === 'authorization');
      if (authKey) {
        const val = options.headers[authKey];
        if (!val || val === 'Bearer null' || val === 'Bearer undefined') {
          options.headers[authKey] = `Bearer ${token}`;
        }
      } else {
        options.headers['Authorization'] = `Bearer ${token}`;
      }
    }
  }

  try {
    const response = await originalFetch(url, options);
    if (response.status === 401) {
      localStorage.removeItem('token');
      sessionStorage.removeItem('token');
      const publicPaths = ['/', '/login', '/portal-admin', '/forgot'];
      if (!publicPaths.includes(window.location.pathname)) {
        window.location.href = '/';
      }
    } else if (
      response.ok &&
      typeof url === 'string' &&
      url.includes('/api/') &&
      !url.includes('/api/auth/') &&
      !url.includes('/api/sync/')
    ) {
      if (method === 'GET') {
        const apiIdx = url.indexOf('/api/');
        const cacheKey = url.slice(apiIdx + 4);
        response.clone().json().then((data) => setCachedResponse(cacheKey, data)).catch(() => {});
      } else if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
        // Broadcast local DB write confirmation so active views fetch fresh DB state immediately
        window.dispatchEvent(new CustomEvent('erp:db-sync', { detail: { source: 'local' } }));
      }
    }
    return response;
  } catch (err) {
    if (
      typeof url === 'string' &&
      url.includes('/api/') &&
      !url.includes('/api/auth/') &&
      !url.includes('/api/sync/')
    ) {
      const apiIdx = url.indexOf('/api/');
      const relUrl = url.slice(apiIdx + 4);
      if (method === 'GET') {
        const cached = await getCachedResponse(relUrl);
        if (cached !== null) {
          return new Response(JSON.stringify(cached), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
      } else if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
        let parsedBody = options.body;
        if (typeof parsedBody === 'string') {
          try { parsedBody = JSON.parse(parsedBody); } catch (e) {}
        }
        await enqueueRequest({ method: method.toLowerCase(), url: relUrl, data: parsedBody });
        return new Response(JSON.stringify({
          offlineQueued: true,
          msg: 'Saved offline. Will sync automatically when internet returns.'
        }), {
          status: 202,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    }
    throw err;
  }
};

// Lightweight Multi-User Live Sync Watcher (checks DB revision every 4s when logged in & tab visible)
(() => {
  const apiRoot = process.env.REACT_APP_API_URL || 'https://erp-backend-3rf8.onrender.com';
  let lastKnownVersion = null;
  let inFlight = false;

  const checkDbRevision = async () => {
    if (document.hidden || inFlight) return;
    const token = localStorage.getItem('token') || sessionStorage.getItem('token');
    if (!token) return;
    inFlight = true;
    try {
      const res = await originalFetch(`${apiRoot}/api/sync/version`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data && typeof data.version === 'number') {
          if (lastKnownVersion !== null && data.version !== lastKnownVersion) {
            window.dispatchEvent(new CustomEvent('erp:db-sync', { detail: { source: 'remote', version: data.version } }));
          }
          lastKnownVersion = data.version;
        }
      }
    } catch (_) {
      // Ignore transient network hiccups
    } finally {
      inFlight = false;
    }
  };

  setInterval(checkDbRevision, 4000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkDbRevision();
  });
})();

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <PrimeReactProvider>
      <App />
    </PrimeReactProvider>
  </React.StrictMode>
);

// If you want to start measuring performance in your app, pass a function
// to log results (for example: reportWebVitals(console.log))
// or send to an analytics endpoint. Learn more: https://bit.ly/CRA-vitals
reportWebVitals();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
