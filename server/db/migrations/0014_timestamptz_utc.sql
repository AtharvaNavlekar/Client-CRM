-- Convert all naive timestamp without time zone columns to timestamptz,
-- interpreting previously stored naive timestamps as UTC regardless of host/DB TZ.
ALTER TABLE "sessions"
  ALTER COLUMN "created_at" TYPE timestamp with time zone USING ("created_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "expires_at" TYPE timestamp with time zone USING ("expires_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "last_used_at" TYPE timestamp with time zone USING ("last_used_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "mfa_verified_at" TYPE timestamp with time zone USING ("mfa_verified_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "revoked_at" TYPE timestamp with time zone USING ("revoked_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "tenants"
  ALTER COLUMN "created_at" TYPE timestamp with time zone USING ("created_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "updated_at" TYPE timestamp with time zone USING ("updated_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "suspended_at" TYPE timestamp with time zone USING ("suspended_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "mfa_factors"
  ALTER COLUMN "enabled_at" TYPE timestamp with time zone USING ("enabled_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "pending_expires_at" TYPE timestamp with time zone USING ("pending_expires_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "leads"
  ALTER COLUMN "created_date" TYPE timestamp with time zone USING ("created_date" AT TIME ZONE 'UTC'),
  ALTER COLUMN "last_contact_date" TYPE timestamp with time zone USING ("last_contact_date" AT TIME ZONE 'UTC'),
  ALTER COLUMN "callback_reminder" TYPE timestamp with time zone USING ("callback_reminder" AT TIME ZONE 'UTC'),
  ALTER COLUMN "updated_at" TYPE timestamp with time zone USING ("updated_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "calls"
  ALTER COLUMN "timestamp" TYPE timestamp with time zone USING ("timestamp" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "messages"
  ALTER COLUMN "timestamp" TYPE timestamp with time zone USING ("timestamp" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "tickets"
  ALTER COLUMN "created_date" TYPE timestamp with time zone USING ("created_date" AT TIME ZONE 'UTC'),
  ALTER COLUMN "sla_due_time" TYPE timestamp with time zone USING ("sla_due_time" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "ticket_replies"
  ALTER COLUMN "timestamp" TYPE timestamp with time zone USING ("timestamp" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "audit_logs"
  ALTER COLUMN "occurred_at" TYPE timestamp with time zone USING ("occurred_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "impersonation_sessions"
  ALTER COLUMN "started_at" TYPE timestamp with time zone USING ("started_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "expires_at" TYPE timestamp with time zone USING ("expires_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "ended_at" TYPE timestamp with time zone USING ("ended_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "security_alerts"
  ALTER COLUMN "timestamp" TYPE timestamp with time zone USING ("timestamp" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "billing_records"
  ALTER COLUMN "due_date" TYPE timestamp with time zone USING ("due_date" AT TIME ZONE 'UTC'),
  ALTER COLUMN "paid_at" TYPE timestamp with time zone USING ("paid_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "compliance_rules"
  ALTER COLUMN "updated_at" TYPE timestamp with time zone USING ("updated_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "jobs"
  ALTER COLUMN "created_at" TYPE timestamp with time zone USING ("created_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "started_at" TYPE timestamp with time zone USING ("started_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "completed_at" TYPE timestamp with time zone USING ("completed_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "failed_at" TYPE timestamp with time zone USING ("failed_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "ai_usage"
  ALTER COLUMN "occurred_at" TYPE timestamp with time zone USING ("occurred_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "request_receipts"
  ALTER COLUMN "expires_at" TYPE timestamp with time zone USING ("expires_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "loan_products"
  ALTER COLUMN "created_at" TYPE timestamp with time zone USING ("created_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "updated_at" TYPE timestamp with time zone USING ("updated_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "loan_product_policy_revisions"
  ALTER COLUMN "created_at" TYPE timestamp with time zone USING ("created_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "loan_product_eligibility_rules"
  ALTER COLUMN "created_at" TYPE timestamp with time zone USING ("created_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "updated_at" TYPE timestamp with time zone USING ("updated_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "loan_product_document_requirements"
  ALTER COLUMN "created_at" TYPE timestamp with time zone USING ("created_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "updated_at" TYPE timestamp with time zone USING ("updated_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "loan_product_workflow_stages"
  ALTER COLUMN "created_at" TYPE timestamp with time zone USING ("created_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "updated_at" TYPE timestamp with time zone USING ("updated_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "customer_financial_profiles"
  ALTER COLUMN "created_at" TYPE timestamp with time zone USING ("created_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "updated_at" TYPE timestamp with time zone USING ("updated_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "customer_loan_enquiries"
  ALTER COLUMN "created_at" TYPE timestamp with time zone USING ("created_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "updated_at" TYPE timestamp with time zone USING ("updated_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "customer_income_employment"
  ALTER COLUMN "created_at" TYPE timestamp with time zone USING ("created_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "updated_at" TYPE timestamp with time zone USING ("updated_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "customer_financial_obligations"
  ALTER COLUMN "created_at" TYPE timestamp with time zone USING ("created_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "updated_at" TYPE timestamp with time zone USING ("updated_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "customer_vehicle_relationships"
  ALTER COLUMN "created_at" TYPE timestamp with time zone USING ("created_at" AT TIME ZONE 'UTC'),
  ALTER COLUMN "updated_at" TYPE timestamp with time zone USING ("updated_at" AT TIME ZONE 'UTC');
--> statement-breakpoint
ALTER TABLE "customer_financial_profile_revisions"
  ALTER COLUMN "created_at" TYPE timestamp with time zone USING ("created_at" AT TIME ZONE 'UTC');
