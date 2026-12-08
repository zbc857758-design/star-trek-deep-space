import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { factionBadge } from '../src/renderer/settings/factionBadge.js';
import { normalizeShipDef } from '../src/shared/ship/shipConfig.js';

test('known faction badges derive from identity, not tactical hostility',()=>{
  assert.equal(factionBadge(normalizeShipDef({id:'unknown',role:'enemy'})).key,'neutral');
  assert.equal(factionBadge(normalizeShipDef({id:'fed',role:'enemy',faction:'federation'})).key,'federation');
  assert.equal(factionBadge({faction:'klingon',role:'friendly'}).key,'klingon');
  assert.equal(factionBadge({faction:'<svg>'}).key,'neutral');
  const ship=JSON.parse(readFileSync(new URL('../ships/dderidex/ship.json',import.meta.url)));
  assert.equal(factionBadge(normalizeShipDef(ship)).key,'romulan');
});
