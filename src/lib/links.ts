// Checks a link to a file stored outside Starko and works out where it lives.

export type Provider = "sharepoint" | "onedrive" | "google_drive" | "dropbox" | "other"

export const PROVIDER_LABELS: Record<Provider, string> = {
  sharepoint: "SharePoint",
  onedrive: "OneDrive",
  google_drive: "Google Drive",
  dropbox: "Dropbox",
  other: "External link",
}

export type LinkCheck =
  | { ok: true; url: string; provider: Provider; warning: string | null }
  | { ok: false; error: string }

const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1\]?)/i
const EXPIRING = /(^|\.)(wetransfer\.com|we\.tl|transfernow\.net|smash\.gg|fromsmash\.com)$/i

export function checkLink(raw: string): LinkCheck {
  const input = raw.trim()
  if (!input) return { ok: false, error: "Paste a link to the file." }

  let url: URL
  try {
    url = new URL(input)
  } catch {
    return { ok: false, error: "That doesn't look like a link. It should start with https://" }
  }
  if (url.protocol !== "https:") return { ok: false, error: "Only secure links (https://) can be added." }
  if (url.username || url.password) return { ok: false, error: "Links can't include a username or password." }
  const host = url.hostname.toLowerCase()
  if (PRIVATE_HOST.test(host) || !host.includes(".")) return { ok: false, error: "That link points to a private network address." }
  if (url.href.length > 2000) return { ok: false, error: "That link is too long." }

  let provider: Provider = "other"
  if (host.endsWith("-my.sharepoint.com") || host === "1drv.ms" || host.endsWith("onedrive.live.com")) provider = "onedrive"
  else if (host.endsWith(".sharepoint.com")) provider = "sharepoint"
  else if (host === "drive.google.com" || host === "docs.google.com") provider = "google_drive"
  else if (host === "dropbox.com" || host.endsWith(".dropbox.com") || host === "db.tt") provider = "dropbox"

  const warning = EXPIRING.test(host)
    ? "Transfer links usually expire after a few days. Save the file to SharePoint or upload it instead."
    : null

  return { ok: true, url: url.href, provider, warning }
}
