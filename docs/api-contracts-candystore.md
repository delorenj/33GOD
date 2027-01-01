# Candystore HTTP API Contracts

## Ingestion

`GET /dapr/subscribe` declares the wildcard Bloodbank event subscription by default. Dapr delivers to `POST /events/all`; explicit legacy routes exist when explicit subscription mode is selected.

| Outcome | HTTP | Dapr status | Meaning |
|---|---:|---|---|
| New event | 200 | `SUCCESS` | Inserted |
| Existing UUID | 200 | `SUCCESS` | Deduplicated without content comparison |
| Invalid JSON/envelope/time or permanent DB rejection | 200 | `DROP` | Dead-letter attempted |
| Other/transient exception | 500 | `RETRY` | Delivery retried |

Candystore requires truthy `id`, `source`, `type`, `time`, `producer`, `service`, `domain`, and `kind`, plus UUID/time parsing. This is not full Bloodbank validation.

## Health

- `GET /healthz`: process liveness, unconditional 204.
- `GET /readyz`: database `SELECT 1`, 204 or 503.

## Event Reads

- `GET /events` (`data=0` is the light list: no event payloads; `data` stays on by default because other repos read it)
- `GET /events/stream`: the same list while it happens, as Server-Sent Events (`candystore/docs/stream.md`)
- `GET /events/:id`
- `GET /events/:id/raw`
- `GET /events/:id/summary`
- `GET /events/stream`: the same filters, live, as server-sent events (`candystore/docs/stream.md`). Not deployed yet.

List filters: comma-separated `type` and `scope`, `domain`, inclusive `from`/`to`, `correlationid`, `producer`, `service`, `cli`, substring `project`, `limit` (1–1000), and nonnegative `offset`.

## Session and Aggregate Reads

- `GET /sessions/:correlationid`
- `GET /sessions/:correlationid/summary`
- `GET /summary/heatmap`
- `GET /summary/daily`
- `GET /summary/by-cli`
- `GET /summary/by-project`
- `GET /summary/timeline`: counts per column for the `/events` filters, with the `window` counted.

## Limitations

The API is unauthenticated. Pagination lacks stable secondary ordering. Invalid GET parameters and database errors are not consistently structured. Non-UUID correlations may be stored as null and become unqueryable. No dead-letter list/export/replay, event replay, or broker republish API exists.

Holocene should call the standalone service through host loopback `http://127.0.0.1:8683` in the current split topology.
