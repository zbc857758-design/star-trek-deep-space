# P1 two-body orbit foundation

`npm run test:kepler` runs the physics and persistence tests. The local sampler
takes versioned elements as JSON on stdin and an absolute simulation time in
seconds: `node tools/sample-kepler-orbit.mjs GAME_SECONDS < elements.json`.

The shared kernel computes positions (metres) and velocities (metres per
second), either relative to the central body or to the two-body barycentre.
The inertial Cartesian frame is right-handed with z normal to the reference
plane. A single, common simulation time is used; it does not reset on player
arrival. The local Linux store accepts **trusted server-generated** elements,
validates the bound orbit and its separation envelope, then records them once
under a stable ID in an existing private local directory. Subsequent requests
read them without calling a generator. There is one in-flight request per ID
within one authority process; separate processes still agree on the first
durably linked record, though they can both run a generator during a race.
Unreadable, invalid or corrupt records fail closed. The store is not an
account service or a client upload endpoint.

Verification includes an independent coordinate fixture calculated from
[JPL's Mercury elements at J2000](https://ssd.jpl.nasa.gov/planets/approx_pos.html),
an independent numerical Newtonian reference integration, energy and angular
momentum, symmetry about the barycentre, adverse inputs, concurrent writes and
byte-equivalent state after restart seven Julian years later. Constants use
[JPL's astrodynamic parameter table](https://ssd.jpl.nasa.gov/astro_par.html).
This is not an accurate multi-year Mercury ephemeris: the fixture is at epoch
and it excludes other planets and relativistic precession.

Scene distances currently use compressed fictional rendering units. This module
does not interpret those as physical axes or change the navigation frame.
A generated-system integration must add versioned physical metadata and an
explicit scene projection. It will also need trusted validation of client
results, a common game clock, authorization and an actual flight test. No
hyperbolic escape, mutual three-plus-body forces, strong-field relativity,
live map update or frontend behavior is implemented by this patch.
