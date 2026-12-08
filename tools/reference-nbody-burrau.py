"""Independent optional diagnostic (Python 3 + NumPy + SciPy; no game dependency)."""
import numpy as np
from scipy.integrate import solve_ivp

MASS = np.array([3, 4, 5])
START = np.array([[0, 4, 0, 0, 0, 0], [3, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]], float)


def derivative(_time, state):
    rows = state.reshape(3, 6)
    positions = rows[:, :3]
    deltas = positions[None, :, :] - positions[:, None, :]
    distance_cube = np.linalg.norm(deltas, axis=2) ** 3
    np.fill_diagonal(distance_cube, np.inf)
    acceleration = np.sum(deltas * MASS[None, :, None] / distance_cube[:, :, None], axis=1)
    return np.concatenate((rows[:, 3:], acceleration), axis=1).ravel()


for eps in (1e-11, 1e-13):
    result = solve_ivp(derivative, (0, 80), START.ravel(), method="DOP853",
                       rtol=eps, atol=eps / 10, t_eval=[40, 80])
    if not result.success:
        raise RuntimeError(result.message)
    for t, state in zip(result.t, result.y.T):
        print(f"rtol={eps}, t={t:.0f}, evaluations={result.nfev}, light={state[:6].tolist()}")
