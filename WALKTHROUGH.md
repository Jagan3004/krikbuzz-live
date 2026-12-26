# Krikbuzz Live: walkthrough guide

Use this guide to prepare for the interview. Read the linked code and describe your own work and AI assistance honestly; these notes are a starting point, not a substitute for understanding the implementation.

## 1. Explain the project in 30 seconds

Krikbuzz Live is a cricket match centre with a live score, ball-by-ball feed, over predictions, a leaderboard, chat and match questions. A simulator produces deliveries for the `demo` match. The React client receives live events over WebSockets, and the Node.js server stores match data in a database. Gemini can add commentary and help moderate chat. Real fixtures are an optional external feed; the `demo` match is simulated.

## 2. Show the app

1. Open the public app. It may take a moment to wake up on Render's free plan.
2. Choose the **demo** match and watch the score and ball feed change.
3. Sign in as the demo fan using **Fill Demo Fan**, or create a fan account.
4. Submit a prediction for the next available over. Show the leaderboard after the over completes.
5. Send a respectful chat message and ask a question such as “Who is the top scorer?”
6. Disconnect and reconnect the network. Explain how the client asks for the balls it missed. The interface may offer a network toggle for this demonstration.

The public admin password is configured privately in Render. The **Fill Demo Admin** button uses local development credentials and does not currently log in to the public preview. Do not reveal the private password during the walkthrough.

## 3. Trace one ball through the system

1. The simulator creates a delivery for `demo`, normally every 2.5 seconds while the service is running.
2. The server saves the delivery, including a sequence number and cricket data such as runs, wickets and whether the ball was legal.
3. The server broadcasts the ball to connected fans using WebSockets. The client updates its display.
4. Commentary generation runs separately so it does not hold up the ball. If Gemini fails or times out, the app keeps a local fallback line.

Start reading at [`server/src/cricket/simulator.ts`](server/src/cricket/simulator.ts), then look at [`server/src/realtime/wsHub.ts`](server/src/realtime/wsHub.ts) and [`server/src/ai/commentary.ts`](server/src/ai/commentary.ts).

## 4. Prepare for the three main questions

### How does a fan catch up after losing network?

Every stored ball has an increasing sequence number. The client remembers the last one it received and reconnects with `?since=<seq>`. The server registers the connection in replay mode, reads later balls from the database in order, and queues new live events while it reads. It then sends the queued balls, skips duplicates and switches the connection to live mode. This avoids a gap between replay and the live stream.

Code: [`server/src/realtime/wsHub.ts`](server/src/realtime/wsHub.ts).

### How do you stop AI from inventing statistics?

For match questions, the server calculates figures from stored balls and the scorecard. Known questions use fixed answer templates. For some other questions, the model can choose a supported question type, but the displayed answer is still built from stored data; unsupported questions are refused.

This is not a guarantee that every AI output is correct. Commentary and innings summaries check numbers against the input, but that check does not catch every false statement or relationship. Question classification can also be wrong. If Gemini is unavailable, the app uses local fallbacks; moderation can miss abuse.

Code: [`server/src/ai/askMatch.ts`](server/src/ai/askMatch.ts), [`server/src/ai/commentary.ts`](server/src/ai/commentary.ts) and [`server/src/ai/moderation.ts`](server/src/ai/moderation.ts).

### What breaks first at 100,000 fans?

One Node.js process has limits on open connections, memory and how quickly it can send events. A large number of simultaneous reconnects can also overload database reads. I would measure the bottleneck, split WebSocket connections across multiple instances, share events through Redis or another broker, cache recent balls and snapshots, and test reconnect storms. The current public preview runs one instance; the multi-instance setup has not been verified end-to-end with real Redis and Postgres.

## 5. Explain predictions and chat

- **Predictions:** A fan chooses `0-5`, `6-10` or `11+` for the next eligible over. The database prevents duplicate entries and checks the over lock in a transaction. A correct bucket scores 10 points, an adjacent bucket scores 3, and a non-adjacent bucket scores 0.
- **Chat:** Signed-in fans can send messages. The server applies a limit of five messages per ten seconds and moderation; blocked messages return HTTP 422. The current rate limiter is per process, so multiple instances would need a shared limiter.
- **Roles:** Public signup creates fan accounts. The server checks the role before allowing admin actions such as simulation controls.

Code: [`server/src/routes/predictions.ts`](server/src/routes/predictions.ts), [`server/src/routes/chat.ts`](server/src/routes/chat.ts) and [`server/src/routes/simulate.ts`](server/src/routes/simulate.ts).

## 6. Be precise about testing and limits

- `npm test` passed 14 local tests; `npm run typecheck` passed.
- A public test connected 50 clients, observed two deliveries at all clients and replayed two missed deliveries. The arrival spreads were 523 ms and 50 ms. This measures the difference between client arrivals, not the full server-to-client latency.
- Gemini has produced AI commentary on the public preview, but rate limits and timeouts have also caused fallback commentary. The requirement for AI commentary on every ball is therefore not proven.
- Render's free web service can sleep, and the current free database expires on 25 January 2027. This does not guarantee availability through 31 January.
- Real fixture coverage and freshness depend on the cricket data provider and its quota. A simulated ball is not a real match event.
- Browser wicket notifications require the app to be open; they are not background Web Push.

For setup and API endpoints, see [`README.md`](README.md). For the diagram and storage trade-offs, see [`ARCHITECTURE.md`](ARCHITECTURE.md).
