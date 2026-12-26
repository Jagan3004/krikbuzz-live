# Krikbuzz Live architecture

```mermaid
flowchart LR
  Browser[Mobile web client] -->|REST| API[Node API]
  Browser <-->|WebSocket /ws| Hub[Match hub]
  Simulator[Demo ball simulator] --> Store[(SQLite or Postgres)]
  API <--> Store
  Simulator --> Bus[Local bus or Redis pub/sub]
  Bus --> Hub
  Simulator -. asynchronous commentary and summaries .-> LLM[Configured LLM]
  API -. question intent and chat moderation .-> LLM
```

The Node service serves the built React client, HTTP API and WebSocket endpoint. One simulator produces a demo delivery every 2.5 seconds in normal operation. Its sequence never resets between match cycles. No external score provider is needed for the demo.

## Data model

- `users`: id, unique email, salted password hash, name and server-assigned role.
- `matches`: team/squad metadata, current cycle and innings, last sequence and simulator state.
- `balls`: match, monotonic sequence, cycle, innings, over, legality, batters, bowler, runs, extras, wicket and commentary. `(match_id, seq)` is unique.
- `predictions`: fan, match, cycle, innings, over, bucket, scoring status and points. One row per fan per over is enforced by a unique constraint.
- `chat_messages` and `innings_summaries`: persisted match messages and three-highlight summaries.

SQLite uses a write transaction and Postgres locks the match row when inserting a ball or prediction. The prediction transaction rechecks the current cycle, over lock and next eligible over before insertion. Completed overs are scored from their delivery records and the leaderboard is broadcast.

## Reconnection and fan-out

A socket joins its match room in replay mode. Live events arriving during the database query are queued. Balls after `since` are sent in ascending sequence, then queued balls are sorted and deduplicated before switching to live mode. A snapshot follows. The local 50-client test measures delivery to sockets on one machine; it does not prove latency over a public network.

## AI and limitations

The ball is stored and broadcast before model commentary is requested asynchronously. An innings summary is also generated asynchronously. Without an LLM key the service uses deterministic commentary, answers and moderation; this fallback is useful for development but is not an LLM. Q&A templates compute facts directly from the scorecard; a model may select a supported intent but cannot return free-form statistics. A classifier can misunderstand the question. Model commentary and summaries use number checks, but those checks cannot establish every factual relationship. Moderation falls back to keyword/rule checks when the provider is unavailable and can miss abuse.

SQLite is appropriate for a single demo instance on persistent storage. For multiple gateways, use shared Postgres and Redis pub/sub and enable the simulator on exactly one node. Redis and Postgres are supported by the code and Docker configuration but the automated two-instance test uses a mock broker. Chat rate limiting currently lives in each process; distributed enforcement needs a shared limiter. At 100,000 fans, connection memory, event-loop fan-out and simultaneous replay reads require measurement, gateway sharding, cached snapshots and backpressure.

The service-worker notification is triggered by an open client's wicket event, not a background Web Push subscription. Real match feeds are optional, may lag, and depend on provider coverage and quota. A public preview exists, but its free service can sleep and its free database expires on 25 January 2027. A public 50-client test checked sampled fan-out spread and replay; it did not establish absolute end-to-end latency.
