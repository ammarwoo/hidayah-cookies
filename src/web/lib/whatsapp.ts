/**
 * Normalize a Malaysian or international phone number into a wa.me link
 * so the owner can tap a customer's phone number on her phone to open WhatsApp.
 */
export function toWhatsAppUrl(phone: string): string | null {
  const digits = phone.replace(/\D+/g, '');
  if (digits.length < 8) return null;

  if (digits.startsWith('0')) {
    return `https://wa.me/6${digits}`;
  }
  if (digits.startsWith('60')) {
    return `https://wa.me/${digits}`;
  }
  return `https://wa.me/${digits}`;
}
