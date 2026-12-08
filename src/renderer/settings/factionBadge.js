// Visual identity never changes tactical relation, navigation, or permissions.
const factions = Object.freeze({
  federation:'星际联邦', romulan:'罗穆兰星际帝国',
  klingon:'克林贡帝国', neutral:'归属未确认',
});

export function factionBadge(ship) {
  const key=Object.hasOwn(factions,ship?.faction) ? ship.faction : 'neutral';
  return {key,label:factions[key]};
}
