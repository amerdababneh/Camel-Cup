// Copy of gms/shared/net/shareUrl.js — keep the API identical so fixes can flow both ways.
export const isLocalhost = location.protocol === 'file:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

// The page address another device can open. On localhost that's this PC's LAN IP,
// which the dev server (serve.py) reports at /__lan_ip; browsers can't look it up themselves.
// Returns null when there is no address other devices could use.
export async function shareablePageUrl() {
  if (!isLocalhost) return `${location.origin}${location.pathname}`;
  try {
    const res = await fetch('/__lan_ip', { cache: 'no-store' });
    const { ip } = await res.json();
    if (ip && ip !== '127.0.0.1') return `${location.protocol}//${ip}${location.port ? `:${location.port}` : ''}${location.pathname}`;
  } catch {}
  return null;
}
