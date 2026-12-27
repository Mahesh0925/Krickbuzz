# Krikbuzz Live — Audit and Fix Report

## Summary


## Fixes applied

- Removed raw signup passwords from user objects, API responses, and newly persisted snapshots. Legacy snapshot passwords are stripped during restore.
- Added seven-day JWT expiry and required `JWT_SECRET` in production.
- Restricted CORS to configured frontend origins and limited JSON request bodies.
- Validated login input, match IDs, sequence cursors, and prediction innings/over values.
- Enforced predictions for only the current innings' next over; the first delivery (including an illegal delivery) locks that over.
- Corrected prediction points to 10 for an exact bucket, 3 for an adjacent bucket, and 0 otherwise.
- Added correct leaderboard exact-pick counts.
- Added no-ball deliveries, preserved runs from the bat on no-balls, kept wides/no-balls out of legal-ball counts, corrected delivery over/ball labels, and rotated bowlers after six legal balls.
- Made delivery sequence numbers monotonic across admin restarts and added a match cycle so reconnecting clients discard old-cycle cached balls.
- Added `matchId=demo` to WebSocket clients and the load-test client; validated WebSocket cursors on the server.
- Fixed duplicate/missed fan chat updates around HTTP responses and WebSocket reconnects.
- Added a grounded Ask the Match phrasing step: the server computes the verified answer first, and Gemini can only rephrase it. Deterministic answers remain the fallback.
- Replaced the discontinued `gemini-2.0-flash` model ID with configurable `gemini-3.8-flash` by default. Gemini API keys are sent in a request header rather than a URL query parameter.

## Historical checks performed

| Check | Result |
|---|---|
| Backend TypeScript build | Passed |
| Frontend TypeScript check | Passed |
| Backend test-file TypeScript check | Passed |
| HTTP smoke tests: health, signup/login, admin bootstrap, predictions, chat moderation, Ask Match | Passed |
| Password not returned by signup/login | Passed |
| Prediction next-over validation and lock | Passed |
| Completed-over prediction scoring | Passed (exact bucket awarded 10) |
| WebSocket replay, live delivery, reconnect, restart sequence | Passed |
| 10-client WebSocket load exercise, 5-second run | Passed; all clients received the same ordered sequence; observed p95 delivery latency was 8 ms in this local run |
| Full Vitest suite | Not run: the uploaded `node_modules` contained Windows-only native packages; this Linux environment had no package-registry access to reinstall them |
| Real PostgreSQL/Redis persistence | Not run: no database services were available in this environment |
| Live Gemini requests | Not run: provider credentials were not used during the audit |

The local 10-client load result is a smoke test only; it is not a production capacity claim.

## Important limitations remaining

- The demo match is a single in-memory match engine with an `AppState` snapshot. It is not a row-level transactional cricket engine.
- Do not deploy multiple backend replicas yet. Each instance still owns its own simulator and working state; Redis Pub/Sub does not provide durable replay or simulator leader election.
- Australia’s first innings remains a fixed demo scorecard; India’s chase is simulated.
- Gemini moderation falls back to a small deterministic blocked-word list when the provider is unavailable. This fallback is not equivalent to full semantic moderation.
- Push notifications and voice Ask Match remain future work.
- The project is not verified for 100,000 concurrent fans.

## Secret handling

The original uploaded archive included a populated `.env` file containing database/Redis connection details, a JWT secret, a Gemini API key, and admin credentials. The repaired archive intentionally excludes `.env` and includes only `.env.example`. Rotate any real credentials from that original file before publishing the repository or deploying it. Never commit `.env`.


