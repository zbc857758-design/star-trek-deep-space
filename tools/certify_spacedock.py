"""Certify the exact bounded volume used by the runtime, against the bundled GLBs."""
import hashlib
import json
from pathlib import Path
import subprocess

import numpy as np

from ship_mesh_geometry import load_glb, tube_hits

ROOT = Path(__file__).resolve().parents[1]
h, *cert = json.loads(subprocess.check_output([
    'node', '--input-type=module', '-e', '''
    import fs from 'node:fs';
    import { HANGAR, assetForCorridor } from './src/shared/spacedockCorridor.js';
    const ds = ['earth-space-dock', 'danube'].map(id => {
      const def = JSON.parse(fs.readFileSync(`ships/${id}/ship.json`));
      return { id, ...assetForCorridor(def) };
    });
    console.log(JSON.stringify([HANGAR, ...ds]));
    '''
], cwd=ROOT, text=True))

def load(a):
    path = ROOT / 'ships' / a['id'] / a['model']
    assert hashlib.sha256(path.read_bytes()).hexdigest() == a['sha']
    return load_glb(path, a['length'])

_, tris, _, _ = load(cert[0])
shuttle, _, _, _ = load(cert[1])
extents = np.max(np.abs(shuttle), axis=0)
# Actual body + allowed tracking error and small margin for orbit-frame change.
assert extents[0]+0.5+0.1 < h['halfWidth']
assert extents[1]+0.4+0.1 < h['halfHeight']
assert h['centerAtBerth'] - extents[2] - 0.1 - 0.1 >= h['tubeMin']
assert h['outer']+0.5+24 < h['tubeMax']
half = [h['halfWidth'], h['halfHeight']]
assert tube_hits(tris, h['direction'], h['origin'], half, h['tubeMin'], h['tubeMax']) is None
blocked_until = tube_hits(tris, h['direction'], h['origin'], half, 0.6, h['tubeMax'])
assert 0.6 < blocked_until < h['tubeMin'], blocked_until
# No certificate for the original +X wall. This is a positive intersection control.
assert tube_hits(tris, [1,0,0], h['origin'], half, h['tubeMin'], h['tubeMax']) > 900
print(json.dumps({
    'triangles_tested': len(tris), 'shuttle_half_extents_m': extents.tolist(),
    'certified_rectangle_m': [2*v for v in half], 'interval_m': [h['tubeMin'],h['tubeMax']],
    'first_wall_if_extended_m': blocked_until, 'port_center_m': h['centerAtBerth'],
}, indent=2))
