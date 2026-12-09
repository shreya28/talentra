# Talentra — Scaling Notes

Guidance for growing beyond a single instance and a modest data volume. None of this has been load-tested. Treat the thresholds as starting assumptions to validate, not as measurements.

## Application tier

- **Stateless servers.** Sessions live in PostgreSQL, so any instance can serve any request.
- **Rate limiting** is in memory today (`src/lib/api/rate-limit.ts`). That is correct for one instance only. With several instances, move it to a shared store such as Redis, keeping the same `rateLimit(key, limit, windowMs)` interface.
- **Database connections.** Each instance opens a pool of 10 connections (`src/lib/db.ts`). Size the pool against PostgreSQL's `max_connections`, or put PgBouncer (transaction mode) in front.
- **Background work.** Notifications are written in the same transaction as the change that triggers them, using `notification` and `notification_delivery`. External delivery (email, SMS) should be a separate worker that reads pending delivery rows. That keeps request latency independent of providers.

## Database

- **Pagination.** Large lists (audit trail, notifications) use keyset pagination on time-ordered UUIDv7 ids. The job board and user list use offset pagination capped at 500 and 1,000 pages. Switch them to keyset if those lists grow large.
- **Search.** Job, person, organisation and skill search use `pg_trgm` GIN indexes. A partial index covers only published jobs on the board. Consider a dedicated search engine when ranking and facets outgrow SQL.
- **High-volume tables:**
  - `audit_log` and `login_event`: partition by month on `created_at`; detach and archive old partitions according to the retention policy.
  - `application`, `application_status_history`: hash-partition by `job_requirement_id` if a single table becomes unwieldy.
  - `notification`: partition by month, or prune read notifications after a retention window.
- **Read replicas.** Analytics and reporting queries can be pointed at a replica. Writes, and anything that depends on read-your-writes, stay on the primary.
- **Retention and privacy (DPDP).** Define retention periods for login events, audit logs, profile views and deleted accounts, and purge them with scheduled jobs. Audit logs are append-only, so retention must happen by dropping whole partitions, not by deleting rows.

## Files

- Resume upload is not built yet; seeded resumes are metadata only. When it is built, put it behind a storage adapter: local disk under `UPLOAD_DIR` in development; in production, object storage with private buckets and short-lived signed URLs. Never serve uploads from a public path.
