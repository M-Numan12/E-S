/**
 * Helper for splitting Total Delivery Charges across multiple selected vehicles.
 * Rules:
 * 1. Total Delivery Charges is NEVER overwritten by per-vehicle inputs.
 * 2. When a user enters a fare for one vehicle (e.g. Rs. 1,000 out of Rs. 10,000),
 *    the remaining balance (Rs. 9,000) automatically distributes across the other unlocked vehicles.
 * 3. Total across all vehicles can NEVER exceed Total Delivery Charges.
 */

export const splitEvenlyPkr = (amount, count) => {
  if (count <= 0) return [];
  const safeAmt = Math.max(0, Math.round((parseFloat(amount) || 0) * 100) / 100);
  if (safeAmt === 0) return Array(count).fill('0');
  const base = Math.floor(safeAmt / count);
  const remainder = Math.round((safeAmt - base * count) * 100) / 100;
  return Array.from({ length: count }, (_, idx) => {
    const val = idx === count - 1 ? Math.round((base + remainder) * 100) / 100 : base;
    return String(val);
  });
};

/**
 * Rebalances vehicleFares when selectedVehicleIds or totalDelivery changes.
 */
export const rebalanceVehicleFares = (selectedIds, totalDelivery, currentFares = {}, lockedIds = []) => {
  const ids = (selectedIds || []).map(String);
  if (ids.length === 0) return { fares: {}, locked: [] };

  const total = Math.max(0, parseFloat(totalDelivery) || 0);
  const validLocked = lockedIds.map(String).filter((id) => ids.includes(id));

  // If no unlocked vehicles left, unlock the last one if total changed so total stays matched
  const lockedSum = validLocked.reduce((s, id) => s + (parseFloat(currentFares[id]) || 0), 0);

  if (validLocked.length === 0 || lockedSum > total + 0.001) {
    // Distribute total evenly across all selected vehicles
    const shares = splitEvenlyPkr(total, ids.length);
    const fares = {};
    ids.forEach((id, i) => { fares[id] = total > 0 ? shares[i] : ''; });
    return { fares, locked: [] };
  }

  const unlocked = ids.filter((id) => !validLocked.includes(id));
  const fares = {};
  validLocked.forEach((id) => {
    fares[id] = currentFares[id] ?? '0';
  });

  if (unlocked.length > 0) {
    const remaining = Math.max(0, Math.round((total - lockedSum) * 100) / 100);
    const shares = splitEvenlyPkr(remaining, unlocked.length);
    unlocked.forEach((id, i) => { fares[id] = shares[i]; });
    return { fares, locked: validLocked };
  }

  // All vehicles were locked, adjust the last vehicle if total changed
  const lastId = ids[ids.length - 1];
  const othersSum = ids
    .filter((id) => id !== lastId)
    .reduce((s, id) => s + (parseFloat(fares[id]) || 0), 0);
  const adjustedLast = Math.max(0, Math.round((total - othersSum) * 100) / 100);
  fares[lastId] = String(adjustedLast);
  return { fares, locked: validLocked.filter((id) => id !== lastId) };
};

/**
 * Handles typing into one specific vehicle's fare box.
 * Caps value so total never exceeds totalDelivery, and auto-distributes remaining to unlocked vehicles.
 */
export const updateSingleVehicleFare = (
  changedId,
  rawInput,
  selectedIds,
  totalDelivery,
  currentFares = {},
  lockedIds = []
) => {
  const targetId = String(changedId);
  const ids = (selectedIds || []).map(String);
  const total = Math.max(0, parseFloat(totalDelivery) || 0);

  let cleanVal = String(rawInput || '').replace(/[^0-9.]/g, '');
  const parts = cleanVal.split('.');
  if (parts.length > 2) cleanVal = parts[0] + '.' + parts.slice(1).join('');

  // Keep other already-locked IDs (excluding the one currently being edited)
  let otherLocked = lockedIds.map(String).filter((id) => ids.includes(id) && id !== targetId);
  let unlocked = ids.filter((id) => id !== targetId && !otherLocked.includes(id));

  // If all other vehicles were already locked and there are multiple vehicles, free the oldest locked one?
  // No — respect other locked vehicles' amounts so max for targetId = total - sum(otherLocked)
  const otherLockedSum = otherLocked.reduce((s, id) => s + (parseFloat(currentFares[id]) || 0), 0);
  const maxAllowed = Math.max(0, Math.round((total - otherLockedSum) * 100) / 100);

  let numericVal = cleanVal === '' ? 0 : (parseFloat(cleanVal) || 0);
  let capped = false;

  if (numericVal > maxAllowed) {
    numericVal = maxAllowed;
    cleanVal = String(maxAllowed);
    capped = true;
  }

  const nextLocked = [...otherLocked, targetId];
  const nextFares = {};
  otherLocked.forEach((id) => { nextFares[id] = currentFares[id] ?? '0'; });
  nextFares[targetId] = cleanVal;

  const remaining = Math.max(0, Math.round((total - otherLockedSum - numericVal) * 100) / 100);

  if (unlocked.length > 0) {
    const shares = splitEvenlyPkr(remaining, unlocked.length);
    unlocked.forEach((id, i) => { nextFares[id] = shares[i]; });
  }

  return {
    fares: nextFares,
    locked: nextLocked,
    capped,
    maxAllowed,
    remaining
  };
};
