const STORAGE_KEY = 'clube_gaymers_voter_token';

function generateToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().slice(0, 8);
  }
  const randomPart = Math.random().toString(36).slice(2) + Date.now().toString(36);
  return randomPart.replace(/[^a-zA-Z0-9]/g, '').padEnd(16, 'x');
}

export function getOrCreateVoterToken(): string {
  try {
    const existing = window.localStorage.getItem(STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,128}$/.test(existing)) {
      return existing;
    }
    const created = generateToken();
    window.localStorage.setItem(STORAGE_KEY, created);
    return created;
  } catch {
    return '';
  }
}

export function isSafeHttpUrl(url?: string): boolean {
  if (!url) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
