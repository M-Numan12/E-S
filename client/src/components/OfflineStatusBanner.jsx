import React, { useEffect, useState } from 'react';
import { WifiOff, RefreshCw, CheckCircle2 } from 'lucide-react';
import { getQueueCount, syncQueue } from '../services/offlineStore';
import api from '../services/api';

const OfflineStatusBanner = () => {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [justSynced, setJustSynced] = useState(false);

  useEffect(() => {
    let hideTimer;
    getQueueCount().then(setPendingCount);

    const handleOnline = () => {
      setIsOnline(true);
      syncQueue(api);
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    const handleSyncUpdate = (e) => {
      const detail = e.detail || {};
      if (typeof detail.pendingCount === 'number') {
        setPendingCount(detail.pendingCount);
      }
      if (typeof detail.syncing === 'boolean') {
        setSyncing(detail.syncing);
      }
      if (detail.justSynced) {
        setJustSynced(true);
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => setJustSynced(false), 3500);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('offline-sync-update', handleSyncUpdate);

    return () => {
      clearTimeout(hideTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('offline-sync-update', handleSyncUpdate);
    };
  }, []);

  if (isOnline && pendingCount === 0 && !syncing && !justSynced) {
    return null;
  }

  let bg = '#1e293b';
  let text = '';
  let Icon = WifiOff;

  if (!isOnline) {
    bg = '#b45309';
    text = pendingCount > 0
      ? `Offline Mode — ${pendingCount} pending ${pendingCount === 1 ? 'entry' : 'entries'} saved locally`
      : 'Offline Mode — Changes will save locally';
    Icon = WifiOff;
  } else if (syncing || pendingCount > 0) {
    bg = '#0369a1';
    text = `Syncing ${pendingCount} pending ${pendingCount === 1 ? 'entry' : 'entries'} to database...`;
    Icon = RefreshCw;
  } else if (justSynced) {
    bg = '#15803d';
    text = 'All offline changes synced to database';
    Icon = CheckCircle2;
  }

  return (
    <div
      style={{
        position: 'fixed',
        bottom: '16px',
        right: '16px',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        padding: '10px 14px',
        borderRadius: '10px',
        backgroundColor: bg,
        color: '#ffffff',
        fontSize: '0.84rem',
        fontWeight: 600,
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.22)'
      }}
    >
      <Icon size={16} />
      <span>{text}</span>
    </div>
  );
};

export default OfflineStatusBanner;
