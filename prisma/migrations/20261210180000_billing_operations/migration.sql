-- BM-02: who recorded a manual payment and who posted a ledger entry, with the reason.
ALTER TABLE "payment_order" ADD COLUMN "recorded_by_id" UUID;
ALTER TABLE "wallet_ledger_entry" ADD COLUMN "created_by_id" UUID,
ADD COLUMN "note" VARCHAR(300);

ALTER TABLE "wallet_ledger_entry" ADD CONSTRAINT "wallet_ledger_entry_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_order" ADD CONSTRAINT "payment_order_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- An administrator adjustment always says who made it and why.
ALTER TABLE "wallet_ledger_entry" ADD CONSTRAINT "wallet_ledger_adjustment_explained_chk"
  CHECK ("reason" <> 'admin_adjustment' OR ("note" IS NOT NULL AND "created_by_id" IS NOT NULL));

-- A payment recorded by hand always names the administrator who recorded it.
ALTER TABLE "payment_order" ADD CONSTRAINT "payment_order_manual_recorded_chk"
  CHECK ("provider" <> 'manual' OR "recorded_by_id" IS NOT NULL);
