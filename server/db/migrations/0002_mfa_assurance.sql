ALTER TABLE "sessions" ADD COLUMN "mfa_verified_at" timestamp;
--> statement-breakpoint
CREATE TABLE "mfa_factors" (
  "user_id" text PRIMARY KEY NOT NULL,
  "encrypted_secret" text NOT NULL,
  "enabled_at" timestamp,
  "pending_expires_at" timestamp NOT NULL,
  "last_counter" integer DEFAULT -1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mfa_factors" ADD CONSTRAINT "mfa_factors_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
