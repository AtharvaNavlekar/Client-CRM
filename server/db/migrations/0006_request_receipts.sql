CREATE TABLE "request_receipts" (
"id" text PRIMARY KEY NOT NULL, "tenant_id" text NOT NULL, "actor_id" text NOT NULL,
"request_hash" text NOT NULL, "response" jsonb NOT NULL, "status_code" integer NOT NULL,
"expires_at" timestamp NOT NULL,
CONSTRAINT "request_receipts_tenant_actor_fk" FOREIGN KEY ("tenant_id","actor_id") REFERENCES "users"("tenant_id","id")
);
--> statement-breakpoint
CREATE INDEX "request_receipts_expiry_idx" ON "request_receipts" ("tenant_id","actor_id","expires_at");
--> statement-breakpoint
ALTER TABLE "request_receipts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "dialpulse_receipt_actor_scope" ON "request_receipts" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '') AND actor_id = NULLIF(current_setting('dialpulse.actor_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '') AND actor_id = NULLIF(current_setting('dialpulse.actor_id', true), ''));
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "request_receipts" TO dialpulse_tenant_runtime;
