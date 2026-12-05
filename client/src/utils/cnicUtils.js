/**
 * Auto-formats Pakistan CNIC numbers as XXXXX-XXXXXXX-X (5 digits - 7 digits - 1 digit = 13 digits).
 * Strips non-digits and caps at 13 digits while typing or pasting.
 */
export const formatCnic = (rawValue) => {
  if (!rawValue) return '';
  const digits = String(rawValue).replace(/\D/g, '').slice(0, 13);
  if (digits.length <= 5) return digits;
  if (digits.length <= 12) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
};
