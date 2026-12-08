import { normalizeShipDef } from './shipConfig.js';

// A camera and simulated collision bounds, not a mesh or a ship asset.
// Kept out of the user catalog so it cannot be edited/deleted as a model.
export const MODEL_FREE_FLIGHT = Object.freeze(normalizeShipDef({
  id: 'model-free-flight', name: '无舰模飞行', class: '飞行模拟', role: 'player',
  playable: true, sceneDefault: false, length_m: 12,
  orbit: { bodyKey: 'earth', alt_m: 1_200_000, phase: 0, direction: 'prograde' },
}));
export const MODEL_FREE_COLLISION = Object.freeze([
  Object.freeze({ type: 'obb', center: Object.freeze([0,0,0]), halfExtents: Object.freeze([2,2,6]) }),
]);
