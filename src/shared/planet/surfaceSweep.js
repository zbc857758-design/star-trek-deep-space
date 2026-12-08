// Planet broad phase in metres, followed by ray samples against the actual height field.
import { terrainHeight } from './terrain.js';
import { PAD } from './constants.js';

const CONTACT_EPS = 1e-4;

export function maxTerrainHeight(profile) {
  const t = profile?.terrain ?? {};
  // Normalized noise lies in [-1,1]; positive crater amplitude only subtracts height.
  return Math.max(PAD.height_m ?? 0,
    Math.abs(t.continentAmp ?? 1600) + Math.abs(t.detailAmp ?? 90)
    + Math.abs(t.mountainAmp ?? 7200) * Math.max(0, 1 - (t.ridgeBias ?? 0.28)));
}

/**
 * First sampled entry on a straight segment. clearance(up) is the radial extent
 * added for a ship or camera, and must never exceed maxClearance.
 * The outer sphere rejects empty space; only its intersection interval is sampled.
 */
export function sweepSurface(start, end, bodies, maxClearance = 0, clearance = () => maxClearance) {
  const dx = end[0] - start[0], dy = end[1] - start[1], dz = end[2] - start[2];
  const length = Math.hypot(dx, dy, dz);
  if (!(length > 0) || !Number.isFinite(length)) return null;
  const ux = dx / length, uy = dy / length, uz = dz / length;
  let first = null;
  for (const body of bodies) {
    const x = start[0] - body.center[0], y = start[1] - body.center[1], z = start[2] - body.center[2];
    const outer = body.R + maxTerrainHeight(body.profile) + maxClearance + CONTACT_EPS;
    if (-x < Math.min(0, dx) - outer || -x > Math.max(0, dx) + outer
      || -y < Math.min(0, dy) - outer || -y > Math.max(0, dy) + outer
      || -z < Math.min(0, dz) - outer || -z > Math.max(0, dz) + outer) continue;
    const closest = -(x * ux + y * uy + z * uz);
    // Coordinates relative to closest approach remain small even on very long warp steps.
    const px = x + ux * closest, py = y + uy * closest, pz = z + uz * closest;
    const offset = Math.hypot(px, py, pz);
    if (offset > outer) continue;
    const half = Math.sqrt((outer - offset) * (outer + offset));
    const lo = Math.max(-closest, -half);
    const hi = Math.min((first?.distance ?? length) - closest, half);
    if (hi < lo) continue;

    const sample = (s) => {
      const ax = px + ux * s, ay = py + uy * s, az = pz + uz * s;
      const r = Math.hypot(ax, ay, az);
      const up = r > 0 ? [ax / r, ay / r, az / r] : [-ux, -uy, -uz];
      const radius = body.R + terrainHeight(...up, body.profile, body.R) + clearance(up);
      return { up, radius, gap: r - radius };
    };
    const record = (s, { up, radius }) => {
      const distance = Math.max(0, closest + s);
      if (first && distance >= first.distance) return;
      first = { body, distance, t: distance / length, up,
        position: up.map((v, i) => body.center[i] + radius * v) };
    };
    let prev = lo;
    const origin = sample(lo);
    const penetrating = origin.gap < -CONTACT_EPS;
    // Let a segment starting below the surface exit outwards, but never traverse
    // the planet from an already penetrating starting point.
    let escaping = penetrating && lo === -closest && lo >= 0;
    if (penetrating && !escaping) {
      record(lo, origin);
      continue;
    }
    // Split at closest approach if it is in range, so a full through-crossing is
    // not skipped even if both segment ends are above ground.
    const ends = lo < 0 && hi > 0 ? [0, hi] : [hi];
    scan: for (const limit of ends) {
      const begin = prev;
      const count = Math.max(1, Math.min(128, Math.ceil((limit - begin) / Math.max(1, body.R * 0.002))));
      for (let k = 1; k <= count; k++) {
        const s = begin + (limit - begin) * (k / count);
        const cur = sample(s);
        if (escaping) {
          if (cur.gap >= -CONTACT_EPS) escaping = false;
          else if (cur.gap < origin.gap - CONTACT_EPS) {
            record(lo, origin);
            break scan;
          }
          prev = s;
          continue;
        }
        if (cur.gap < -CONTACT_EPS) {
          let a = prev, b = s;
          for (let j = 0; j < 24 && b - a > CONTACT_EPS; j++) {
            const m = (a + b) / 2;
            if (sample(m).gap < -CONTACT_EPS) b = m; else a = m;
          }
          record(b, sample(b));
          break scan;
        }
        prev = s;
      }
    }
  }
  return first;
}

/** Frame-relative sweep from start to end while each listed center translates.
 * The contact position is lifted to the end-of-step center so a stopped ship
 * does not end up inside the surface after the body finishes this step.
 */
export function sweepOrbitingSurface(start, end, motions, maxClearance, clearance) {
  let first = null;
  for (const {body, next} of motions) {
    if(body.markerOnly) continue;
    const drift = body.center.map((v,i)=>next.position[i]-v);
    const hit = sweepSurface(start,end.map((v,i)=>v-drift[i]),[body],maxClearance,clearance);
    if (!hit || (first && hit.t >= first.t)) continue;
    first={...hit,position:hit.position.map((v,i)=>v+drift[i])};
  }
  return first;
}

/** Check the straight cruise leg up to the requested arrival shell. */
export function cruiseSurfaceBlocker(start,target,arrival,bodies,skipKey,clearance=0) {
  const rel=target.map((v,i)=>v-start[i]), distance=Math.hypot(...rel);
  if (!(distance>arrival)) return null;
  const end=rel.map((v,i)=>start[i]+v*(1-arrival/distance));
  return sweepSurface(start,end,bodies.filter(b=>b.key!==skipKey),clearance);
}
