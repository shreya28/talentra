ALTER TABLE "organisation" ADD COLUMN     "verification_decided_at" TIMESTAMPTZ(6),
ADD COLUMN     "verification_decided_by_id" UUID,
ADD COLUMN     "verification_note" VARCHAR(500);

CREATE TABLE "organisation_invitation" (
    "id" UUID NOT NULL,
    "organisation_id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "member_role" "member_role" NOT NULL,
    "title" VARCHAR(120),
    "token_hash" CHAR(64) NOT NULL,
    "invited_by_id" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "accepted_at" TIMESTAMPTZ(6),
    "accepted_user_id" UUID,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organisation_invitation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "organisation_invitation_token_hash_key" ON "organisation_invitation"("token_hash");

CREATE INDEX "organisation_invitation_organisation_id_created_at_idx" ON "organisation_invitation"("organisation_id", "created_at");

CREATE INDEX "organisation_invitation_email_idx" ON "organisation_invitation"("email");

ALTER TABLE "organisation" ADD CONSTRAINT "organisation_verification_decided_by_id_fkey" FOREIGN KEY ("verification_decided_by_id") REFERENCES "user_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "organisation_invitation" ADD CONSTRAINT "organisation_invitation_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "organisation_invitation" ADD CONSTRAINT "organisation_invitation_invited_by_id_fkey" FOREIGN KEY ("invited_by_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "organisation_invitation" ADD CONSTRAINT "organisation_invitation_accepted_user_id_fkey" FOREIGN KEY ("accepted_user_id") REFERENCES "user_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- An organisation may hold at most one open invitation per email address.
CREATE UNIQUE INDEX "organisation_invitation_open_email_key" ON "organisation_invitation"("organisation_id", lower("email"))
  WHERE "accepted_at" IS NULL AND "revoked_at" IS NULL;

ALTER TABLE "organisation_invitation"
  ADD CONSTRAINT "organisation_invitation_expiry_after_creation" CHECK ("expires_at" > "created_at"),
  ADD CONSTRAINT "organisation_invitation_single_outcome" CHECK ("accepted_at" IS NULL OR "revoked_at" IS NULL),
  ADD CONSTRAINT "organisation_invitation_acceptor_recorded" CHECK (("accepted_at" IS NULL) = ("accepted_user_id" IS NULL));

-- A verification decision records who decided and when, together.
ALTER TABLE "organisation"
  ADD CONSTRAINT "organisation_verification_decision_complete"
  CHECK (("verification_decided_at" IS NULL) = ("verification_decided_by_id" IS NULL));
