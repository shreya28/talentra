# Integration boundaries and legacy sync (REQ-091, REQ-092, REQ-093)

> Claude-drafted, awaiting review (D-006). Live integration is out of scope (OOS-02): each boundary is modelled
> as tables and rules only. The nine boundaries are the `integration_boundary` lookup. Every exchange can be
> logged in `integration_event`: direction, an idempotency key unique per boundary and direction, a SHA-256 of
> the payload (never the payload), the row it concerns, and an error code. Retained 1 year.

## Per boundary (REQ-091)

| Boundary | Owner of the data | Stored here | Only referenced | Failure behaviour | Idempotency | Audit |
|---|---|---|---|---|---|---|
| `payment_gateway` | Gateway owns card and bank data; Talentra owns orders, credits and invoices. | Order (amount, currency, credits to add, status), gateway order and refund references, event ids, payload hash. | Card, UPI and bank details: **never stored** (REQ-092). | An order stays `created` or `pending` until a gateway event moves it; it expires at `expires_at`. Credits are added only by a ledger entry on a success event, so a lost callback adds nothing and a reconciliation job re-asks the gateway. | `payment_order.idempotency_key` and `uq_payment_event_gateway_event_id`: a replayed webhook is refused by the unique key. | `payment_recorded`, `refund_recorded` (D-025); `payment_event` is append-only. |
| `identity_verification` | Provider owns the check; Talentra owns the result. | Provider reference, match result, time of check. | The identity document and the raw number: only an HMAC token and the last 4 characters (REQ-092). | No answer leaves `is_match` NULL (three-state, D-024); the organisation stays `pending` and cannot publish (BR-010). | `uq_verification_check_idempotency_key`. | `organisation_verified`, `organisation_rejected`. |
| `tax_verification` | As identity verification, for GST and PAN style identifiers. | As above. | Raw identifier: HMAC token and last 4 only. | As above. | As above. | As above. |
| `fulfilment_system` | Gig fulfilment partner owns on-the-ground status. | Assignment, work window, status, `status_reconciled_at`. | The partner's job id, in `external_reference`. | Status is reconciled daily (A-07); `status_reconciled_at` records the last reconciliation, NULL until the first, so unreconciled assignments are found by query. | `integration_event` key per message. | Status history on the assignment; earnings snapshots append-only. |
| `sms_provider` | Provider owns delivery receipts. | Delivery row: channel, status, provider message reference, attempt count (≤ 10), failure reason. | Message body: **not stored** on the delivery; the notification keeps a payload of ids, redacted and purged after 1 year (REQ-092). | Retries up to 10 attempts, then `failed`; the in-app notification still exists. | Provider message reference per delivery; `integration_event` for receipts. | Delivery history; no personal content. |
| `email_provider` | As SMS. | As SMS. | As SMS. | As SMS. | As SMS. | As SMS. |
| `whatsapp_provider` | As SMS. | As SMS; consent for the channel in `consent_record`. | As SMS. | As SMS; the sender checks the latest consent (`v_current_consent`) before creating a delivery (an application rule, not enforced in the database). | As SMS. | `consent_changed`. |
| `legacy_hr_system` | Legacy system owns its own ids; Talentra owns profiles and applications after migration. | Mapping only: `external_reference` (one platform row to one external id per boundary, both directions unique). | Everything else in the legacy system. | A conflicting mapping is refused by the unique keys; sync stops for that row and writes an `integration_event` with an error code. | `uq_external_reference_boundary_table_external_id` plus the event key. | `integration_event`. |
| `analytics_export` | Talentra. | The marts (`an_*`), with ids and codes only. | — | Export is read-only; a failed export is rerun. | Export batch key in `integration_event`. | `data_exported`, written by the application (security note §4). |

## Legacy sync direction and conflict rule (REQ-093)

Q-03 is open: the docket does not list the legacy fields, and the ETL requirement is deferred (OOS-04). The
proposal below is a default for review, not a confirmed design: `[CONFIRM: legacy field list and owner, Q-03]`.

| Field group | Direction | Conflict rule |
|---|---|---|
| Person identity (name, e-mail, phone) | Legacy → Talentra, once at migration; Talentra owns it afterwards | Talentra wins after migration; the candidate is the source of truth for their own data. |
| Employment and education history | Legacy → Talentra at migration | Talentra wins; the candidate may edit. |
| Requirement and application status | Talentra → legacy | Talentra wins; legacy is read-only for these. |
| Organisation and recruiter mapping | Both ways during transition | Last writer wins on `updated_at`, and the losing value is logged in `integration_event` with error code `conflict_overwritten` for review. |
| External ids | Both ways | Never overwritten: a different external id for an existing mapping is a conflict and is refused. |
