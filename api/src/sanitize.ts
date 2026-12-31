const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g;
const BIDI = /[\u202A-\u202E\u2066-\u2069]/g;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001F\u007F-\u009F]/g;

export const MAX_INPUT_LENGTH = 200;

export function sanitizeInput(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(CONTROL, '')
    .replace(ZERO_WIDTH, '')
    .replace(BIDI, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_INPUT_LENGTH);
}

export function sanitizeText(raw: string, max: number): string {
  return raw
    .normalize('NFC')
    .replace(CONTROL, '')
    .replace(ZERO_WIDTH, '')
    .replace(BIDI, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}
