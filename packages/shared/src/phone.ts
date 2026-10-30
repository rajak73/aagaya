/**
 * Normalise an Indian mobile number to E.164 (+91XXXXXXXXXX).
 * Accepts "98765 43210", "+91-9876543210", "09876543210", "919876543210".
 * Returns null for anything that isn't a valid Indian mobile (must start with 6-9).
 */
export function normalizeIndianPhone(input: string): string | null {
  let digits = input.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (!/^[6-9]\d{9}$/.test(digits)) return null;
  return `+91${digits}`;
}

/** "+919876543210" -> "+91 98•••••210" */
export function maskPhone(e164: string): string {
  const local = e164.replace(/^\+91/, "");
  if (local.length !== 10) return e164;
  return `+91 ${local.slice(0, 2)}•••••${local.slice(7)}`;
}
