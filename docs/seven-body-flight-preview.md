# Seven-body local flight preview

The exploration bridge offers “在星图定位七曜试飞区” after the neighbor-system
research upload. The route is a real warp gate; the region contains seven
moving members and the usual home gate. Earlier gates, exploration rewards
and catalogs are untouched. It is a special preview, not a higher rate of
rare systems in ordinary generation and not the final showcase sector.

The symmetric seven-member fixture is numerically integrated at build time.
The game never solves it on each launch or frame. The checked-in, versioned
star track has 193 samples and a duration of about 621 local game days.
Validation checked 769 time samples against a separate finer integration and
an analytic configuration reference; largest checked projected differences
were about 0.055 m in position and 0.00000059 m/s in velocity. This is a finite
test interval, not a proof that arbitrary seven-body systems are stable.
Navigation uses the same positions and velocities as visuals and collision.
This fixture uses a local epoch saved on first entry; it does not implement
an online clock or a first player's compute/return flow. After the finite
ephemeris expires it no longer offers stellar navigation; no extrapolation
or periodic replay is performed. The home gate remains usable. Last known
geometry is retained conservatively until departure. This is not a deployed
multiplayer region.

Rebuild the reference data with `node tools/bake-seven-track.mjs`. When the
file changes for reasons beyond regenerating the same version, use a new
track version instead of silently changing the orbit of existing saves.
Lagrange's unequally weighted circular and elliptic solutions are now
regression fixtures in `npm run test:nbody`; they are not another playable
gate in this preview.
