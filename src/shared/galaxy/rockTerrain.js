// Height-envelope prototype, not a real geologic history model. Seed and
// physical inputs are pinned so demand loading never changes the surface.
export function rockyTerrain(planet,seed) {
  if (planet.kind!=='rock') return null;
  const hash=[...planet.id].reduce((x,c)=>Math.imul(x^c.charCodeAt(0),16777619)>>>0,seed);
  const relief=Math.min(3500,planet.radius_m*.002,13000/planet.gravity_surface);
  return {
    seed:hash%4096, continentAmp:Math.round(.33*relief),
    mountainAmp:Math.round(relief), detailAmp:Math.round(.024*relief),
    ridgeBias:.22, craterAmp:0,
  };
}
export const ROCK_PALETTE=[[0,0x684a38],[110,0x9c7351],[1000,0xb89a7b],[4000,0xc9b8a1]].map(([h,c])=>
  ({h,rgb:[(c>>>16)/255,((c>>>8)&255)/255,(c&255)/255]}));
