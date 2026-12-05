import React, { useState } from 'react';
import { Send, Check, Loader2 } from 'lucide-react';
import { sendCustomerLedgerWhatsApp } from '../utils/sendCustomerLedgerWhatsApp';

export default function SendLedgerWhatsAppButton({
  customer,
  rows = [],
  periodOpeningBal = 0,
  liveBalance = 0,
  fromDateDisplay = '',
  toDateDisplay = '',
  filterKey = 'today',
  compact = false
}) {
  const [sending, setSending] = useState(false);
  const [sentStatus, setSentStatus] = useState(null);

  const handleSend = async (e) => {
    e.stopPropagation();
    if (sending) return;
    setSending(true);
    setSentStatus(null);
    try {
      const result = await sendCustomerLedgerWhatsApp({
        customer,
        rows,
        periodOpeningBal,
        liveBalance,
        fromDateDisplay,
        toDateDisplay,
        filterKey
      });
      setSentStatus(result.deliveredDirectly ? 'sent' : 'opened');
      setTimeout(() => setSentStatus(null), 4000);
    } catch (err) {
      alert(err.message || 'Ledger WhatsApp par send nahi ho saka.');
    } finally {
      setSending(false);
    }
  };

  const label = sending
    ? 'Sending...'
    : sentStatus === 'sent'
      ? 'Sent on WhatsApp!'
      : sentStatus === 'opened'
        ? 'WhatsApp Opened'
        : compact
          ? 'Send Ledger'
          : 'Send Ledger';

  return (
    <button
      type="button"
      onClick={handleSend}
      disabled={sending}
      title="Selected date period ka full ledger seedha customer ke WhatsApp par send karein"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        padding: compact ? '6px 11px' : '6px 13px',
        borderRadius: '8px',
        border: '1px solid #16a34a',
        background: sentStatus ? '#15803d' : '#16a34a',
        color: '#ffffff',
        fontWeight: 700,
        fontSize: compact ? '0.78rem' : '0.84rem',
        cursor: sending ? 'wait' : 'pointer',
        opacity: sending ? 0.85 : 1,
        transition: 'all 0.15s ease',
        whiteSpace: 'nowrap'
      }}
    >
      {sending ? (
        <Loader2 size={compact ? 14 : 15} className="spin" />
      ) : sentStatus ? (
        <Check size={compact ? 14 : 15} strokeWidth={3} />
      ) : (
        <Send size={compact ? 14 : 15} />
      )}
      <span>{label}</span>
    </button>
  );
}
