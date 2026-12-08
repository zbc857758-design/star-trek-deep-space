// A camera path only. The ship and the black hole keep their actual world positions.
export function blackHoleFilmFraming(elapsed_s,shipRadius_m,aspect) {
  const t=Math.max(0,elapsed_s);
  const sway=Math.sin(t*Math.PI/11);
  const verticalFov_deg=34;
  const dz=6*Math.max(70,shipRadius_m);
  const v=Math.tan(verticalFov_deg*Math.PI/360);
  return {
    verticalFov_deg, roll_rad:.18+.039*sway, distance_m:dz,
    lateral_m:dz*v*aspect*(.89-.21*sway),
    rise_m:dz*v*(.63+.08*sway),
    sightX:.105+.031*sway, sightY:.029,
  };
}
