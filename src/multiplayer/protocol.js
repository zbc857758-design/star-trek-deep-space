// Shared flight snapshots; flight physics stay on each client.
export const VERSION = 2;
export const TTL = 2500;
export const RATE_MS = 100;
export const MAX_PEERS = 8;
const finite = (a, n, lim) => Array.isArray(a) && a.length === n
  && a.every(v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim);

const key = (s) => typeof s === 'string' && /^[a-z0-9-]{1,64}$/.test(s);
const phases = new Set(['idle', 'aligning', 'engaging', 'warp', 'arriving', 'arrived', 'overshoot', 'intercept']);

export function readPose(input) {
  if (!input || !finite(input.p,3,1e15) || !finite(input.q,4,1.01)
      || typeof input.length !== 'number' || !Number.isFinite(input.length)
      || input.length < 1 || input.length > 10000) return null;
  const norm = Math.hypot(...input.q);
  if (norm < 0.99 || norm > 1.01) return null;
  if (!(typeof input.ship === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(input.ship)) || !phases.has(input.phase)
      || (input.target !== null && !key(input.target))) return null;
  const name = typeof input.name === 'string' ? input.name.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0,24) : '';
  if (!name) return null;
  return { p: [...input.p], q: input.q.map(x=>x/norm), length: input.length,
    ship: input.ship, name, phase: input.phase, target: input.target };
}

export function isPrivateIPv4(host) {
  if (typeof host !== 'string' || !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return false;
  const [a,b,...rest] = host.split('.').map(Number);
  return [a,b,...rest].every(n=>n>=0 && n<=255)
    && (a===10 || (a===192 && b===168) || (a===172 && b>=16 && b<=31));
}

export function relayEndpoint(raw) {
  if (!raw) return null;
  let url;
  try { url = new URL(raw); } catch { return null; }
  const host = url.hostname;
  const lan = host === '127.0.0.1' || isPrivateIPv4(host);
  if (url.protocol !== 'http:' || !lan || url.username || url.password || url.search || url.hash || url.pathname !== '/' || !url.port) return null;
  return new URL('/v2/state',url).href;
}

export function roomCode(value) { return typeof value === 'string' && /^[a-f0-9]{24}$/.test(value); }
export function peerId(value) { return typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value); }
export function worldId(value) { return typeof value === 'string' && /^[a-z0-9-]{1,32}$/.test(value); }
