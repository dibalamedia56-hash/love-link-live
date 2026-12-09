import { AccountMode } from '../types';

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return toHex(digest);
}

export async function hashPassword(password: string, existingSalt?: string): Promise<{ hash: string; salt: string }> {
  const saltBytes = existingSalt
    ? new Uint8Array(existingSalt.match(/.{1,2}/g)!.map((byte) => parseInt(byte, 16)))
    : crypto.getRandomValues(new Uint8Array(16));
  const saltHex = existingSalt || toHex(saltBytes.buffer);

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  return { hash: toHex(derivedBits), salt: saltHex };
}

export async function verifyPassword(password: string, expectedHash: string, saltHex: string): Promise<boolean> {
  const { hash } = await hashPassword(password, saltHex);
  return hash === expectedHash;
}

export function normalizePhoneE164(dialCode: string, localNumber: string): string {
  const cleanDial = '+' + dialCode.replace(/[^\d]/g, '');
  let cleanLocal = localNumber.replace(/[^\d]/g, '');
  if (cleanLocal.startsWith('0')) {
    cleanLocal = cleanLocal.replace(/^0+/, '');
  }
  return `${cleanDial}${cleanLocal}`;
}

export function phoneToSyntheticEmail(e164Phone: string): string {
  const digits = e164Phone.replace(/[^\d]/g, '');
  return `phone_${digits}@phone.lovelink.app`;
}

export function calculateAge(dobString: string): number {
  const birthDate = new Date(dobString);
  if (Number.isNaN(birthDate.getTime())) return -1;
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return age;
}

export function getAccountModeForAge(age: number): AccountMode {
  return age < 18 ? 'youth' : 'adult';
}

const RESTRICTED_YOUTH_PATTERNS = [
  /\bnsfw\b/i,
  /\bhookup\b/i,
  /\bdating\b/i,
  /\b18\+\b/i,
  /\bexplicit\b/i,
  /\bsexy\b/i
];

export function filterYouthContent(text: string): { safe: boolean; reason?: string } {
  for (const pattern of RESTRICTED_YOUTH_PATTERNS) {
    if (pattern.test(text)) {
      return { safe: false, reason: 'Youth Mode safety filter blocked restricted adult terminology.' };
    }
  }
  return { safe: true };
}
