// Shared Customer Ledger PDF + Instant WhatsApp Sender
import { formatDate, formatDateTime } from './dateUtils';

const API_BASE_URL = process.env.REACT_APP_API_URL
  ? `${process.env.REACT_APP_API_URL}/api`
  : 'https://erp-backend-3rf8.onrender.com/api';

const escapeHtml = (val) =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const formatItemName = (brand, name) => {
  const b = (brand || '').trim();
  const n = (name || '').trim();
  if (!b || b === 'undefined') return n;
  if (!n) return b;
  const bL = b.toLowerCase();
  const nL = n.toLowerCase();
  if (nL.includes(bL)) return n;
  if (bL.includes(nL)) return b;
  return `${b} ${n}`;
};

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

const buildLedgerPrintHtml = ({
  customer,
  rows,
  periodOpeningBal,
  liveBalance,
  fromDateDisplay,
  toDateDisplay,
  sentAtDisplay,
  periodLabel,
  totalDebit,
  totalCredit
}) => {
  const phonesDisplay = [customer.phone, customer.phone2, customer.phone3]
    .map((p) => (p || '').trim())
    .filter(Boolean)
    .join(' / ') || '—';

  const bodyRowsHtml = (rows || []).map((row, idx) => {
    let items = [];
    try {
      items = typeof row.items === 'string' ? JSON.parse(row.items) : (row.items || []);
    } catch (_) {
      items = [];
    }

    const net = parseFloat(row.net_amount) || 0;
    const paid = parseFloat(row.paid_amount) || 0;
    const isPayOnly = net === 0 && paid > 0 && items.length === 0;
    const isReturn = net < 0;
    const isAdjustment = String(row.payment_type || '').toLowerCase().includes('adjustment') ||
      String(row.notes || '').toLowerCase().includes('adjustment');

    const debitVal = net > 0 ? net : 0;
    const creditVal = net < 0 ? Math.abs(net) : (paid > 0 ? paid : 0);

    let prodStr = '';
    if (items.length > 0) {
      prodStr = items.map((it) => formatItemName(it.brand, it.name || it.product_name)).join(', ');
    } else if (isAdjustment) {
      prodStr = row.notes || row.description || 'LEDGER ADJUSTMENT';
    } else if (isReturn) {
      prodStr = row.notes || 'SALE RETURN';
    } else {
      prodStr = `CASH RECEIVE${row.payment_type && row.payment_type !== 'Cash' ? ` (${row.payment_type})` : ''}`;
    }

    const qtyStr = items.length > 0 ? items.map((it) => Math.abs(parseFloat(it.qty || 0))).join(', ') : '';
    const rateStr = items.length > 0 ? items.map((it) => parseFloat(it.rate || 0).toLocaleString()).join(', ') : '';
    const vehicles = [row.vehicle_number, row.vehicle_number2].filter(Boolean).join(', ');
    const receiptNo = isPayOnly ? `PYM-${row.id}` : isReturn ? `RET-${row.id}` : isAdjustment ? `ADJ-${row.id}` : `Sale#:${row.id}`;
    const rBal = parseFloat(row.running_balance || 0);
    const rowDate = row.created_at ? formatDate(row.created_at) : '—';
    const bgStyle = idx % 2 === 1 ? 'background:#f9fafb;' : '';

    return `
      <tr style="${bgStyle}">
        <td style="border:1px solid #000;padding:4px;text-align:center;">${idx + 2}</td>
        <td style="border:1px solid #000;padding:4px;text-align:center;">${escapeHtml(rowDate)}</td>
        <td style="border:1px solid #000;padding:4px 6px;">${escapeHtml(prodStr)}</td>
        <td style="border:1px solid #000;padding:4px;text-align:center;">${escapeHtml(qtyStr)}</td>
        <td style="border:1px solid #000;padding:4px;text-align:right;">${escapeHtml(rateStr)}</td>
        <td style="border:1px solid #000;padding:4px;text-align:center;">${escapeHtml(vehicles)}</td>
        <td style="border:1px solid #000;padding:4px;text-align:center;">${escapeHtml(receiptNo)}</td>
        <td style="border:1px solid #000;padding:4px 6px;text-align:right;">${debitVal > 0 ? Math.round(debitVal).toLocaleString() : ''}</td>
        <td style="border:1px solid #000;padding:4px 6px;text-align:right;">${creditVal > 0 ? Math.round(creditVal).toLocaleString() : ''}</td>
        <td style="border:1px solid #000;padding:4px 6px;text-align:right;font-weight:700;">${escapeHtml(formatBalWithSign(rBal))}</td>
      </tr>
    `;
  }).join('');

  const closingVal = rows && rows.length > 0
    ? parseFloat(rows[rows.length - 1].running_balance || 0)
    : (parseFloat(liveBalance) || 0);

  return `
    <div style="padding:14px;color:#000;font-family:Arial,Helvetica,sans-serif;background:#fff;width:100%;box-sizing:border-box;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #000;padding-bottom:10px;margin-bottom:10px;">
        <div>
          <h2 style="margin:0;font-size:18px;font-weight:800;letter-spacing:0.03em;">HAJI CEMENT TRADERS</h2>
          <div style="font-size:12.5px;font-weight:700;color:#222;margin:2px 0 8px;">GENERAL LEDGER (${escapeHtml(periodLabel)})</div>
          <table style="border-collapse:collapse;font-size:11.5px;line-height:1.45;">
            <tbody>
              <tr><td style="font-weight:700;padding-right:10px;">Customer Name:</td><td style="font-weight:700;">${escapeHtml(customer.name || 'Customer')}</td></tr>
              <tr><td style="font-weight:700;padding-right:10px;">Customer Address:</td><td>${escapeHtml(customer.address || '—')}</td></tr>
              <tr><td style="font-weight:700;padding-right:10px;">Contact No:</td><td>${escapeHtml(phonesDisplay)}</td></tr>
              <tr><td style="font-weight:700;padding-right:10px;">CNIC No:</td><td>${escapeHtml(customer.cnic || '—')}</td></tr>
            </tbody>
          </table>
        </div>
        <div style="text-align:right;font-size:11.5px;">
          <div style="font-size:10.5px;color:#333;margin-bottom:6px;line-height:1.4;">
            <div>Tariq Mehmood: 0300-8485288 | Adeel: 0304-4556294</div>
            <div>Lahore - Sheikhupura - Faisalabad Rd, Kot Abdul Malik, 39250</div>
          </div>
          <table style="border-collapse:collapse;margin-left:auto;font-size:11.5px;line-height:1.45;">
            <tbody>
              <tr><td style="font-weight:700;padding-right:12px;text-align:left;">From Date:</td><td style="text-align:right;">${escapeHtml(fromDateDisplay)}</td></tr>
              <tr><td style="font-weight:700;padding-right:12px;text-align:left;">To Date:</td><td style="text-align:right;">${escapeHtml(toDateDisplay)}</td></tr>
              <tr><td style="font-weight:700;padding-right:12px;text-align:left;">Sent On:</td><td style="text-align:right;">${escapeHtml(sentAtDisplay)}</td></tr>
              <tr><td style="font-weight:700;padding-right:12px;text-align:left;padding-top:3px;">Opening:</td><td style="text-align:right;font-weight:700;padding-top:3px;">Rs. ${(parseFloat(periodOpeningBal) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;font-size:10.5px;margin-top:6px;">
        <thead>
          <tr style="background:#e5e7eb;">
            <th rowspan="2" style="border:1px solid #000;padding:4px 3px;text-align:center;width:30px;">Sr#</th>
            <th rowspan="2" style="border:1px solid #000;padding:4px 3px;text-align:center;width:66px;">Date</th>
            <th colspan="5" style="border:1px solid #000;padding:4px;text-align:center;letter-spacing:0.06em;">DESCRIPTION</th>
            <th rowspan="2" style="border:1px solid #000;padding:4px 5px;text-align:right;width:68px;">Debit</th>
            <th rowspan="2" style="border:1px solid #000;padding:4px 5px;text-align:right;width:68px;">Credit</th>
            <th rowspan="2" style="border:1px solid #000;padding:4px 5px;text-align:right;width:78px;">Balance</th>
          </tr>
          <tr style="background:#f3f4f6;">
            <th style="border:1px solid #000;padding:4px 5px;text-align:left;">Product</th>
            <th style="border:1px solid #000;padding:4px 3px;text-align:center;width:40px;">Qty</th>
            <th style="border:1px solid #000;padding:4px 3px;text-align:right;width:52px;">Rate</th>
            <th style="border:1px solid #000;padding:4px 4px;text-align:center;width:72px;">Vehicle No</th>
            <th style="border:1px solid #000;padding:4px 4px;text-align:center;width:66px;">Receipt No</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style="border:1px solid #000;padding:4px;text-align:center;">1</td>
            <td style="border:1px solid #000;padding:4px;text-align:center;">${escapeHtml(fromDateDisplay)}</td>
            <td style="border:1px solid #000;padding:4px 6px;font-weight:700;">Opening Balance:</td>
            <td style="border:1px solid #000;padding:4px;"></td>
            <td style="border:1px solid #000;padding:4px;"></td>
            <td style="border:1px solid #000;padding:4px;"></td>
            <td style="border:1px solid #000;padding:4px;"></td>
            <td style="border:1px solid #000;padding:4px;"></td>
            <td style="border:1px solid #000;padding:4px;"></td>
            <td style="border:1px solid #000;padding:4px 6px;text-align:right;font-weight:700;">${escapeHtml(formatBalWithSign(periodOpeningBal))}</td>
          </tr>
          ${bodyRowsHtml}
        </tbody>
        <tfoot>
          <tr style="background:#e5e7eb;font-weight:800;">
            <td colspan="7" style="border:1px solid #000;padding:5px 8px;text-align:right;">Totals:</td>
            <td style="border:1px solid #000;padding:5px 6px;text-align:right;">Rs. ${Math.round(totalDebit).toLocaleString()}</td>
            <td style="border:1px solid #000;padding:5px 6px;text-align:right;">Rs. ${Math.round(totalCredit).toLocaleString()}</td>
            <td style="border:1px solid #000;padding:5px 6px;text-align:right;">Rs. ${escapeHtml(formatBalWithSign(closingVal))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  `;
};

const generatePdfBase64FromHtml = async (htmlString, filename) => {
  if (typeof window === 'undefined' || !window.html2pdf) {
    return null;
  }
  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-99999px';
  container.style.top = '0';
  container.style.width = '780px';
  container.style.background = '#ffffff';
  container.innerHTML = htmlString;
  document.body.appendChild(container);

  try {
    const dataUri = await window.html2pdf()
      .set({
        margin: [6, 6, 6, 6],
        filename,
        image: { type: 'jpeg', quality: 0.96 },
        html2canvas: { scale: 2, useCORS: true, logging: false },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
      })
      .from(container)
      .outputPdf('datauristring');
    return dataUri;
  } finally {
    try {
      document.body.removeChild(container);
    } catch (_) {}
  }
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

  const htmlString = buildLedgerPrintHtml({
    customer,
    rows,
    periodOpeningBal,
    liveBalance,
    fromDateDisplay: effectiveFrom,
    toDateDisplay: effectiveTo,
    sentAtDisplay,
    periodLabel,
    totalDebit,
    totalCredit
  });

  let pdfBase64 = null;
  try {
    pdfBase64 = await generatePdfBase64FromHtml(htmlString, filename);
  } catch (pdfErr) {
    console.warn('PDF generation fallback to text statement:', pdfErr);
  }

  const liveNum = parseFloat(liveBalance) || 0;
  const liveStatus = liveNum > 0 ? 'Receivable' : liveNum < 0 ? 'Advance' : 'Clear';
  const periodRangeText = effectiveFrom === effectiveTo
    ? `${effectiveFrom} (${periodLabel})`
    : `${effectiveFrom} to ${effectiveTo} (${periodLabel})`;

  const caption = `🌟 *HAJI CEMENT TRADERS* 🌟\n` +
    `-----------------------------------------\n` +
    `🧾 *GENERAL LEDGER STATEMENT*\n\n` +
    `*Customer:* ${customer.name || 'Customer'}\n` +
    `*Period:* ${periodRangeText}\n` +
    `*Sent On:* ${sentAtDisplay}\n` +
    `*Records in Period:* ${(rows || []).length}\n\n` +
    `*Opening Balance:* Rs. ${formatBalWithSign(periodOpeningBal)}\n` +
    `*Total Debit (Billed):* Rs. ${Math.round(totalDebit).toLocaleString()}\n` +
    `*Total Credit (Paid):* Rs. ${Math.round(totalCredit).toLocaleString()}\n` +
    `-----------------------------------------\n` +
    `💰 *Current Live Balance:* Rs. ${Math.round(Math.abs(liveNum)).toLocaleString()} (${liveStatus})\n\n` +
    `THANK YOU FOR YOUR TRUST ❤️`;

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
      document: pdfBase64,
      filename,
      caption,
      summaryText: caption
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
