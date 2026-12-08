# P1 local galaxy generation adapter

Run `npm run test:galaxy-pool` and `node tools/benchmark-galaxy-workers.mjs 1 0`.
The first benchmark argument is `main`, `1`, `2` or `4`. Use the same trial
number for all methods and use a separate process for each run. The trial
selects a deterministic request set: 720 batches of 192 systems, eight
concurrent requests, warmed workers, no response cache. The benchmark includes
response serialization and hashing. Event-loop delay uses a 5 ms sampler;
the RSS peak includes all the process's threads and the warm-up. These are
local measurements, not player framerate, public server capacity or an upload
benchmark.

`createGalaxyGenerationPool` is a local server adapter, not an exposed
endpoint. It keeps catalog-only summaries separate from full system manifests.
Requests accept a known universe, a bounded list of canonical addresses,
and optional cancellation. For a JSON response, use `encoding: 'json'` to
serialize in the worker and avoid parsing/re-encoding in the server loop.
Future route code must authorize full manifests before calling this adapter;
there are no account or discovery rules in the pool.

The fixed worker count, bounded batch, wait queue, per-key waiters, LRU and
job deadline prevent unbounded growth. A cancelled queued job with no
listeners is removed. Running batches are finite and may finish if everyone
cancels; abandoned results are not cached. A running timeout retires that
thread, and subsequent jobs can create a replacement once it exits. This
is an in-memory result cache, not canonical first-orbit persistence. The
worker only loads the bundled catalog generator. It does not accept scripts
or remote code, generate meshes or run climate. Launch with fewer workers
when other game services need the CPU or the process is near its RAM budget.
