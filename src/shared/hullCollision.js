import { Quaternion, Vector3 } from 'three';
import { colliderLocalAABB, collidersLocalAABB } from './colliders.js';

export const HULL_SKIN_m = 0.5;

export function boundsProxy(box) {
  if (box.isEmpty()) return [];
  return [{
    type: 'obb',
    center: box.getCenter(new Vector3()).toArray(),
    halfExtents: box.getSize(new Vector3()).multiplyScalar(0.5).toArray(),
  }];
}

/** Conservative AABB of a source hull in target-local axes, relative to source origin. */
function projectHull(colliders, relativeQuat) {
  const { min, max } = collidersLocalAABB(colliders);
  const low = new Vector3(Infinity, Infinity, Infinity);
  const high = new Vector3(-Infinity, -Infinity, -Infinity);
  const v = new Vector3();
  for (const x of [min[0], max[0]]) {
    for (const y of [min[1], max[1]]) {
      for (const z of [min[2], max[2]]) {
        v.set(x, y, z).applyQuaternion(relativeQuat);
        low.min(v); high.max(v);
      }
    }
  }
  return { min: low.toArray(), max: high.toArray() };
}

function expandedBox(collider, hull) {
  const b = colliderLocalAABB(collider);
  return {
    min: b.min.map((x, i) => x - hull.max[i] - HULL_SKIN_m),
    max: b.max.map((x, i) => x - hull.min[i] + HULL_SKIN_m),
  };
}

function rayBox(origin, direction, { min, max }) {
  let enter = -Infinity, exit = Infinity, axis = 0, sign = 0;
  for (let i = 0; i < 3; i++) {
    const x = origin[i], d = direction[i];
    if (Math.abs(d) < 1e-12) {
      if (x < min[i] || x > max[i]) return null;
      continue;
    }
    const a = (min[i] - x) / d, b = (max[i] - x) / d;
    const lo = Math.min(a, b);
    if (lo > enter) { enter = lo; axis = i; sign = d > 0 ? -1 : 1; }
    exit = Math.min(exit, Math.max(a, b));
    if (enter > exit) return null;
  }
  return { enter, exit, axis, sign };
}

export const hullRadius = (colliders) => {
  if (!colliders?.length) return 0;
  const { min, max } = collidersLocalAABB(colliders);
  return Math.hypot(...min.map((x, i) => Math.max(Math.abs(x), Math.abs(max[i]))));
};

/** Straight relative sweep against moving hull proxies; final target attitude is held during the step. */
export function sweepHull(start, end, quat, colliders, target, sourceRadius = hullRadius(colliders)) {
  const proxies = target.metrics?.collisionProxies ?? target.def?.colliders;
  if (!colliders?.length || !proxies?.length) return null;
  const prev = target.collisionPrev ?? target.pos;
  const a = start.map((x, i) => x - prev[i]);
  const b = end.map((x, i) => x - target.pos[i]);
  const radius = sourceRadius + (target.metrics?.collisionRadius ?? hullRadius(proxies)) + HULL_SKIN_m;
  if (a.some((x, i) => Math.min(x, b[i]) > radius || Math.max(x, b[i]) < -radius)) return null;

  const inv = new Quaternion().copy(target.quat).invert();
  const localA = new Vector3(...a).applyQuaternion(inv).toArray();
  const localB = new Vector3(...b).applyQuaternion(inv).toArray();
  const delta = localB.map((x, i) => x - localA[i]);
  const hull = projectHull(colliders, inv.multiply(quat));
  let first = null;
  for (const proxy of proxies) {
    const box = expandedBox(proxy, hull);
    const hit = rayBox(localA, delta, box);
    if (!hit || hit.exit < 0 || hit.enter > 1 || hit.exit - hit.enter < 1e-10) continue;
    if (hit.enter < 0) {
      // Old saves or spawned formations can start overlapping. Permit motion
      // towards the nearest exit, but never push deeper into a proxy.
      let depth = Infinity, axis = 0, sign = 0;
      for (let i = 0; i < 3; i++) {
        const left = localA[i] - box.min[i], right = box.max[i] - localA[i];
        if (Math.min(left, right) < depth) {
          depth = Math.min(left, right); axis = i; sign = left <= right ? -1 : 1;
        }
      }
      if (delta[axis] * sign >= 0) continue;
      Object.assign(hit, { enter: 0, axis, sign });
    }
    if (!first || hit.enter < first.t) {
      const normal = new Vector3().setComponent(hit.axis, hit.sign).applyQuaternion(target.quat);
      first = {
        t: hit.enter, normal,
        // Use the target's current position plus the impact offset in its frame.
        position: target.pos.map((x, i) => x + a[i] + (b[i] - a[i]) * hit.enter),
      };
    }
  }
  return first;
}

/** Test a fixed proposed pose, including cases with no translation. */
export function hullOverlaps(position, quat, colliders, target) {
  const proxies = target.metrics?.collisionProxies ?? target.def?.colliders;
  if (!colliders?.length || !proxies?.length) return false;
  const inv = target.quat.clone().invert();
  const local = new Vector3(...position).sub(new Vector3(...target.pos)).applyQuaternion(inv).toArray();
  const hull = projectHull(colliders, inv.multiply(quat));
  return proxies.some((proxy) => {
    const box = expandedBox(proxy, hull);
    return local.every((x, i) => x >= box.min[i] && x <= box.max[i]);
  });
}

/** Move a nominal berth to the exterior of every intersected proxy along the port normal. */
export function exteriorBerthOffset(localPos, localDir, relativeQuat, shipProxies, stationProxies) {
  const hull = projectHull(shipProxies, relativeQuat);
  let offset = 0;
  for (const proxy of stationProxies) {
    const hit = rayBox(localPos, localDir, expandedBox(proxy, hull));
    if (hit?.exit > offset && Number.isFinite(hit.exit)) offset = hit.exit;
  }
  return offset > 0 ? offset + 3 : 0;
}

/** First distance at which third-person zoom has cleared the ship along this ray. */
export function cameraHullDistance(localDir, proxies, desiredDistance, margin) {
  let distance = desiredDistance;
  for (const proxy of proxies) {
    const hit = rayBox([0, 0, 0], localDir, colliderLocalAABB(proxy));
    if (hit?.exit >= 0 && Number.isFinite(hit.exit)) distance = Math.max(distance, hit.exit + margin);
  }
  return distance;
}
