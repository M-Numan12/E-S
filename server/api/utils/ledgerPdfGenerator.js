// Customer General Ledger PDF Generator for Haji Cement Traders
// Primary engine: official PDFKit (100% compatible with iOS QuickLook, Android WhatsApp, Chrome, Adobe)
// Fallback engine: pure Node.js vector PDF 1.4 (used only if pdfkit is not installed locally)

let PDFDocument = null;
try {
  PDFDocument = require('pdfkit');
} catch (_) {
  PDFDocument = null;
}

const PAGE_W = 595.28; // A4 width in pt
const PAGE_H = 841.89; // A4 height in pt
const MARGIN_X = 28;

function sanitizeAscii(val) {
  return String(val ?? '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatBal(val) {
  const num = parseFloat(val) || 0;
  if (Math.abs(num) < 0.01) return '0';
  return `${Math.round(Math.abs(num)).toLocaleString('en-US')} ${num > 0 ? 'Dr' : 'Cr'}`;
}

function formatItemName(brand, name) {
  const b = (brand || '').trim();
  const n = (name || '').trim();
  if (!b || b === 'undefined') return n;
  if (!n) return b;
  if (n.toLowerCase().includes(b.toLowerCase())) return n;
  if (b.toLowerCase().includes(n.toLowerCase())) return b;
  return `${b} ${n}`;
}

function formatRowDate(dVal) {
  if (!dVal) return '-';
  const d = new Date(dVal);
  if (isNaN(d.getTime())) return sanitizeAscii(dVal) || '-';
  return d.toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi' });
}

function prepareLedgerRows(rows = []) {
  let totalDebit = 0;
  let totalCredit = 0;

  const prepared = (rows || []).map((row, idx) => {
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
    const isAdjustment =
      String(row.payment_type || '').toLowerCase().includes('adjustment') ||
      String(row.notes || '').toLowerCase().includes('adjustment');

    const debitVal = net > 0 ? net : 0;
    const creditVal = net < 0 ? Math.abs(net) : (paid > 0 ? paid : 0);
    totalDebit += debitVal;
    totalCredit += creditVal;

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
    const rateStr = items.length > 0 ? items.map((it) => Math.round(parseFloat(it.rate || 0)).toLocaleString('en-US')).join(', ') : '';
    const vehicles = [row.vehicle_number, row.vehicle_number2].filter(Boolean).join(', ');
    const isTransfer = row.status === 'Transfer Out' || row.status === 'Transfer In';
    const receiptNo = isTransfer ? `TRF-${row.id}` : isPayOnly ? `PYM-${row.id}` : isReturn ? `RET-${row.id}` : isAdjustment ? `ADJ-${row.id}` : `Sale#:${row.id}`;
    const rBal = parseFloat(row.running_balance || 0);

    return {
      cells: [
        String(idx + 2),
        formatRowDate(row.created_at),
        sanitizeAscii(prodStr) || '-',
        sanitizeAscii(qtyStr),
        sanitizeAscii(rateStr),
        sanitizeAscii(vehicles),
        sanitizeAscii(receiptNo),
        debitVal > 0 ? Math.round(debitVal).toLocaleString('en-US') : '',
        creditVal > 0 ? Math.round(creditVal).toLocaleString('en-US') : '',
        formatBal(rBal)
      ],
      runningBalance: rBal
    };
  });

  return { prepared, totalDebit, totalCredit };
}

/**
 * Generates an A4 General Ledger PDF using official PDFKit.
 */
function generateWithPdfKit({
  customer = {},
  rows = [],
  periodOpeningBal = 0,
  liveBalance = 0,
  fromDateDisplay = '-',
  toDateDisplay = '-',
  sentAtDisplay = '-',
  periodLabel = 'Selected Period'
}) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: MARGIN_X,
        bufferPages: true,
        autoFirstPage: true
      });

      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const cols = [
        { label: 'Sr#', w: 22, align: 'center' },
        { label: 'Date', w: 48, align: 'center' },
        { label: 'Product', w: 128, align: 'left' },
        { label: 'Qty', w: 32, align: 'center' },
        { label: 'Rate', w: 38, align: 'right' },
        { label: 'Vehicle No', w: 54, align: 'center' },
        { label: 'Receipt No', w: 45, align: 'center' },
        { label: 'Debit', w: 54, align: 'right' },
        { label: 'Credit', w: 54, align: 'right' },
        { label: 'Balance', w: 64, align: 'right' }
      ];
      let curX = MARGIN_X;
      for (const c of cols) {
        c.x = curX;
        curX += c.w;
      }
      const TABLE_W = curX - MARGIN_X; // 539 pt
      const rightEdge = MARGIN_X + TABLE_W;

      const phonesDisplay = [customer.phone, customer.phone2, customer.phone3]
        .map((p) => (p || '').trim())
        .filter(Boolean)
        .join(' / ') || '-';

      const drawHeader = (isFirst) => {
        let topY = 26;
        if (isFirst) {
          doc.fillColor('#000000').font('Helvetica-Bold').fontSize(15)
            .text('HAJI CEMENT TRADERS', MARGIN_X, topY, { lineBreak: false });
          doc.fillColor('#222222').font('Helvetica-Bold').fontSize(9.5)
            .text(`GENERAL LEDGER (${sanitizeAscii(periodLabel)})`, MARGIN_X, topY + 18, { lineBreak: false });

          const infoStartY = topY + 35;
          const labelW = 86;
          const custRows = [
            ['Customer Name:', sanitizeAscii(customer.name || 'Customer'), true],
            ['Customer Address:', sanitizeAscii(customer.address || '-'), false],
            ['Contact No:', sanitizeAscii(phonesDisplay), false],
            ['CNIC No:', sanitizeAscii(customer.cnic || '-'), false]
          ];
          custRows.forEach(([lbl, val, isBold], i) => {
            const y = infoStartY + i * 13;
            doc.fillColor('#000000').font('Helvetica-Bold').fontSize(8.5)
              .text(lbl, MARGIN_X, y, { width: labelW, lineBreak: false });
            doc.font(isBold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5)
              .text(val, MARGIN_X + labelW, y, { width: 215, ellipsis: true, lineBreak: false });
          });

          // Right side shop info + dates
          doc.fillColor('#333333').font('Helvetica').fontSize(8)
            .text('Tariq Mehmood: 0300-8485288 | Adeel: 0304-4556294', MARGIN_X, topY + 2, { width: TABLE_W, align: 'right', lineBreak: false });
          doc.fontSize(7.5)
            .text('Lahore - Sheikhupura - Faisalabad Rd, Kot Abdul Malik, 39250', MARGIN_X, topY + 13, { width: TABLE_W, align: 'right', lineBreak: false });

          const metaLabelX = rightEdge - 165;
          const metaRows = [
            ['From Date:', sanitizeAscii(fromDateDisplay || '-'), false],
            ['To Date:', sanitizeAscii(toDateDisplay || '-'), false],
            ['Sent On:', sanitizeAscii(sentAtDisplay || '-'), false],
            ['Opening:', `Rs. ${(parseFloat(periodOpeningBal) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, true]
          ];
          metaRows.forEach(([lbl, val, isBold], i) => {
            const y = infoStartY + i * 13;
            doc.fillColor('#000000').font('Helvetica-Bold').fontSize(8.5)
              .text(lbl, metaLabelX, y, { width: 60, lineBreak: false });
            doc.font(isBold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5)
              .text(val, metaLabelX + 60, y, { width: 105, align: 'right', lineBreak: false });
          });

          const dividerY = infoStartY + 4 * 13 + 5;
          doc.moveTo(MARGIN_X, dividerY).lineTo(rightEdge, dividerY).lineWidth(1.5).strokeColor('#000000').stroke();
          return dividerY + 10;
        }

        doc.fillColor('#000000').font('Helvetica-Bold').fontSize(10)
          .text('HAJI CEMENT TRADERS - GENERAL LEDGER (Continued)', MARGIN_X, topY, { lineBreak: false });
        doc.font('Helvetica').fontSize(8)
          .text(`Customer: ${sanitizeAscii(customer.name || 'Customer')} | ${sanitizeAscii(fromDateDisplay)} to ${sanitizeAscii(toDateDisplay)}`, MARGIN_X, topY + 2, { width: TABLE_W, align: 'right', lineBreak: false });
        doc.moveTo(MARGIN_X, topY + 16).lineTo(rightEdge, topY + 16).lineWidth(1).strokeColor('#000000').stroke();
        return topY + 24;
      };

      const drawTableHeader = (startY) => {
        const row1H = 15;
        const row2H = 15;
        const fullH = row1H + row2H;

        // Top shading
        doc.save();
        doc.rect(MARGIN_X, startY, TABLE_W, row1H).fill('#e5e7eb');
        const descX = cols[2].x;
        const descW = cols[2].w + cols[3].w + cols[4].w + cols[5].w + cols[6].w;
        doc.rect(descX, startY + row1H, descW, row2H).fill('#f3f4f6');
        [0, 1, 7, 8, 9].forEach((idx) => {
          doc.rect(cols[idx].x, startY, cols[idx].w, fullH).fill('#e5e7eb');
        });
        doc.restore();

        // Borders & text
        doc.lineWidth(0.6).strokeColor('#000000').fillColor('#000000');
        [0, 1, 7, 8, 9].forEach((idx) => {
          const c = cols[idx];
          doc.rect(c.x, startY, c.w, fullH).stroke();
          doc.font('Helvetica-Bold').fontSize(8)
            .text(c.label, c.x + 2, startY + 11, { width: c.w - 4, align: 'center', lineBreak: false });
        });

        doc.rect(descX, startY, descW, row1H).stroke();
        doc.font('Helvetica-Bold').fontSize(8)
          .text('DESCRIPTION', descX, startY + 4, { width: descW, align: 'center', lineBreak: false });

        [2, 3, 4, 5, 6].forEach((idx) => {
          const c = cols[idx];
          doc.rect(c.x, startY + row1H, c.w, row2H).stroke();
          doc.font('Helvetica-Bold').fontSize(7.5)
            .text(c.label, c.x + 2, startY + row1H + 4, { width: c.w - 4, align: 'center', lineBreak: false });
        });

        return startY + fullH;
      };

      const measureRowHeight = (cells, isBold) => {
        const padX = 3;
        let maxH = 11;
        cols.forEach((c, idx) => {
          const txt = cells[idx] || '';
          if (!txt) return;
          doc.font(isBold || idx === 9 ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5);
          const h = doc.heightOfString(txt, { width: c.w - padX * 2 });
          if (h > maxH) maxH = h;
        });
        return Math.max(18, Math.ceil(maxH) + 8);
      };

      const drawRow = (topY, cells, { isBold = false, shaded = false } = {}) => {
        const padX = 3;
        const rowH = measureRowHeight(cells, isBold);

        if (shaded) {
          doc.save().rect(MARGIN_X, topY, TABLE_W, rowH).fill('#f9fafb').restore();
        }

        doc.lineWidth(0.5).strokeColor('#000000').fillColor('#000000');
        cols.forEach((c, idx) => {
          doc.rect(c.x, topY, c.w, rowH).stroke();
          const txt = cells[idx] || '';
          if (txt) {
            doc.font(isBold || idx === 9 ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5)
              .text(txt, c.x + padX, topY + 4.5, {
                width: c.w - padX * 2,
                align: c.align
              });
          }
        });

        return topY + rowH;
      };

      const MAX_Y = PAGE_H - 48;
      let curY = drawTableHeader(drawHeader(true));

      // Row 1: Opening Balance
      curY = drawRow(
        curY,
        ['1', sanitizeAscii(fromDateDisplay || '-'), 'Opening Balance:', '', '', '', '', '', '', formatBal(periodOpeningBal)],
        { isBold: true, shaded: false }
      );

      const { prepared, totalDebit, totalCredit } = prepareLedgerRows(rows);

      prepared.forEach((item, idx) => {
        const estH = measureRowHeight(item.cells, false);
        if (curY + estH > MAX_Y) {
          doc.addPage();
          curY = drawTableHeader(drawHeader(false));
        }
        curY = drawRow(curY, item.cells, { isBold: false, shaded: idx % 2 === 1 });
      });

      // Totals Footer Row
      const footerH = 20;
      if (curY + footerH > MAX_Y) {
        doc.addPage();
        curY = drawTableHeader(drawHeader(false));
      }

      const closingVal = prepared.length > 0
        ? prepared[prepared.length - 1].runningBalance
        : (parseFloat(liveBalance) || 0);

      const labelSpanW = cols.slice(0, 7).reduce((s, c) => s + c.w, 0);
      doc.save().rect(MARGIN_X, curY, TABLE_W, footerH).fill('#e5e7eb').restore();
      doc.lineWidth(0.6).strokeColor('#000000').fillColor('#000000');

      doc.rect(MARGIN_X, curY, labelSpanW, footerH).stroke();
      doc.font('Helvetica-Bold').fontSize(8)
        .text('Totals:', MARGIN_X + 4, curY + 6, { width: labelSpanW - 10, align: 'right', lineBreak: false });

      doc.rect(cols[7].x, curY, cols[7].w, footerH).stroke();
      doc.font('Helvetica-Bold').fontSize(7.5)
        .text(`Rs. ${Math.round(totalDebit).toLocaleString('en-US')}`, cols[7].x + 2, curY + 6, { width: cols[7].w - 5, align: 'right', lineBreak: false });

      doc.rect(cols[8].x, curY, cols[8].w, footerH).stroke();
      doc.font('Helvetica-Bold').fontSize(7.5)
        .text(`Rs. ${Math.round(totalCredit).toLocaleString('en-US')}`, cols[8].x + 2, curY + 6, { width: cols[8].w - 5, align: 'right', lineBreak: false });

      doc.rect(cols[9].x, curY, cols[9].w, footerH).stroke();
      doc.font('Helvetica-Bold').fontSize(7.5)
        .text(`Rs. ${formatBal(closingVal)}`, cols[9].x + 2, curY + 6, { width: cols[9].w - 5, align: 'right', lineBreak: false });

      // Page numbers on all buffered pages
      const pageRange = doc.bufferedPageRange();
      const totalPages = pageRange.count;
      for (let i = 0; i < totalPages; i++) {
        doc.switchToPage(pageRange.start + i);
        doc.fillColor('#555555').font('Helvetica').fontSize(7.5)
          .text(
            `Page ${i + 1} of ${totalPages}  |  Haji Cement Traders  |  Sent: ${sanitizeAscii(sentAtDisplay)}`,
            MARGIN_X,
            PAGE_H - 28,
            { width: TABLE_W, align: 'center', lineBreak: false }
          );
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

// Lightweight fallback PDF 1.4 generator if pdfkit is not installed locally
function generateFallbackPdf({
  customer = {},
  rows = [],
  periodOpeningBal = 0,
  liveBalance = 0,
  fromDateDisplay = '-',
  toDateDisplay = '-',
  sentAtDisplay = '-',
  periodLabel = 'Selected Period'
}) {
  const esc = (v) => sanitizeAscii(v).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const { prepared, totalDebit, totalCredit } = prepareLedgerRows(rows);
  const closingVal = prepared.length > 0 ? prepared[prepared.length - 1].runningBalance : (parseFloat(liveBalance) || 0);

  const lines = [
    'HAJI CEMENT TRADERS - GENERAL LEDGER',
    `Customer: ${customer.name || 'Customer'} | Period: ${fromDateDisplay} to ${toDateDisplay} (${periodLabel})`,
    `Sent On: ${sentAtDisplay} | Opening: Rs. ${formatBal(periodOpeningBal)}`,
    '----------------------------------------------------------------------------------------------------',
    `1 | ${fromDateDisplay} | Opening Balance | Bal: Rs. ${formatBal(periodOpeningBal)}`,
    ...prepared.slice(0, 45).map((item) => {
      const c = item.cells;
      return `${c[0]} | ${c[1]} | ${c[2].slice(0, 34)} | Qty:${c[3] || '-'} | Dr:${c[7] || '0'} | Cr:${c[8] || '0'} | Bal:${c[9]}`;
    }),
    '----------------------------------------------------------------------------------------------------',
    `TOTALS -> Debit: Rs. ${Math.round(totalDebit).toLocaleString('en-US')} | Credit: Rs. ${Math.round(totalCredit).toLocaleString('en-US')} | Balance: Rs. ${formatBal(closingVal)}`
  ];

  const streamOps = lines.map((line, i) => {
    const y = (805 - i * 14).toFixed(2);
    const font = (i === 0 || i === lines.length - 1) ? '/F2' : '/F1';
    const sz = i === 0 ? 12 : 8.5;
    return `BT ${font} ${sz} Tf 28 ${y} Td (${esc(line)}) Tj ET`;
  }).join('\n');

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [5 0 R] /Count 1 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /ProcSet [/PDF /Text] /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents 6 0 R >>',
    `<< /Length ${Buffer.byteLength(streamOps, 'latin1')} >>\nstream\n${streamOps}\nendstream`
  ];

  const chunks = [];
  let offset = 0;
  const push = (s) => {
    const b = Buffer.from(s, 'latin1');
    chunks.push(b);
    offset += b.length;
  };
  push('%PDF-1.4\n');
  const offsets = [0];
  objects.forEach((obj, i) => {
    offsets.push(offset);
    push(`${i + 1} 0 obj\n${obj}\nendobj\n`);
  });
  const xref = offset;
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= objects.length; i++) {
    push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(chunks);
}

async function generateCustomerLedgerPdfBuffer(payload) {
  if (PDFDocument) {
    return {
      buffer: await generateWithPdfKit(payload),
      engine: 'pdfkit'
    };
  }
  return {
    buffer: generateFallbackPdf(payload),
    engine: 'fallback'
  };
}

module.exports = { generateCustomerLedgerPdfBuffer };
