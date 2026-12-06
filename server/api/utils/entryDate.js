// Shared helper for resolving user-selected entry dates (YYYY-MM-DD) into
// Pakistan-local DATE strings and TIMESTAMP values (preserving current time-of-day
// so multiple entries on the same backdated day remain chronologically ordered).

function getPakistanNowParts() {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  const parts = {};
  for (const p of fmt.formatToParts(now)) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return {
    yyyy: parts.year,
    mm: parts.month,
    dd: parts.day,
    hh: hour,
    mi: parts.minute,
    ss: parts.second
  };
}

/**
 * Normalizes an incoming date (YYYY-MM-DD or ISO string) into a clean 'YYYY-MM-DD' string,
 * or returns null if not provided / invalid.
 */
function resolveEntryDateOnly(rawDate) {
  if (!rawDate) return null;
  const s = String(rawDate).trim();
  if (!s) return null;

  const ymdMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymdMatch) {
    return `${ymdMatch[1]}-${ymdMatch[2]}-${ymdMatch[3]}`;
  }

  const dmyMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
  }

  const parsed = new Date(s);
  if (isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
}

/**
 * Resolves an incoming date into a timestamp string 'YYYY-MM-DD HH:MM:SS' in Pakistan time
 * (preserving current time-of-day on the chosen date), or returns null to let SQL use CURRENT_TIMESTAMP.
 */
function resolveEntryTimestamp(rawDate) {
  const ymd = resolveEntryDateOnly(rawDate);
  if (!ymd) return null;
  const { hh, mi, ss } = getPakistanNowParts();
  return `${ymd} ${hh}:${mi}:${ss}`;
}

module.exports = {
  resolveEntryDateOnly,
  resolveEntryTimestamp
};
