# P1 first moving generation fixture

On the first visit to the P1 generated system, its second catalog planet
(P02) receives one versioned Newtonian, weak-field orbit in the local
exploration save. Other P1 planets, earlier visited P1 saves, Sol and P0
regions remain in their former static frames. The entry/return gates remain
fixed. Visiting alone does not scan or name anything.

The physical orbit uses a representative stellar mass, a versioned SI axis
and a single explicit 1/1024 position and velocity projection. Local rendered
planet radii and ship gravity are still gameplay-scaled, not a full physical
model for the entire generated system. P02 is treated as a test body about the
host. The local game uses UTC on entry/restart and advances that same orbit
time with simulation steps (1× when this fixture is active). The link is a
local preview, not the persistent shared server clock or client-worker
assignment requested for formal multiplayer. Expansion beyond this fixture, stars and planets mutually perturbing
each other, and relativistic or escaping trajectories are still to be implemented.

The chart, mesh and collision body share a center; warp arrival matches the
planet's projected velocity. Sweeps against the moving body are computed in
its relative frame and the contact point is moved to its end-of-step center.
Straight warp legs obstructed by another body warn before engagement; automatic routing around it is not implemented. Survey and near-planet detail use relative velocities. Static saves do not
migrate merely by being opened.
