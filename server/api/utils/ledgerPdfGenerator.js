// Pure Node.js Vector PDF 1.4 Generator for Haji Cement Traders Customer General Ledger
// Produces crisp, multi-page, small-size A4 PDFs with zero browser/html2canvas blank-page bugs.

const PAGE_W = 595.28; // A4 width in pt
const PAGE_H = 841.89; // A4 height in pt
const MARGIN_X = 28;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 539.28 pt

// Standard Helvetica character widths (in 1/1000 em) for ASCII 32..126
const HELV_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584
];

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

function escapePdfText(val) {
  return sanitizeAscii(val)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function measureText(text, fontSize, isBold = false) {
  const s = sanitizeAscii(text);
  let total = 0;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    const w = (code >= 32 && code <= 126) ? HELV_WIDTHS[code - 32] : 556;
    total += w;
  }
  return (total / 1000) * fontSize * (isBold ? 1.05 : 1.0);
}

function wrapText(text, maxWidth, fontSize, isBold = false) {
  const clean = sanitizeAscii(text);
  if (!clean) return [''];
  if (measureText(clean, fontSize, isBold) <= maxWidth) return [clean];

  const words = clean.split(' ');
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureText(candidate, fontSize, isBold) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      // If single word exceeds maxWidth, hard-break it
      if (measureText(word, fontSize, isBold) > maxWidth) {
        let part = '';
        for (const ch of word) {
          if (measureText(part + ch, fontSize, isBold) > maxWidth && part) {
            lines.push(part);
            part = ch;
          } else {
            part += ch;
          }
        }
        current = part;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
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

/**
 * Generates a crisp multi-page A4 Vector PDF Buffer for a Customer General Ledger.
 */
function generateCustomerLedgerPdfBuffer({
  customer = {},
  rows = [],
  periodOpeningBal = 0,
  liveBalance = 0,
  fromDateDisplay = '-',
  toDateDisplay = '-',
  sentAtDisplay = '-',
  periodLabel = 'Selected Period'
}) {
  const pages = [];
  let cmds = [];

  const yPdf = (topY) => (PAGE_H - topY).toFixed(2);
  const f = (n) => Number(n).toFixed(2);

  const fillRect = (x, topY, w, h, r, g, b) => {
    cmds.push(`q ${r} ${g} ${b} rg ${f(x)} ${f(PAGE_H - topY - h)} ${f(w)} ${f(h)} re f Q`);
  };

  const strokeRect = (x, topY, w, h, lw = 0.6) => {
    cmds.push(`q 0 0 0 RG ${lw} w ${f(x)} ${f(PAGE_H - topY - h)} ${f(w)} ${f(h)} re S Q`);
  };

  const drawLine = (x1, topY1, x2, topY2, lw = 0.8) => {
    cmds.push(`q 0 0 0 RG ${lw} w ${f(x1)} ${yPdf(topY1)} m ${f(x2)} ${yPdf(topY2)} l S Q`);
  };

  const drawText = (text, x, topY, size = 8, { bold = false, align = 'left', maxWidth = null, color = [0, 0, 0] } = {}) => {
    let str = sanitizeAscii(text);
    if (!str) return;
    if (maxWidth && measureText(str, size, bold) > maxWidth) {
      while (str.length > 1 && measureText(`${str}..`, size, bold) > maxWidth) {
        str = str.slice(0, -1);
      }
      str = `${str}..`;
    }
    const tw = measureText(str, size, bold);
    let drawX = x;
    if (align === 'right') drawX = x - tw;
    else if (align === 'center') drawX = x - tw / 2;

    const fontKey = bold ? '/F2' : '/F1';
    cmds.push(
      `q ${color[0]} ${color[1]} ${color[2]} rg BT ${fontKey} ${size} Tf ${f(drawX)} ${yPdf(topY)} Td (${escapePdfText(str)}) Tj ET Q`
    );
  };

  // Column definitions summing to 539 pt
  const cols = [
    { key: 'sr', label: 'Sr#', w: 22, align: 'center' },
    { key: 'date', label: 'Date', w: 48, align: 'center' },
    { key: 'product', label: 'Product', w: 128, align: 'left' },
    { key: 'qty', label: 'Qty', w: 32, align: 'center' },
    { key: 'rate', label: 'Rate', w: 38, align: 'right' },
    { key: 'vehicle', label: 'Vehicle No', w: 54, align: 'center' },
    { key: 'receipt', label: 'Receipt No', w: 45, align: 'center' },
    { key: 'debit', label: 'Debit', w: 54, align: 'right' },
    { key: 'credit', label: 'Credit', w: 54, align: 'right' },
    { key: 'balance', label: 'Balance', w: 64, align: 'right' }
  ];

  // Precompute column x positions
  let curX = MARGIN_X;
  for (const c of cols) {
    c.x = curX;
    curX += c.w;
  }
  const TABLE_W = curX - MARGIN_X; // 539 pt

  const phonesDisplay = [customer.phone, customer.phone2, customer.phone3]
    .map((p) => (p || '').trim())
    .filter(Boolean)
    .join(' / ') || '-';

  const drawPageHeader = (isFirstPage) => {
    let topY = 26;
    if (isFirstPage) {
      // Left: Brand + Customer Info
      drawText('HAJI CEMENT TRADERS', MARGIN_X, topY + 13, 15, { bold: true });
      drawText(`GENERAL LEDGER (${periodLabel})`, MARGIN_X, topY + 27, 9.5, { bold: true, color: [0.15, 0.15, 0.15] });

      const infoStartY = topY + 44;
      const labelW = 86;
      const custRows = [
        ['Customer Name:', customer.name || 'Customer', true],
        ['Customer Address:', customer.address || '-', false],
        ['Contact No:', phonesDisplay, false],
        ['CNIC No:', customer.cnic || '-', false]
      ];
      custRows.forEach(([lbl, val, isValBold], i) => {
        const y = infoStartY + i * 13;
        drawText(lbl, MARGIN_X, y, 8.5, { bold: true });
        drawText(val, MARGIN_X + labelW, y, 8.5, { bold: isValBold, maxWidth: 215 });
      });

      // Right: Shop Info + Period Dates + Opening
      const rightEdge = MARGIN_X + TABLE_W;
      drawText('Tariq Mehmood: 0300-8485288 | Adeel: 0304-4556294', rightEdge, topY + 11, 8, { align: 'right', color: [0.2, 0.2, 0.2] });
      drawText('Lahore - Sheikhupura - Faisalabad Rd, Kot Abdul Malik, 39250', rightEdge, topY + 23, 7.5, { align: 'right', color: [0.25, 0.25, 0.25] });

      const metaRows = [
        ['From Date:', fromDateDisplay, false],
        ['To Date:', toDateDisplay, false],
        ['Sent On:', sentAtDisplay, false],
        ['Opening:', `Rs. ${(parseFloat(periodOpeningBal) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, true]
      ];
      const metaLabelX = rightEdge - 155;
      metaRows.forEach(([lbl, val, isValBold], i) => {
        const y = infoStartY + i * 13;
        drawText(lbl, metaLabelX, y, 8.5, { bold: true });
        drawText(val, rightEdge, y, 8.5, { bold: isValBold, align: 'right' });
      });

      const dividerY = infoStartY + 4 * 13 + 4;
      drawLine(MARGIN_X, dividerY, rightEdge, dividerY, 1.5);
      return dividerY + 10;
    }

    // Continuation page compact header
    drawText('HAJI CEMENT TRADERS - GENERAL LEDGER (Continued)', MARGIN_X, topY + 11, 10, { bold: true });
    drawText(`Customer: ${customer.name || 'Customer'} | ${fromDateDisplay} to ${toDateDisplay}`, MARGIN_X + TABLE_W, topY + 11, 8, { align: 'right' });
    drawLine(MARGIN_X, topY + 18, MARGIN_X + TABLE_W, topY + 18, 1.0);
    return topY + 26;
  };

  const drawTableHeader = (startY) => {
    const row1H = 15;
    const row2H = 15;
    const fullH = row1H + row2H;

    // Background fills
    fillRect(MARGIN_X, startY, TABLE_W, row1H, 0.9, 0.91, 0.92);
    fillRect(cols[2].x, startY + row1H, cols[2].w + cols[3].w + cols[4].w + cols[5].w + cols[6].w, row2H, 0.95, 0.96, 0.97);

    // Rowspan-2 columns: Sr#, Date, Debit, Credit, Balance
    [0, 1, 7, 8, 9].forEach((idx) => {
      const c = cols[idx];
      fillRect(c.x, startY, c.w, fullH, 0.9, 0.91, 0.92);
      strokeRect(c.x, startY, c.w, fullH, 0.6);
      drawText(c.label, c.x + c.w / 2, startY + 18, 8, { bold: true, align: 'center' });
    });

    // DESCRIPTION spanning columns 2..6
    const descX = cols[2].x;
    const descW = cols[2].w + cols[3].w + cols[4].w + cols[5].w + cols[6].w;
    strokeRect(descX, startY, descW, row1H, 0.6);
    drawText('DESCRIPTION', descX + descW / 2, startY + 10.5, 8, { bold: true, align: 'center' });

    // Sub-columns under DESCRIPTION
    [2, 3, 4, 5, 6].forEach((idx) => {
      const c = cols[idx];
      strokeRect(c.x, startY + row1H, c.w, row2H, 0.6);
      drawText(c.label, c.x + c.w / 2, startY + row1H + 10.5, 7.5, { bold: true, align: 'center' });
    });

    return startY + fullH;
  };

  const drawTableRow = (topY, cellValues, { isBold = false, shaded = false } = {}) => {
    const fontSize = 7.5;
    const lineH = 9.5;
    const padX = 3;

    const wrappedCells = cols.map((c, idx) =>
      wrapText(cellValues[idx] || '', c.w - padX * 2, fontSize, isBold || idx === 9)
    );
    const maxLines = Math.max(1, ...wrappedCells.map((arr) => arr.length));
    const rowH = Math.max(17, maxLines * lineH + 7);

    if (shaded) {
      fillRect(MARGIN_X, topY, TABLE_W, rowH, 0.975, 0.98, 0.985);
    }

    cols.forEach((c, idx) => {
      strokeRect(c.x, topY, c.w, rowH, 0.5);
      const lines = wrappedCells[idx];
      const cellBold = isBold || idx === 9;
      lines.forEach((line, li) => {
        const textY = topY + 11 + li * lineH;
        if (c.align === 'center') {
          drawText(line, c.x + c.w / 2, textY, fontSize, { bold: cellBold, align: 'center' });
        } else if (c.align === 'right') {
          drawText(line, c.x + c.w - padX, textY, fontSize, { bold: cellBold, align: 'right' });
        } else {
          drawText(line, c.x + padX, textY, fontSize, { bold: cellBold, align: 'left' });
        }
      });
    });

    return topY + rowH;
  };

  const startNewPage = (isFirst) => {
    if (!isFirst) {
      pages.push(cmds);
      cmds = [];
    }
    const headerBottom = drawPageHeader(isFirst);
    return drawTableHeader(headerBottom);
  };

  // Start Page 1
  let curY = startNewPage(true);
  const MAX_Y = PAGE_H - 46;

  // Row 1: Opening Balance
  curY = drawTableRow(
    curY,
    ['1', fromDateDisplay || '-', 'Opening Balance:', '', '', '', '', '', '', formatBal(periodOpeningBal)],
    { isBold: true, shaded: false }
  );

  // Totals accumulators
  let totalDebit = 0;
  let totalCredit = 0;

  (rows || []).forEach((row, idx) => {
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
    const receiptNo = isPayOnly ? `PYM-${row.id}` : isReturn ? `RET-${row.id}` : isAdjustment ? `ADJ-${row.id}` : `Sale#:${row.id}`;
    const rBal = parseFloat(row.running_balance || 0);

    const cellVals = [
      String(idx + 2),
      formatRowDate(row.created_at),
      prodStr,
      qtyStr,
      rateStr,
      vehicles,
      receiptNo,
      debitVal > 0 ? Math.round(debitVal).toLocaleString('en-US') : '',
      creditVal > 0 ? Math.round(creditVal).toLocaleString('en-US') : '',
      formatBal(rBal)
    ];

    // Estimate row height for page break
    const estLines = Math.max(
      ...cols.map((c, ci) => wrapText(cellVals[ci], c.w - 6, 7.5, ci === 9).length)
    );
    const estH = Math.max(17, estLines * 9.5 + 7);
    if (curY + estH > MAX_Y) {
      curY = startNewPage(false);
    }

    curY = drawTableRow(curY, cellVals, { isBold: false, shaded: idx % 2 === 1 });
  });

  // Totals Footer Row
  const footerH = 20;
  if (curY + footerH > MAX_Y) {
    curY = startNewPage(false);
  }

  const closingVal = (rows && rows.length > 0)
    ? parseFloat(rows[rows.length - 1].running_balance || 0)
    : (parseFloat(liveBalance) || 0);

  const labelSpanW = cols.slice(0, 7).reduce((s, c) => s + c.w, 0);
  fillRect(MARGIN_X, curY, TABLE_W, footerH, 0.9, 0.91, 0.92);
  strokeRect(MARGIN_X, curY, labelSpanW, footerH, 0.6);
  drawText('Totals:', MARGIN_X + labelSpanW - 6, curY + 13, 8, { bold: true, align: 'right' });

  strokeRect(cols[7].x, curY, cols[7].w, footerH, 0.6);
  drawText(`Rs. ${Math.round(totalDebit).toLocaleString('en-US')}`, cols[7].x + cols[7].w - 3, curY + 13, 7.5, { bold: true, align: 'right' });

  strokeRect(cols[8].x, curY, cols[8].w, footerH, 0.6);
  drawText(`Rs. ${Math.round(totalCredit).toLocaleString('en-US')}`, cols[8].x + cols[8].w - 3, curY + 13, 7.5, { bold: true, align: 'right' });

  strokeRect(cols[9].x, curY, cols[9].w, footerH, 0.6);
  drawText(`Rs. ${formatBal(closingVal)}`, cols[9].x + cols[9].w - 3, curY + 13, 7.5, { bold: true, align: 'right' });

  // Save final page
  pages.push(cmds);

  // Add page numbers footer to every page
  const totalPages = pages.length;
  pages.forEach((pageCmds, pIdx) => {
    const footerText = `Page ${pIdx + 1} of ${totalPages}  |  Haji Cement Traders  |  Sent: ${sanitizeAscii(sentAtDisplay)}`;
    const tw = measureText(footerText, 7.5, false);
    const drawX = PAGE_W / 2 - tw / 2;
    pageCmds.push(
      `q 0.35 0.35 0.35 rg BT /F1 7.5 Tf ${f(drawX)} ${f(22)} Td (${escapePdfText(footerText)}) Tj ET Q`
    );
  });

  // Assemble valid PDF 1.4 binary buffer
  const objects = [];
  // Obj 1: Catalog
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  // Obj 2: Pages placeholder (filled after we know page object IDs)
  objects.push('');
  // Obj 3: Helvetica
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  // Obj 4: Helvetica-Bold
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

  const pageObjIds = [];
  for (const pageCmds of pages) {
    const streamStr = pageCmds.join('\n');
    const streamLen = Buffer.byteLength(streamStr, 'latin1');
    const contentObjId = objects.length + 1;
    objects.push(`<< /Length ${streamLen} >>\nstream\n${streamStr}\nendstream`);

    const pageObjId = objects.length + 1;
    pageObjIds.push(pageObjId);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(PAGE_W)} ${f(PAGE_H)}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjId} 0 R >>`
    );
  }

  // Fill Obj 2: Pages dictionary
  objects[1] = `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>`;

  const chunks = [];
  let offset = 0;
  const pushStr = (s) => {
    const buf = Buffer.from(s, 'latin1');
    chunks.push(buf);
    offset += buf.length;
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(offset);
    pushStr(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`);
  }

  const xrefOffset = offset;
  pushStr(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= objects.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  return Buffer.concat(chunks);
}

module.exports = { generateCustomerLedgerPdfBuffer };
