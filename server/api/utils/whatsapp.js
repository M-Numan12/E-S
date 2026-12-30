const axios = require('axios');
const https = require('https');
const querystring = require('querystring');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_BACKEND_URL = 'https://e-s-gsag.onrender.com';
const WASENDER_ENDPOINT = 'https://www.wasenderapi.com/api/send-message';

// Serialized WaSenderAPI queue with automatic 5.5s pacing & HTTP 429 retry_after handling.
// Ensures both Customer and Admin copies always deliver (on both Trial 1/min and Paid 1/5s plans).
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let waQueueTail = Promise.resolve();
let lastWaSenderSentAt = 0;

function enqueueWaSender(taskFn) {
  const next = waQueueTail.then(taskFn, taskFn);
  waQueueTail = next.catch(() => {});
  return next;
}

async function postToWaSender(endpoint, key, payload, label) {
  return enqueueWaSender(async () => {
    const minGapMs = 5500; // Respects WaSenderAPI 5-second Account Protection
    const elapsed = Date.now() - lastWaSenderSentAt;
    if (lastWaSenderSentAt > 0 && elapsed < minGapMs) {
      await sleep(minGapMs - elapsed);
    }

    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await axios.post(endpoint, payload, {
          headers: {
            'Authorization': `Bearer ${key}`,
            'Content-Type': 'application/json'
          },
          timeout: 20000
        });
        lastWaSenderSentAt = Date.now();
        console.log(`✅ WaSenderAPI ${label} sent successfully`);
        return res.data;
      } catch (err) {
        const status = err.response?.status;
        if (status === 429 && attempt < maxAttempts) {
          const retrySec =
            Number(err.response?.data?.retry_after) ||
            Number(err.response?.headers?.['retry-after']) ||
            62;
          const waitMs = Math.min(Math.max(retrySec, 6), 90) * 1000 + 1500;
          console.warn(
            `⏳ WaSenderAPI rate limit (429) for ${label} — retrying in ${Math.round(waitMs / 1000)}s (attempt ${attempt}/${maxAttempts})`
          );
          await sleep(waitMs);
          continue;
        }
        console.error(`❌ WaSenderAPI ${label} failed:`, err.response?.data || err.message);
        throw err;
      }
    }
  });
}

/**
 * Sanitizes a phone number for WhatsApp (specifically handles Pakistani numbers robustly).
 * Converts Urdu/Arabic digits, removes non-numeric chars, and corrects leading zero issues.
 */
function sanitizeWhatsAppPhone(phone) {
  if (!phone) return '';
  let str = String(phone);
  const urduDigits = [/۰/g, /۱/g, /۲/g, /۳/g, /۴/g, /۵/g, /۶/g, /۷/g, /۸/g, /۹/g];
  const englishDigits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  for (let i = 0; i < 10; i++) {
    str = str.replace(urduDigits[i], englishDigits[i]);
  }
  let clean = str.replace(/[^0-9]/g, '');
  if (clean.startsWith('00')) {
    clean = clean.substring(2);
  }
  if (clean.startsWith('0')) {
    clean = '92' + clean.substring(1);
  }
  if (clean.length === 10 && clean.startsWith('3')) {
    clean = '92' + clean;
  }
  if (clean.startsWith('920')) {
    clean = '92' + clean.substring(3);
  }
  if (clean.startsWith('923') && clean.length > 12) {
    clean = clean.substring(0, 12);
  }
  return clean;
}

/**
 * Extracts and sanitizes all valid phone numbers from a potentially multi-number string.
 * Uses a hybrid approach: regex-matching for Pakistani mobile numbers, and
 * delimiter-splitting to support landlines and international numbers.
 */
function extractWhatsAppPhones(phoneStr) {
  if (!phoneStr) return [];
  
  const validPhones = new Set();
  const str = String(phoneStr);
  
  // 1. Regex-match Pakistani mobile numbers in any format (e.g., "0300 123 4567")
  const pakMobileRegex = /(?:0092|\+92|92)?\s*\(?0?3\d{2}\)?\s*[-.\s]*\d{3}\s*[-.\s]*\d{4}/g;
  const matches = str.match(pakMobileRegex);
  if (matches) {
    for (const match of matches) {
      const clean = sanitizeWhatsAppPhone(match);
      if (clean && clean.length >= 10 && clean.length <= 15) {
        validPhones.add(clean);
      }
    }
  }
  
  // 2. Split by explicit delimiters to capture other formats (landlines, foreign numbers)
  const rawTokens = str.split(/[,/;|\\&\r\n]+|\b(?:and|or|aor|ya)\b/i);
  for (let t of rawTokens) {
    t = t.trim();
    if (!t) continue;
    
    // Split by space only if both sides look like separate phone numbers
    const subTokens = t.split(/(?<=\d{6})\s+(?=\+?\d{5})/);
    for (let st of subTokens) {
      st = st.trim();
      if (!st) continue;
      
      const clean = sanitizeWhatsAppPhone(st);
      if (clean && clean.length >= 10 && clean.length <= 15) {
        validPhones.add(clean);
      }
    }
  }
  
  return Array.from(validPhones);
}

/**
 * Sends a WhatsApp message using a configured gateway (like UltraMsg, Green-API, Wassenger, etc.)
 * Fallbacks cleanly to logging if no API is configured so the system never crashes.
 * Automatically handles multiple recipient phone numbers.
 */
async function sendWhatsAppMessage(to, body) {
  const wasenderKey = (process.env.WASENDER_API_KEY || '').trim();
  const twilioSid = process.env.TWILIO_ACCOUNT_SID;
  const twilioToken = process.env.TWILIO_AUTH_TOKEN;
  const twilioFrom = process.env.TWILIO_FROM || 'whatsapp:+14155238886';

  const apiUrl = (process.env.WHATSAPP_API_URL || '').trim();
  const token = (process.env.WHATSAPP_TOKEN || '').trim();

  const cleanPhones = extractWhatsAppPhones(to);
  if (cleanPhones.length === 0) {
    console.log(`❌ Invalid or empty recipient phone number provided for WhatsApp: "${to}"`);
    return;
  }

  // Loop and send to each valid recipient phone number
  for (const cleanPhone of cleanPhones) {
    // OPTION 1: WaSenderAPI (Serialized queue + auto 429 retry for Trial & Paid plans)
    if (wasenderKey || apiUrl.includes('wasenderapi')) {
      try {
        const key = wasenderKey || token;
        const endpoint = apiUrl.includes('wasenderapi') ? apiUrl : WASENDER_ENDPOINT;
        await postToWaSender(
          endpoint,
          key,
          {
            to: `+${cleanPhone}`,
            text: body
          },
          `WhatsApp to +${cleanPhone}`
        );
      } catch (err) {
        // Error already logged inside postToWaSender
      }
      continue;
    }

    // OPTION 2: Twilio
    if (twilioSid && twilioToken) {
      try {
        const formattedTo = `whatsapp:+${cleanPhone}`;
        const params = new URLSearchParams();
        params.append('From', twilioFrom);
        params.append('To', formattedTo);
        params.append('Body', body);

        const authHeader = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');

        await axios.post(
          `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`,
          params,
          {
            headers: {
              'Authorization': `Basic ${authHeader}`,
              'Content-Type': 'application/x-www-form-urlencoded'
            }
          }
        );
        console.log(`✅ Twilio WhatsApp successfully sent to ${cleanPhone}`);
      } catch (err) {
        console.error(`❌ Twilio WhatsApp failed to ${cleanPhone}:`, err.response?.data || err.message);
      }
      continue;
    }

    // OPTION 3: Other Gateways (UltraMsg / Green-API)
    if (!apiUrl) {
      console.log(`[WhatsApp Logger] Message to ${cleanPhone}:\n${body}\n(Set WASENDER_API_KEY in Render to send live WhatsApp messages)`);
      continue;
    }

    try {
      if (apiUrl.includes('ultramsg')) {
        const params = new URLSearchParams();
        params.append('token', token);
        params.append('to', cleanPhone);
        params.append('body', body);

        await axios.post(apiUrl, params, {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        });
      } else {
        await axios.post(apiUrl, {
          to: cleanPhone,
          chatId: `${cleanPhone}@c.us`,
          message: body,
          body: body,
          token: token
        });
      }
      console.log(`✅ Gateway WhatsApp successfully sent to ${cleanPhone}`);
    } catch (err) {
      console.error(`❌ Gateway WhatsApp failed to ${cleanPhone}:`, err.message);
    }
  }
}

/**
 * Sends a PDF/Document via WaSenderAPI (preferred) or UltraMsg gateway.
 * Automatically handles multiple recipient phone numbers.
 */
async function sendWhatsAppDocument(to, base64Data, filename = 'Ledger.pdf', caption = '') {
  const wasenderKey = (process.env.WASENDER_API_KEY || '').trim();
  const instanceUrl = (process.env.WHATSAPP_API_URL || '').trim();
  const token = (process.env.WHATSAPP_TOKEN || '').trim();

  const cleanPhones = extractWhatsAppPhones(to);
  if (cleanPhones.length === 0) {
    console.log(`❌ Invalid or empty recipient phone number provided for WhatsApp Document: "${to}"`);
    return;
  }

  // OPTION 1: WaSenderAPI document delivery via public temp URL
  if (wasenderKey || instanceUrl.includes('wasenderapi')) {
    const key = wasenderKey || token;
    const endpoint = instanceUrl.includes('wasenderapi') ? instanceUrl : WASENDER_ENDPOINT;
    let documentUrl = base64Data;

    if (!/^https?:\/\//i.test(String(base64Data || ''))) {
      const rawBase64 = String(base64Data || '').includes(',') ? String(base64Data).split(',')[1] : String(base64Data || '');
      const uniqueName = `doc_${crypto.randomBytes(8).toString('hex')}.pdf`;
      const tempDir = path.join(__dirname, '..', '..', 'public', 'temp');
      if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
      const tempFilePath = path.join(tempDir, uniqueName);
      fs.writeFileSync(tempFilePath, Buffer.from(rawBase64, 'base64'));
      setTimeout(() => {
        try { fs.unlinkSync(tempFilePath); } catch (e) {}
      }, 10 * 60 * 1000);
      const backendUrl = (process.env.BACKEND_URL || DEFAULT_BACKEND_URL).replace(/\/$/, '');
      documentUrl = `${backendUrl}/temp/${uniqueName}`;
    }

    const results = [];
    for (const cleanPhone of cleanPhones) {
      try {
        const data = await postToWaSender(
          endpoint,
          key,
          {
            to: `+${cleanPhone}`,
            text: (caption && caption.trim()) ? caption.trim() : `Haji Cement Traders — ${filename}`,
            documentUrl,
            fileName: filename
          },
          `PDF to +${cleanPhone}`
        );
        results.push(data);
      } catch (err) {
        // Error already logged inside postToWaSender
      }
    }

    if (results.length === 0) {
      throw new Error('Failed to send WhatsApp document via WaSenderAPI.');
    }
    return results[0];
  }

  if (!instanceUrl || !token) {
    throw new Error('WhatsApp gateway is not configured (set WASENDER_API_KEY in Render).');
  }

  // Ensure document has the correct data URI prefix for UltraMsg
  let documentData = base64Data;
  if (!documentData.startsWith('data:')) {
    documentData = `data:application/pdf;base64,${documentData}`;
  }

  // Build the document endpoint URL
  const docApiUrl = instanceUrl
    .replace(/\/messages\/chat(\/?)?$/, '/messages/document')
    .replace(/\/chat(\/?)?$/, '/messages/document');

  const results = [];
  for (const cleanPhone of cleanPhones) {
    console.log(`📤 Sending PDF document to ${cleanPhone} via UltraMsg...`);
    console.log(`📍 Endpoint: ${docApiUrl}`);

    try {
      const result = await new Promise((resolve, reject) => {
        const postData = querystring.stringify({
          token: token,
          to: cleanPhone,
          filename: filename,
          document: documentData
        });

        const urlObj = new URL(docApiUrl);
        const options = {
          hostname: urlObj.hostname,
          path: urlObj.pathname + urlObj.search,
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Content-Length': Buffer.byteLength(postData)
          }
        };

        const req = https.request(options, (res) => {
          let data = '';
          res.on('data', chunk => data += chunk);
          res.on('end', () => {
            try {
              const parsed = JSON.parse(data);
              console.log(`✅ UltraMsg Document Response: ${JSON.stringify(parsed)}`);
              if (parsed.sent === 'true' || parsed.sent === true) {
                resolve(parsed);
              } else {
                reject(new Error(`UltraMsg rejected document: ${JSON.stringify(parsed)}`));
              }
            } catch (e) {
              console.error('❌ UltraMsg Document raw response:', data);
              reject(new Error(`Invalid JSON response from UltraMsg: ${data}`));
            }
          });
        });

        req.on('error', (err) => {
          console.error(`❌ Document WhatsApp network error to ${cleanPhone}:`, err.message);
          reject(err);
        });

        req.write(postData);
        req.end();
      });
      results.push(result);
    } catch (err) {
      console.error(`❌ Failed to send document to ${cleanPhone}:`, err.message);
    }
  }

  if (results.length === 0) {
    throw new Error('Failed to send WhatsApp document to any recipient phone number.');
  }

  return results[0];
}

/**
 * Formats and triggers billing receipts for both the Customer and Admin
 */
async function sendWhatsAppBill(sale, items) {
  const adminPhone = (process.env.ADMIN_PHONE || '923008485288').trim();
  const isWholesale = !sale.sale_type || String(sale.sale_type).toLowerCase() === 'wholesale';

  // Format Date and Time (Pakistan Standard Time)
  const dateObj = sale.created_at ? new Date(sale.created_at) : (sale.date ? new Date(sale.date) : new Date());
  const validDate = (dateObj && !isNaN(dateObj.getTime())) ? dateObj : new Date();
  const dateStr = validDate.toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi' });
  const timeStr = validDate.toLocaleTimeString('en-US', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hour12: true });

  // 1. Build Items List for Admin (always has rates)
  let adminItemsList = '';
  items.forEach((item, idx) => {
    adminItemsList += `${idx + 1}. *${item.product_name || item.name}* (Qty: ${item.qty} @ Rs.${item.rate || item.price})\n`;
  });

  // 2. Build Items List for Customer (has rates only if NOT wholesale)
  let customerItemsList = '';
  items.forEach((item, idx) => {
    if (isWholesale) {
      customerItemsList += `${idx + 1}. *${item.product_name || item.name}* (Qty: ${item.qty})\n`;
    } else {
      customerItemsList += `${idx + 1}. *${item.product_name || item.name}* (Qty: ${item.qty} @ Rs.${item.rate || item.price})\n`;
    }
  });

  // 3. Build Message Body for Admin (always has full details)
  const adminMessage = `🚨 *ADMIN COPY: NEW BILL GENERATED*\n\n` +
    `🌟 *HAJI CEMENT TRADERS* 🌟\n` +
    `-----------------------------------------\n` +
    `🧾 *NEW BILL GENERATED*\n\n` +
    `*Bill No:* #00${sale.id}\n` +
    `*Date:* ${dateStr}\n` +
    `*Time:* ${timeStr}\n` +
    `*Customer:* ${sale.customer_name || 'Walk-in Customer'}\n` +
    `*Phone:* ${sale.customer_phone || 'N/A'}\n` +
    `*Payment Mode:* ${sale.payment_type || 'Cash'}\n` +
    `*Module:* ${sale.sale_type || 'Wholesale'}\n\n` +
    `*Items Ordered:*\n${adminItemsList}\n` +
    `*Total Amount:* Rs. ${parseFloat(sale.total_amount).toLocaleString()}\n` +
    `*Discount:* Rs. ${parseFloat(sale.discount || 0).toLocaleString()}\n` +
    `*Delivery Charges:* Rs. ${parseFloat(sale.delivery_charges || 0).toLocaleString()}\n` +
    `-----------------------------------------\n` +
    `🔥 *Net Payable:* Rs. ${parseFloat(sale.net_amount).toLocaleString()}\n` +
    `💵 *Paid Amount:* Rs. ${parseFloat(sale.paid_amount).toLocaleString()}\n` +
    `💰 *Remaining Bill Balance:* Rs. ${parseFloat(sale.balance_amount).toLocaleString()}\n` +
    `👤 *Total Outstanding Balance:* Rs. ${parseFloat(sale.customer_balance || 0).toLocaleString()}\n\n` +
    `THANK YOU FOR YOUR TRUST ❤️`;

  // 4. Build Message Body for Customer
  let customerMessage = '';
  if (isWholesale) {
    customerMessage = `🌟 *HAJI CEMENT TRADERS* 🌟\n` +
      `-----------------------------------------\n` +
      `🧾 *NEW BILL GENERATED*\n\n` +
      `*Bill No:* #00${sale.id}\n` +
      `*Date:* ${dateStr}\n` +
      `*Time:* ${timeStr}\n` +
      `*Post By:* ${sale.cashier_name || sale.post_by || 'Staff'}\n` +
      `*Customer:* ${sale.customer_name || 'Walk-in Customer'}\n` +
      `*Phone:* ${sale.customer_phone || 'N/A'}\n` +
      `*Payment Mode:* ${sale.payment_type || 'Cash'}\n` +
      `*Module:* ${sale.sale_type || 'Wholesale'}\n\n` +
      `*Items Ordered:*\n${customerItemsList}\n` +
      `-----------------------------------------\n` +
      `THANK YOU FOR YOUR TRUST ❤️`;
  } else {
    customerMessage = `🌟 *HAJI CEMENT TRADERS* 🌟\n` +
      `-----------------------------------------\n` +
      `🧾 *NEW BILL GENERATED*\n\n` +
      `*Bill No:* #00${sale.id}\n` +
      `*Date:* ${dateStr}\n` +
      `*Time:* ${timeStr}\n` +
      `*Post By:* ${sale.cashier_name || sale.post_by || 'Staff'}\n` +
      `*Customer:* ${sale.customer_name || 'Walk-in Customer'}\n` +
      `*Phone:* ${sale.customer_phone || 'N/A'}\n` +
      `*Payment Mode:* ${sale.payment_type || 'Cash'}\n` +
      `*Module:* ${sale.sale_type || 'Wholesale'}\n\n` +
      `*Items Ordered:*\n${customerItemsList}\n` +
      `*Total Amount:* Rs. ${parseFloat(sale.total_amount).toLocaleString()}\n` +
      `*Discount:* Rs. ${parseFloat(sale.discount || 0).toLocaleString()}\n` +
      `*Delivery Charges:* Rs. ${parseFloat(sale.delivery_charges || 0).toLocaleString()}\n` +
      `-----------------------------------------\n` +
      `🔥 *Net Payable:* Rs. ${parseFloat(sale.net_amount).toLocaleString()}\n` +
      `💵 *Paid Amount:* Rs. ${parseFloat(sale.paid_amount).toLocaleString()}\n` +
      `💰 *Remaining Bill Balance:* Rs. ${parseFloat(sale.balance_amount).toLocaleString()}\n` +
      `👤 *Total Outstanding Balance:* Rs. ${parseFloat(sale.customer_balance || 0).toLocaleString()}\n\n` +
      `THANK YOU FOR YOUR TRUST ❤️`;
  }

  // 1. Send to Customer if valid phone is provided
  if (sale.customer_phone && sale.customer_phone.trim() !== '') {
    await sendWhatsAppMessage(sale.customer_phone, customerMessage);
  }

  // 2. Admin copy disabled
  // if (adminPhone) {
  //   await sendWhatsAppMessage(adminPhone, adminMessage);
  // }
}

function isWhatsAppGatewayConfigured() {
  return Boolean(
    (process.env.WASENDER_API_KEY || '').trim() ||
    (process.env.WHATSAPP_API_URL || '').trim() ||
    (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN)
  );
}

module.exports = {
  sendWhatsAppBill,
  sendWhatsAppMessage,
  sendWhatsAppDocument,
  sanitizeWhatsAppPhone,
  extractWhatsAppPhones,
  isWhatsAppGatewayConfigured
};
