ALTER TABLE "sessions" ADD COLUMN "mfa_setup_only" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "mfa_factors" ADD COLUMN "pending_encrypted_secret" text;
--> statement-breakpoint
ALTER TABLE "mfa_factors" ADD COLUMN "pending_session_id" text;
--> statement-breakpoint
ALTER TABLE "mfa_factors" ADD COLUMN "recovery_hashes" jsonb DEFAULT '[]'::jsonb NOT NULL;
