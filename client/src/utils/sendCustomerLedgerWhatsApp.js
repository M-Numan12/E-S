// Shared Customer Ledger Instant WhatsApp Sender
// Sends structured ledgerPayload to backend so server generates a crisp, multi-page vector PDF (never blank!)
import { formatDate, formatDateTime } from './dateUtils';

const API_BASE_URL = process.env.REACT_APP_API_URL
  ? `${process.env.REACT_APP_API_URL}/api`
  : 'https://erp-backend-3rf8.onrender.com/api';

const getPeriodLabel = (filterKey) => {
  switch (String(filterKey || '').toLowerCase()) {
    case 'today': return 'Today';
    case 'yesterday': return 'Yesterday';
    case 'week': return 'Last 7 Days';
    case 'month': return 'This Month';
    case 'custom': return 'Custom Range';
    case 'all': return 'All Time';
    default: return 'Selected Period';
  }
};

const formatBalWithSign = (val) => {
  const num = parseFloat(val) || 0;
  if (Math.abs(num) < 0.01) return '0';
  return `${Math.round(Math.abs(num)).toLocaleString()} ${num > 0 ? 'Dr' : 'Cr'}`;
};

export async function sendCustomerLedgerWhatsApp({
  customer,
  rows = [],
  periodOpeningBal = 0,
  liveBalance = 0,
  fromDateDisplay = '',
  toDateDisplay = '',
  filterKey = 'today'
}) {
  if (!customer) {
    throw new Error('Customer details missing.');
  }

  const allPhones = [customer.phone, customer.phone2, customer.phone3]
    .map((p) => (p || '').trim())
    .filter(Boolean);

  if (allPhones.length === 0) {
    throw new Error(`${customer.name || 'Customer'} ka koi phone number save nahi hai.`);
  }

  const now = new Date();
  const sentAtDisplay = formatDateTime(now);
  const periodLabel = getPeriodLabel(filterKey);
  const effectiveFrom = fromDateDisplay || formatDate(now);
  const effectiveTo = toDateDisplay || formatDate(now);

  const totalDebit = (rows || []).reduce(
    (sum, r) => sum + (parseFloat(r.net_amount) > 0 ? parseFloat(r.net_amount) : 0),
    0
  );
  const totalCredit = (rows || []).reduce((sum, r) => {
    const net = parseFloat(r.net_amount) || 0;
    const paid = parseFloat(r.paid_amount) || 0;
    return sum + (net < 0 ? Math.abs(net) : (paid > 0 ? paid : 0));
  }, 0);

  const safeCustName = String(customer.name || 'Customer').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const safeDateTag = `${effectiveFrom}_to_${effectiveTo}`.replace(/[^0-9a-zA-Z_-]+/g, '-');
  const filename = `Ledger_${safeCustName}_${safeDateTag}.pdf`;

  const liveNum = parseFloat(liveBalance) || 0;
  const liveStatus = liveNum > 0 ? 'Receivable' : liveNum < 0 ? 'Advance' : 'Clear';
  const periodRangeText = effectiveFrom === effectiveTo
    ? `${effectiveFrom} (${periodLabel})`
    : `${effectiveFrom} to ${effectiveTo} (${periodLabel})`;

  const entryLines = (rows || []).slice(0, 20).map((r, idx) => {
    let items = [];
    try { items = typeof r.items === 'string' ? JSON.parse(r.items) : (r.items || []); } catch (_) { items = []; }
    const net = parseFloat(r.net_amount) || 0;
    const paid = parseFloat(r.paid_amount) || 0;
    const dr = net > 0 ? Math.round(net).toLocaleString() : '0';
    const cr = net < 0 ? Math.round(Math.abs(net)).toLocaleString() : (paid > 0 ? Math.round(paid).toLocaleString() : '0');
    const desc = items.length > 0
      ? items.map((it) => `${it.name || it.product_name || 'Item'} x${Math.abs(parseFloat(it.qty || 0))}`).join(', ')
      : (net < 0 ? 'Sale Return' : (r.notes || `Cash Receive${r.payment_type && r.payment_type !== 'Cash' ? ` (${r.payment_type})` : ''}`));
    const dt = r.created_at ? formatDate(r.created_at) : effectiveFrom;
    return `${idx + 1}. ${dt} | ${desc} | Dr: ${dr} | Cr: ${cr} | Bal: ${formatBalWithSign(r.running_balance)}`;
  });

  const entriesBlock = entryLines.length > 0
    ? `\n*Entries:*\n${entryLines.join('\n')}${rows.length > 20 ? `\n...and ${rows.length - 20} more in attached PDF` : ''}\n`
    : '';

  const caption = `🌟 *HAJI CEMENT TRADERS* 🌟\n` +
    `-----------------------------------------\n` +
    `🧾 *GENERAL LEDGER STATEMENT*\n\n` +
    `*Customer:* ${customer.name || 'Customer'}\n` +
    `*Period:* ${periodRangeText}\n` +
    `*Sent On:* ${sentAtDisplay}\n` +
    `*Records in Period:* ${(rows || []).length}\n\n` +
    `*Opening Balance:* Rs. ${formatBalWithSign(periodOpeningBal)}\n` +
    entriesBlock +
    `*Total Debit (Billed):* Rs. ${Math.round(totalDebit).toLocaleString()}\n` +
    `*Total Credit (Paid):* Rs. ${Math.round(totalCredit).toLocaleString()}\n` +
    `-----------------------------------------\n` +
    `💰 *Current Live Balance:* Rs. ${Math.round(Math.abs(liveNum)).toLocaleString()} (${liveStatus})\n\n` +
    `THANK YOU FOR YOUR TRUST ❤️`;

  const compactRows = (rows || []).map((r) => ({
    id: r.id,
    created_at: r.created_at,
    items: r.items,
    net_amount: r.net_amount,
    paid_amount: r.paid_amount,
    payment_type: r.payment_type,
    vehicle_number: r.vehicle_number,
    vehicle_number2: r.vehicle_number2,
    notes: r.notes,
    description: r.description,
    running_balance: r.running_balance
  }));

  const token = localStorage.getItem('token') || sessionStorage.getItem('token');
  const res = await fetch(`${API_BASE_URL}/sales/send-ledger`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      customerId: customer.id,
      to: allPhones.join(', '),
      filename,
      caption,
      summaryText: caption,
      ledgerPayload: {
        customer: {
          id: customer.id,
          name: customer.name,
          address: customer.address,
          phone: customer.phone,
          phone2: customer.phone2,
          phone3: customer.phone3,
          cnic: customer.cnic,
          balance: customer.balance
        },
        rows: compactRows,
        periodOpeningBal,
        liveBalance: liveNum,
        fromDateDisplay: effectiveFrom,
        toDateDisplay: effectiveTo,
        sentAtDisplay,
        periodLabel
      }
    })
  });

  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'WhatsApp par ledger send nahi ho saka.');
  }

  // If no live WhatsApp gateway key is active on backend, open WhatsApp directly with full summary + PDF link
  if (!data.deliveredDirectly && Array.isArray(data.sentTo) && data.sentTo.length > 0) {
    const textWithLink = data.fileUrl
      ? `${caption}\n\n📄 *Full Ledger PDF:*\n${data.fileUrl}`
      : caption;
    const waUrl = `https://api.whatsapp.com/send?phone=${data.sentTo[0]}&text=${encodeURIComponent(textWithLink)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  }

  return data;
}
