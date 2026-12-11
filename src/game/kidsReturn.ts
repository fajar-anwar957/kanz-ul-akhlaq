/** Allowed return URL from Kanz app when embedding library episodes. */

let kidsReturnUrl: string | null = null

export function isAllowedReturnUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    const host = parsed.hostname.toLowerCase()
    if (host === 'localhost' || host === '127.0.0.1') return true
    if (typeof window !== 'undefined' && host === window.location.hostname.toLowerCase()) return true
    return false
  } catch {
    return false
  }
}

export function setKidsReturnUrl(url: string | null): void {
  kidsReturnUrl = url && isAllowedReturnUrl(url) ? url : null
}

export function getKidsReturnUrl(): string | null {
  return kidsReturnUrl
}

export function goKidsReturn(): void {
  if (!kidsReturnUrl) return
  window.location.href = kidsReturnUrl
}