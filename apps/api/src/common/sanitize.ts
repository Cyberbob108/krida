const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;
const HTML_TAG_RE = /<[^>]*>/g;

export function sanitizePlainText(input: string, maxLength = 200): string {
  const cleaned = input
    .replace(CONTROL_CHARS_RE, '')
    .replace(HTML_TAG_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, maxLength);
}

export function sanitizeDisplayName(input: string): string {
  const cleaned = sanitizePlainText(input, 40).replace(/[<>"'`\\]/g, '');
  return cleaned;
}

export function sanitizePhoneNumber(input?: string | null): string {
  if (!input || !input.trim()) return '';
  const trimmed = input.replace(/[\s\-()]/g, '').trim();
  if (!trimmed) return '';
  const normalized = trimmed.startsWith('+')
    ? `+${trimmed.slice(1).replace(/\D/g, '')}`
    : trimmed.replace(/\D/g, '');
  if (!/^\+?[0-9]{7,15}$/.test(normalized)) {
    throw new Error('Please enter a valid phone number (7 to 15 digits).');
  }
  return normalized;
}

export function validateSafeImageUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/uploads/') && !trimmed.includes('..')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  throw new Error('Invalid image URL: only https://, http://, or /uploads/ paths are allowed.');
}
