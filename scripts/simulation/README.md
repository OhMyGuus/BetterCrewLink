# Multi-lobby voice simulation

Install the desktop dependencies and Electron. Build the matching sibling server with `yarn compile` in `../BCL-Server` after installing its dependencies. Use `BCL_SERVER_REPO` for another checkout. The simulation runs the compiled signaling server and its integrated TURN implementation on loopback.

```powershell
npm run simulate:lobbies
npm run simulate:lobbies -- --lobbies=2 --players=15
npm run simulate:lobbies -- --lobbies=2 --players=15 --relay
npm run simulate:lobbies -- --lobbies=2 --players=15 --relay --reconnect-rounds=7
npm run simulate:lobbies -- --lobbies=2 --players=15 --relay --relay-workers=4 --reconnect-rounds=14
npm run simulate:lobbies -- --lobbies=4 --players=15 --relay --relay-workers=4 --players-per-instance=3 --reconnect-rounds=14
```

## Load and isolation

Three lobbies with five players each are the default. Choose 2–4 lobbies with 2–15 players each. Each wave starts one player per lobby. The default interval is 1200 ms. Use `--join-ms=0` for a burst or up to 3000 ms for gradual joins.

Each participant runs in an isolated hidden renderer with synthetic audio and silent output. Each sender has a distinct frequency. Player IDs repeat in other lobbies. Up to five players per lobby share an Electron instance and its networking resources. Use `--players-per-instance=15` to compare one instance per lobby. Changing the grouping preserves player IDs and the full WebRTC mesh.

N lobbies of P players produce N × P × (P − 1) directed streams. Two full lobbies require 420 concurrent streams on one machine. In relay mode the test allocates one worker per 140 streams, rounded up. Override with `--relay-workers=1` through `--relay-workers=6` for comparisons. This is a local test setting. The deployed server requires explicit listening ports. Run one simulation at a time. It uses UDP listeners starting at 38175 and the allocation range 42000–44400 on loopback.

## Reading the results

Use `--reconnect-rounds` to interrupt a different non-host player in each room per round. The default is one round. The maximum is the number of non-host players in a room. Between stages, peers whose signaling sockets remain connected must retain their original WebRTC connections. The 14-round run checks this across the lifetime of a full lobby test.

The test checks the initial join, an interruption of the first host, then one simultaneous interruption per room. Every receiver must have the expected roster, connected data channels and correct tones before proximity attenuation. The test checks the selected ICE route and verifies that the same streams receive additional RTP packets at least two seconds later. Each stage has a 60-second timeout starting after the final join or at interruption. Unexpected socket disconnects, cross-room peers and foreign tones fail the run.

- `connectedMs` measures time to the first complete roster with all data channels open. `tonesMs` includes the wait for every expected audio tone in the same poll. Both include join intervals. Reports are polled every 300 ms plus processing time.
- `ms` measures time to the start of the successful observation window. Every inbound audio SSRC must match the opposite peer's outbound SSRC. `observedMs` covers the subsequent packet measurement.
- `received` and `lost` sum increases in WebRTC counters across that window. `advancing` counts streams receiving fresh packets. `duringRecovery` covers the interval between windows for connections present at both boundaries. It excludes the interrupted streams and cannot measure the audio gap on them.
- `load.machinePct` measures total host CPU usage over the stage including observation. `load.serverCores` is the CPU time in core equivalents for the Node process including signaling, the test driver and TURN workers. `load.workerPct` reports each worker's event-loop utilization, not CPU usage.
- `maxClientDelayMs` tracks renderer timer delays. `maxServerDelayMs` measures event-loop delay on the signaling server. `relayUtilization` reports each TURN worker's event-loop utilization over its lifetime.
- A local synthetic test does not measure microphone quality or Internet conditions. Use separate hosts for capacity planning.

Four full lobbies create 840 directed audio streams on the test machine. For this configuration the default is three players per Electron instance, distributing the networking work across 20 instances. Sharing fewer players per instance increases process overhead. If the machine saturates, compare the stage timings and pending connection states before attributing delays to TURN.
