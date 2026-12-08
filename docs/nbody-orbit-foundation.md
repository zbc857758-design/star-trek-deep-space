# P1 finite Newtonian N-body kernel

Run `npm run test:nbody`. The three reference cases are the
[Chenciner–Montgomery figure-eight](https://arxiv.org/abs/math/0011268),
a rigidly rotating regular seven-body polygon checked against its analytic
angular velocity, and [Burrau's close-encounter three-body problem](https://adsabs.harvard.edu/pdf/1967AJ.....72..876S).
The optional `python tools/reference-nbody-burrau.py` independently evaluates
Burrau with SciPy's DOP853 (not required by the game).

The job evolves all pairs via Newtonian gravity in a local inertial frame.
Position and velocity are in coherent units, SI by default. These are point
masses, not an implementation of collision/merger or relativistic dynamics.
The embedded RK 5(4) error estimate controls the integration step; a separate
encounter cap limits steps by relative speed and gravitational timescale.
The solver refuses close encounters it cannot resolve within the configured
separation, timestep or finite force-evaluation budget. A minimum sampled
stage separation is a diagnostic, not certified continuous collision clearance.
Save only validated, finite time intervals, on a local frame independent from
the render scale; translate for galactic coordinates separately. This solver
does not run the galaxy every tick.

The finite ephemeris reader samples positions and velocities via cubic Hermite
interpolation, and refuses to extrapolate. Source precision and interpolation
precision need independent acceptance gates before navigation. The published
figure-eight is periodic, not evidence of chaos. Burrau shows finite-time
sensitivity and the same qualitative outgoing-light-body plus bound-pair
outcome at two tighter tolerances; long-time coordinates disagree enough
that this case is not yet a certified game ephemeris. No Lyapunov exponent,
infinite-time prediction, or across-sector permanent game escape is implied.
This slice does not install additional systems in the playable map.
