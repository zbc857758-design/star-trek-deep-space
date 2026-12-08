# Procedural black-hole optical scene

The visual comparison target is the light bending and layered disk of
*Interstellar*, not a copy of a film frame or a claim to match DNGR.
Reference: [James, von Tunzelmann, Franklin and Thorne](https://authors.library.caltech.edu/records/njdcq-95891).
The effect uses no star texture or black-hole image. Each profile uses a
stable seed, physical mass, dimensionless spin, disk feeding parameter
and axis. Mass changes the physical size and disk temperature scale; spin
changes the photon trajectories and inner stable disk edge, not just color.
A low-activity or inactive case can have no visible accretion disk.

The reference CPU tracer integrates backward Schwarzschild or Kerr null
geodesics from a finite static camera. It tracks disk intersections and
photon escape/capture; it applies a thin disk emission approximation,
redshift and Doppler beaming. Brightness and filaments are procedurally
modeled, not GR magnetohydrodynamics. Postprocessing adds highlight bloom.
WebGL2 implements the same physical ray family using nonsingular spherical
angular state to avoid numerical streaks along the polar seam. The color
stage reads only its own HDR (or encoded LDR) render target. No environment
map is loaded. It runs only while a safe observatory dialog is open, with
bounded pixels and one in-flight frame, not across the whole game.
A fully integrated third-person lensing pass, volumetric tilted disks, jets,
all observer orientations and GPU/native Windows benchmarks are not yet
provided. Do not describe current work as cinema parity or a full GR flight
engine.

Local Schwarzschild region: **弦渊 · 黑洞观测区**, then select the explicitly
marked safe observation waypoint. The non-rotating local art profile and
the test probe share the same mass and spin assumption. The probe follows a
bound Schwarzschild geodesic; the ship does not. The radius used for the
navigation exclusion is deliberately larger than the horizon and probe
orbit, and the gravitational value in the remaining ship sandbox is not a
general-relativistic substitute. Viewing Kerr render tests does not make the
current local Schwarzschild orbit Kerr. The dashboard rejects launches
to an internal target; there is no gameplay astrodynamic autopilot into
a black hole.

Development reference:
`g++ -std=c++17 -O3 -fopenmp tools/black-hole/relativistic-film.cpp -o black-hole-film`
then `./black-hole-film --self-test`. It checks Schwarzschild's photon
capture boundary, spin-zero limit, spin asymmetry, and agreement with the
analytically known Kerr equatorial photon orbit. See the source command
arguments for a reproducible high-resolution render.

## Exterior camera composition

The exterior layer adds a full-screen, depth-independent sky pass ahead
of the actual hull and other 3D scene geometry. Its pixel rays are determined
by the active chase camera's position, forward/right/up directions, vertical
FOV, and the physical disk axis. The old normal sky is not modified; other
systems retain it. A procedural transfer color buffer is allocated only
inside the calibrated optical range. It is discarded on leaving the region,
during warp and while the instrument dialog owns the optical view. A bounded
frame queue never uses a GPU readback for normal gameplay. Far from the
angular neighborhood of the black hole the shader fades out very weak
bending into its procedural sky to avoid paying for all rays.
A simplified distance-dependent disk key light replaces the local Sol-style
light while inside the observation region and is restored when leaving.
This is visual lighting, not a full curved-spacetime illuminance integral.

The GPU canvas is a generated output, not a fixed black-hole image. Ray
maps include overscan. During rotation the background pass projects the
last completed map into the new camera pose, with no new ray integration
on the foreground frame. Uncovered pixels feather to the same procedural
world stars used by distant rays in the optical pass. Excessive translation,
long history age and views behind the old camera have an explicit fallback,
not extrapolation of stale pixels. The renderer tracks completed passes,
reuse and pass wait, but software measurements are not native GPU timings.
Native GPU speed, stronger detail and cinematic motion acceptance remain
open.
