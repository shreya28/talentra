"""Generate the lookup-table DDL and seed data from one definition.

Rule group 3 of the hackathon docket: enumerations are lookup tables with translated display names.
Every lookup has the same shape, so it is generated here instead of hand-written 50 times.
Status lookups also get a transition table (step 8, state machines) that a trigger enforces.

Usage:  python db/tools/build_lookups.py
Writes: db/schema/02_lookups.sql and db/seed/01_lookup_data.sql
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# name -> (definition, [codes])  ; codes are snake_case, English label derived from the code
SIMPLE = {
    "platform_role": ("A role a user can hold on the platform.", [
        "super_admin", "admin", "account_admin", "candidate", "employer", "recruiter", "consultant",
        "placement_officer", "gig_worker", "support_agent", "data_protection_officer"]),
    "org_member_role": ("A person's role inside an organisation.", [
        "account_admin", "employer", "recruiter", "placement_officer", "consultant"]),
    "organisation_type": ("Kind of organisation.", [
        "employer", "staffing_agency", "consultancy", "educational_institution", "platform_operator"]),
    "company_size_band": ("Head-count band of an organisation.", [
        "size_1_10", "size_11_50", "size_51_200", "size_201_1000", "size_1001_5000", "size_5001_plus"]),
    "registration_channel": ("How an account was created.", ["self", "placement_officer_bulk", "admin_created"]),
    "consent_purpose": ("Purpose for which personal data is processed (DPDP Act 2023).", [
        "account_service", "profile_visible_to_employers", "job_alerts", "marketing", "analytics"]),
    "identifier_type": ("Kind of organisation identifier.", ["gstin", "pan", "cin", "llpin", "udyam"]),
    "audit_action": ("A sensitive action written to the audit trail.", [
        "login_succeeded", "login_failed", "login_refused_device_limit", "session_revoked", "role_granted",
        "role_revoked", "user_blocked", "user_unblocked", "profile_downloaded", "data_exported",
        "organisation_verified", "organisation_rejected", "licence_changed", "seat_assigned", "seat_released",
        "payment_recorded", "refund_recorded", "wallet_adjusted", "record_deleted", "erasure_completed",
        "consent_changed", "password_changed"]),
    "session_end_reason": ("Why a session ended.", ["logout", "expired", "revoked_by_user", "revoked_by_admin", "replaced"]),
    "notification_channel": ("Channel a notification is delivered through.", ["in_app", "email", "sms", "whatsapp", "push"]),
    "notification_type": ("Business event a notification is about.", [
        "application_status_changed", "job_alert_match", "interview_scheduled", "offer_extended",
        "consultant_request_decided", "gig_application_decided", "payment_succeeded", "low_wallet_balance",
        "ticket_updated", "outreach_message", "erasure_notice"]),
    "ticket_priority": ("Priority of a support ticket.", ["low", "normal", "high", "urgent"]),
    "proficiency_level": ("Self-declared proficiency in a skill or language.", ["beginner", "intermediate", "advanced", "expert"]),
    "ledger_entry_type": ("Kind of wallet ledger entry.", [
        "recharge", "consumption", "refund", "adjustment", "reversal"]),
    "rate_unit": ("Unit a rate is charged per.", ["per_hour", "per_day", "per_item", "per_event"]),
    "price_type": ("How a gig is priced.", ["fixed", "rate_based"]),
    "entitlement_type": ("Something a plan or credit buys.", ["job_posting", "profile_download", "outreach_message", "gig_posting"]),
    "interview_mode": ("How an interview is held.", ["in_person", "video", "phone"]),
    "reaction_type": ("Reaction to a community post.", ["like", "insightful", "support"]),
    "gig_worker_list_type": ("A requester's list a gig worker can be on.", ["favourite", "blacklist"]),
    "earning_kind": ("Kind of gig earning figure.", ["estimated", "total", "projected"]),
    "billing_period": ("Length of a subscription period.", ["monthly", "quarterly", "annual"]),
    "answer_type": ("Expected answer format of a screening question.", ["short_text", "long_text", "yes_no", "number", "single_choice"]),
    "profile_visibility": ("Who may find a candidate profile.", ["visible_to_all_employers", "visible_on_application_only", "hidden"]),
    "alert_frequency": ("How often a job alert runs.", ["instant", "daily", "weekly"]),
    "employment_type": ("Employment arrangement.", ["full_time", "part_time", "contract", "internship", "apprenticeship", "gig"]),
    "work_type": ("Where the work is done.", ["onsite", "remote", "hybrid"]),
    "job_category": ("Job category in scope of the brief.", [
        "gig", "general_staffing", "professional_staffing", "permanent", "apprentice", "campus_and_fresher",
        "consultant_marketplace", "managed_remote_workforce"]),
    "integration_boundary": ("External system the platform exchanges data with.", [
        "payment_gateway", "identity_verification", "tax_verification", "fulfilment_system", "sms_provider",
        "email_provider", "whatsapp_provider", "legacy_hr_system", "analytics_export"]),
    "coordinate_source": ("Where a latitude and longitude came from.", ["census_dataset", "geocoder", "user_supplied"]),
    "erasure_trigger": ("What started an erasure.", ["user_request", "inactivity", "legal_order"]),
    "login_failure_reason": ("Why a login attempt failed.", [
        "bad_password", "unknown_identifier", "account_locked", "account_not_active", "device_limit_reached"]),
    "device_platform": ("Platform a device runs.", ["web", "android", "ios", "desktop"]),
    "candidate_activity_type": ("Kind of candidate activity event.", [
        "signed_in", "profile_updated", "resume_uploaded", "resume_downloaded", "job_viewed", "assessment_taken"]),
}

# name -> (definition, [(code, is_final)], [(from, to)])
STATEFUL = {
    "account_status": ("Lifecycle of a user account.",
        [("pending_verification", False), ("active", False), ("suspended", False), ("closed", True)],
        [("pending_verification", "active"), ("pending_verification", "closed"), ("active", "suspended"),
         ("active", "closed"), ("suspended", "active"), ("suspended", "closed")]),
    "verification_status": ("Verification state of an organisation.",
        [("pending", False), ("verified", False), ("rejected", False), ("suspended", False)],
        [("pending", "verified"), ("pending", "rejected"), ("rejected", "pending"), ("verified", "suspended"),
         ("suspended", "verified")]),
    "job_requirement_status": ("Lifecycle of a job requirement.",
        [("draft", False), ("published", False), ("paused", False), ("closed", True), ("filled", True), ("cancelled", True)],
        [("draft", "published"), ("draft", "cancelled"), ("published", "paused"), ("published", "closed"),
         ("published", "filled"), ("paused", "published"), ("paused", "closed")]),
    "application_status": ("Pipeline stage of a job application.",
        [("applied", False), ("shortlisted", False), ("interviewed", False), ("offered", False), ("joined", True),
         ("rejected", True), ("withdrawn", True)],
        [("applied", "shortlisted"), ("applied", "rejected"), ("applied", "withdrawn"),
         ("shortlisted", "interviewed"), ("shortlisted", "rejected"), ("shortlisted", "withdrawn"),
         ("interviewed", "offered"), ("interviewed", "rejected"), ("interviewed", "withdrawn"),
         ("offered", "joined"), ("offered", "rejected"), ("offered", "withdrawn")]),
    "offer_status": ("Lifecycle of a job offer.",
        [("extended", False), ("accepted", True), ("declined", True), ("withdrawn", True), ("expired", True)],
        [("extended", "accepted"), ("extended", "declined"), ("extended", "withdrawn"), ("extended", "expired")]),
    "consultant_request_status": ("Lifecycle of a consultant's request to source for a requirement.",
        [("requested", False), ("accepted", False), ("declined", True), ("expired", True), ("withdrawn", True), ("revoked", True)],
        [("requested", "accepted"), ("requested", "declined"), ("requested", "expired"), ("requested", "withdrawn"),
         ("accepted", "revoked")]),
    "outreach_recipient_status": ("Delivery state of one outreach message.",
        [("queued", False), ("sent", False), ("delivered", True), ("skipped_no_credit", True), ("skipped_blocked", True), ("failed", True)],
        [("queued", "sent"), ("queued", "skipped_no_credit"), ("queued", "skipped_blocked"), ("queued", "failed"),
         ("sent", "delivered"), ("sent", "failed")]),
    "gig_request_status": ("Lifecycle of a gig request.",
        [("draft", False), ("published", False), ("filled", False), ("completed", True), ("cancelled", True), ("expired", True)],
        [("draft", "published"), ("draft", "cancelled"), ("published", "filled"), ("published", "cancelled"),
         ("published", "expired"), ("filled", "completed"), ("filled", "cancelled"), ("filled", "published")]),
    "gig_application_status": ("Lifecycle of a gig worker's application.",
        [("applied", False), ("accepted", True), ("rejected", True), ("withdrawn", True)],
        [("applied", "accepted"), ("applied", "rejected"), ("applied", "withdrawn")]),
    "gig_assignment_status": ("Lifecycle of an accepted gig assignment.",
        [("assigned", False), ("handed_off", False), ("in_progress", False), ("completed", True), ("cancelled", True),
         ("cancelled_external", True)],
        [("assigned", "handed_off"), ("assigned", "cancelled"), ("handed_off", "in_progress"),
         ("handed_off", "cancelled_external"), ("in_progress", "completed"), ("in_progress", "cancelled_external")]),
    "licence_status": ("Lifecycle of a licence.",
        [("active", False), ("suspended", False), ("expired", True)],
        [("active", "suspended"), ("active", "expired"), ("suspended", "active"), ("suspended", "expired")]),
    "subscription_status": ("Lifecycle of a subscription.",
        [("trial", False), ("active", False), ("past_due", False), ("cancelled", True), ("expired", True)],
        [("trial", "active"), ("trial", "cancelled"), ("trial", "expired"), ("active", "past_due"), ("active", "cancelled"),
         ("active", "expired"), ("past_due", "active"), ("past_due", "cancelled"), ("past_due", "expired")]),
    "payment_order_status": ("Lifecycle of a payment order.",
        [("created", False), ("pending", False), ("succeeded", False), ("failed", True), ("expired", True),
         ("partially_refunded", False), ("refunded", True)],
        [("created", "pending"), ("created", "expired"), ("pending", "succeeded"), ("pending", "failed"),
         ("pending", "expired"), ("succeeded", "partially_refunded"), ("succeeded", "refunded"),
         ("partially_refunded", "refunded")]),
    "refund_status": ("Lifecycle of a refund.",
        [("requested", False), ("succeeded", True), ("failed", True)],
        [("requested", "succeeded"), ("requested", "failed")]),
    "delivery_status": ("Delivery state of a notification on one channel.",
        [("queued", False), ("sent", False), ("delivered", True), ("skipped", True), ("bounced", True), ("failed", True)],
        [("queued", "sent"), ("queued", "skipped"), ("queued", "failed"), ("sent", "delivered"), ("sent", "bounced"),
         ("sent", "failed")]),
    "ticket_status": ("Lifecycle of a support ticket.",
        [("open", False), ("in_progress", False), ("resolved", False), ("closed", True)],
        [("open", "in_progress"), ("open", "closed"), ("in_progress", "resolved"), ("in_progress", "open"),
         ("resolved", "closed"), ("resolved", "open")]),
    "erasure_status": ("Lifecycle of an erasure request.",
        [("requested", False), ("on_hold", False), ("in_progress", False), ("completed", True), ("rejected", True)],
        [("requested", "in_progress"), ("requested", "on_hold"), ("requested", "rejected"), ("on_hold", "in_progress"),
         ("on_hold", "rejected"), ("in_progress", "completed")]),
    "referral_status": ("Progress of a referral.",
        [("invited", False), ("registered", False), ("applied", False), ("joined", True), ("expired", True)],
        [("invited", "registered"), ("invited", "expired"), ("registered", "applied"), ("registered", "expired"),
         ("applied", "joined"), ("applied", "expired")]),
}

# Hindi and Tamil labels for a few lookups, to show the per-language fallback (others fall back to English).
TRANSLATIONS = {
    ("application_status", "applied"): {"hi": "आवेदन किया", "ta": "விண்ணப்பிக்கப்பட்டது"},
    ("application_status", "shortlisted"): {"hi": "शॉर्टलिस्ट", "ta": "தேர்வுப்பட்டியலில்"},
    ("application_status", "interviewed"): {"hi": "साक्षात्कार हुआ", "ta": "நேர்காணல் முடிந்தது"},
    ("application_status", "offered"): {"hi": "प्रस्ताव दिया गया", "ta": "வேலை வாய்ப்பு வழங்கப்பட்டது"},
    ("application_status", "joined"): {"hi": "कार्यभार ग्रहण किया", "ta": "பணியில் சேர்ந்தார்"},
    ("application_status", "rejected"): {"hi": "अस्वीकृत", "ta": "நிராகரிக்கப்பட்டது"},
    ("application_status", "withdrawn"): {"hi": "वापस लिया गया", "ta": "திரும்பப் பெறப்பட்டது"},
    ("work_type", "onsite"): {"hi": "कार्यालय में", "ta": "அலுவலகத்தில்"},
    ("work_type", "remote"): {"hi": "दूरस्थ", "ta": "தொலைவிலிருந்து"},
    ("work_type", "hybrid"): {"hi": "हाइब्रिड", "ta": "கலப்பு"},
}

AUDIT_COLS = """  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),"""


def label(code: str) -> str:
    return code.replace("_", " ").capitalize()


def lookup_ddl(name: str, definition: str, stateful: bool) -> str:
    final_col = "  is_final boolean NOT NULL DEFAULT false,\n" if stateful else ""
    ddl = f"""CREATE TABLE {name} (
  id bigint GENERATED ALWAYS AS IDENTITY,
  code varchar(40) NOT NULL,
  label_key_id bigint NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
{final_col}{AUDIT_COLS}
  CONSTRAINT pk_{name} PRIMARY KEY (id),
  CONSTRAINT uq_{name}_code UNIQUE (code),
  CONSTRAINT fk_{name}_label_key_id FOREIGN KEY (label_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_{name}_code CHECK (code ~ '^[a-z][a-z0-9_]*$')
);
COMMENT ON TABLE {name} IS '{definition.replace("'", "''")} Lookup (rule group 3); display names come from ui_text_translation. {{module:M01}}';
"""
    if stateful:
        t = f"{name}_transition"
        ddl += f"""
CREATE TABLE {t} (
  id bigint GENERATED ALWAYS AS IDENTITY,
  from_status_id bigint NOT NULL,
  to_status_id bigint NOT NULL,
{AUDIT_COLS}
  CONSTRAINT pk_{t} PRIMARY KEY (id),
  CONSTRAINT uq_{t}_from_to UNIQUE (from_status_id, to_status_id),
  CONSTRAINT fk_{t}_from_status_id FOREIGN KEY (from_status_id) REFERENCES {name} (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_{t}_to_status_id FOREIGN KEY (to_status_id) REFERENCES {name} (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_{t}_not_self CHECK (from_status_id <> to_status_id)
);
COMMENT ON TABLE {t} IS 'Allowed moves between {name} values (state machine, step 8). A status change not listed here is refused by trigger trg_check_transition. {{module:M01}}';
"""
    return ddl


def q(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def main() -> None:
    ddl = ["-- GENERATED by db/tools/build_lookups.py. Do not edit by hand.\n"]
    seed = ["-- GENERATED by db/tools/build_lookups.py. Do not edit by hand.\n"]
    for name, (definition, codes) in SIMPLE.items():
        ddl.append(lookup_ddl(name, definition, False))
        for i, code in enumerate(codes, 1):
            key = f"lookup.{name}.{code}"
            seed.append(f"SELECT seed_lookup({q(name)}, {q(code)}, {q(label(code))}, {i * 10}, NULL);")
            for lang, text in TRANSLATIONS.get((name, code), {}).items():
                seed.append(f"SELECT seed_translation({q(key)}, {q(lang)}, {q(text)});")
    for name, (definition, states, moves) in STATEFUL.items():
        ddl.append(lookup_ddl(name, definition, True))
        for i, (code, final) in enumerate(states, 1):
            key = f"lookup.{name}.{code}"
            seed.append(f"SELECT seed_lookup({q(name)}, {q(code)}, {q(label(code))}, {i * 10}, {str(final).lower()});")
            for lang, text in TRANSLATIONS.get((name, code), {}).items():
                seed.append(f"SELECT seed_translation({q(key)}, {q(lang)}, {q(text)});")
        for a, b in moves:
            seed.append(f"SELECT seed_transition({q(name)}, {q(a)}, {q(b)});")
    (ROOT / "schema" / "02_lookups.sql").write_text("\n".join(ddl), encoding="utf-8")
    (ROOT / "seed" / "01_lookup_data.sql").write_text("\n".join(seed) + "\n", encoding="utf-8")
    n_states = len(STATEFUL)
    print(f"{len(SIMPLE)} simple lookups, {n_states} status lookups with transition tables, "
          f"{sum(len(m) for _, _, m in STATEFUL.values())} allowed transitions")


if __name__ == "__main__":
    main()
