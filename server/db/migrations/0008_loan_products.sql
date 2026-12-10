CREATE TABLE "loan_products" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'inactive' NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"min_amount_minor" bigint NOT NULL,
	"max_amount_minor" bigint NOT NULL,
	"min_tenure_months" integer NOT NULL,
	"max_tenure_months" integer NOT NULL,
	"interest_rate_type" text DEFAULT 'unconfigured' NOT NULL,
	"applicable_customer_categories" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"current_revision_number" integer DEFAULT 1 NOT NULL,
	"current_revision_id" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL,
	"created_by" text NOT NULL,
	"updated_by" text NOT NULL,
	CONSTRAINT "loan_products_tenant_id_id_unique" UNIQUE("tenant_id","id"),
	CONSTRAINT "loan_products_tenant_code_unique" UNIQUE("tenant_id","code"),
	CONSTRAINT "loan_products_category_check" CHECK ("loan_products"."category" IN ('personal_loan','business_loan','car_personal_loan','car_loan','used_car_loan','car_loan_top_up','loan_against_car','custom_loan_product')),
	CONSTRAINT "loan_products_status_check" CHECK ("loan_products"."status" IN ('active','inactive')),
	CONSTRAINT "loan_products_amount_bounds_check" CHECK ("loan_products"."min_amount_minor" >= 0 AND "loan_products"."max_amount_minor" >= "loan_products"."min_amount_minor"),
	CONSTRAINT "loan_products_tenure_bounds_check" CHECK ("loan_products"."min_tenure_months" >= 1 AND "loan_products"."max_tenure_months" >= "loan_products"."min_tenure_months" AND "loan_products"."max_tenure_months" <= 600),
	CONSTRAINT "loan_products_rate_type_check" CHECK ("loan_products"."interest_rate_type" IN ('unconfigured','fixed','reducing_balance','floating','flat','hybrid')),
	CONSTRAINT "loan_products_revision_check" CHECK ("loan_products"."current_revision_number" >= 1 AND "loan_products"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "loan_product_policy_revisions" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"product_id" text NOT NULL,
	"revision_number" integer NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"change_summary" text DEFAULT '' NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"min_amount_minor" bigint NOT NULL,
	"max_amount_minor" bigint NOT NULL,
	"min_tenure_months" integer NOT NULL,
	"max_tenure_months" integer NOT NULL,
	"interest_rate_type" text DEFAULT 'unconfigured' NOT NULL,
	"applicable_customer_categories" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "lp_revisions_tenant_id_id_unique" UNIQUE("tenant_id","id"),
	CONSTRAINT "lp_revisions_product_rev_unique" UNIQUE("tenant_id","product_id","revision_number"),
	CONSTRAINT "lp_revisions_status_check" CHECK ("loan_product_policy_revisions"."status" IN ('active','superseded')),
	CONSTRAINT "lp_revisions_amount_bounds_check" CHECK ("loan_product_policy_revisions"."min_amount_minor" >= 0 AND "loan_product_policy_revisions"."max_amount_minor" >= "loan_product_policy_revisions"."min_amount_minor"),
	CONSTRAINT "lp_revisions_tenure_bounds_check" CHECK ("loan_product_policy_revisions"."min_tenure_months" >= 1 AND "loan_product_policy_revisions"."max_tenure_months" >= "loan_product_policy_revisions"."min_tenure_months" AND "loan_product_policy_revisions"."max_tenure_months" <= 600),
	CONSTRAINT "lp_revisions_number_check" CHECK ("loan_product_policy_revisions"."revision_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "loan_product_eligibility_rules" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"product_id" text NOT NULL,
	"revision_id" text NOT NULL,
	"rule_key" text NOT NULL,
	"label" text NOT NULL,
	"rule_type" text NOT NULL,
	"operator" text NOT NULL,
	"rule_value" jsonb,
	"unit" text,
	"is_mandatory" boolean DEFAULT true NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"notes" text,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL,
	CONSTRAINT "lp_eligibility_rev_rule_unique" UNIQUE("tenant_id","revision_id","rule_key"),
	CONSTRAINT "lp_eligibility_rule_type_check" CHECK ("loan_product_eligibility_rules"."rule_type" IN ('customer_category','income','age','employment','vehicle_age','credit_bureau','ltv','custom')),
	CONSTRAINT "lp_eligibility_operator_check" CHECK ("loan_product_eligibility_rules"."operator" IN ('eq','neq','gt','gte','lt','lte','in','between','boolean','manual_review'))
);
--> statement-breakpoint
CREATE TABLE "loan_product_document_requirements" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"product_id" text NOT NULL,
	"revision_id" text NOT NULL,
	"document_code" text NOT NULL,
	"document_name" text NOT NULL,
	"category" text NOT NULL,
	"mandatory" boolean DEFAULT true NOT NULL,
	"applicable_customer_categories" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"stage_key" text,
	"description" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL,
	CONSTRAINT "lp_documents_rev_code_unique" UNIQUE("tenant_id","revision_id","document_code"),
	CONSTRAINT "lp_documents_category_check" CHECK ("loan_product_document_requirements"."category" IN ('identity','address','income','banking','vehicle','business','collateral','other'))
);
--> statement-breakpoint
CREATE TABLE "loan_product_workflow_stages" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"product_id" text NOT NULL,
	"revision_id" text NOT NULL,
	"stage_key" text NOT NULL,
	"stage_name" text NOT NULL,
	"stage_order" integer NOT NULL,
	"stage_type" text NOT NULL,
	"owner_role" text NOT NULL,
	"sla_hours" integer,
	"requires_approval" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"description" text,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL,
	CONSTRAINT "lp_workflow_rev_stage_unique" UNIQUE("tenant_id","revision_id","stage_key"),
	CONSTRAINT "lp_workflow_stage_type_check" CHECK ("loan_product_workflow_stages"."stage_type" IN ('intake','profiling','document_collection','eligibility_check','login','sanction','disbursement','handover','custom')),
	CONSTRAINT "lp_workflow_owner_role_check" CHECK ("loan_product_workflow_stages"."owner_role" IN ('telecaller','tl','tl_head','owner','cto','it')),
	CONSTRAINT "lp_workflow_sla_check" CHECK ("loan_product_workflow_stages"."sla_hours" IS NULL OR ("loan_product_workflow_stages"."sla_hours" >= 1 AND "loan_product_workflow_stages"."sla_hours" <= 8760))
);
--> statement-breakpoint
ALTER TABLE "loan_products" ADD CONSTRAINT "loan_products_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "loan_products" ADD CONSTRAINT "loan_products_tenant_created_by_fk" FOREIGN KEY ("tenant_id","created_by") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "loan_products" ADD CONSTRAINT "loan_products_tenant_updated_by_fk" FOREIGN KEY ("tenant_id","updated_by") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "loan_product_policy_revisions" ADD CONSTRAINT "lp_revisions_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "loan_product_policy_revisions" ADD CONSTRAINT "lp_revisions_tenant_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "public"."loan_products"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "loan_product_policy_revisions" ADD CONSTRAINT "lp_revisions_tenant_created_by_fk" FOREIGN KEY ("tenant_id","created_by") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "loan_product_eligibility_rules" ADD CONSTRAINT "lp_eligibility_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "loan_product_eligibility_rules" ADD CONSTRAINT "lp_eligibility_tenant_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "public"."loan_products"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "loan_product_eligibility_rules" ADD CONSTRAINT "lp_eligibility_tenant_revision_fk" FOREIGN KEY ("tenant_id","revision_id") REFERENCES "public"."loan_product_policy_revisions"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "loan_product_document_requirements" ADD CONSTRAINT "lp_documents_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "loan_product_document_requirements" ADD CONSTRAINT "lp_documents_tenant_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "public"."loan_products"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "loan_product_document_requirements" ADD CONSTRAINT "lp_documents_tenant_revision_fk" FOREIGN KEY ("tenant_id","revision_id") REFERENCES "public"."loan_product_policy_revisions"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "loan_product_workflow_stages" ADD CONSTRAINT "lp_workflow_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "loan_product_workflow_stages" ADD CONSTRAINT "lp_workflow_tenant_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "public"."loan_products"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "loan_product_workflow_stages" ADD CONSTRAINT "lp_workflow_tenant_revision_fk" FOREIGN KEY ("tenant_id","revision_id") REFERENCES "public"."loan_product_policy_revisions"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "idx_loan_products_tenant_status" ON "loan_products" USING btree ("tenant_id","status");
--> statement-breakpoint
CREATE INDEX "idx_loan_products_tenant_category" ON "loan_products" USING btree ("tenant_id","category");
--> statement-breakpoint
CREATE INDEX "idx_lp_revisions_product" ON "loan_product_policy_revisions" USING btree ("tenant_id","product_id","revision_number");
--> statement-breakpoint
CREATE INDEX "idx_lp_eligibility_revision" ON "loan_product_eligibility_rules" USING btree ("tenant_id","revision_id","sort_order");
--> statement-breakpoint
CREATE INDEX "idx_lp_documents_revision" ON "loan_product_document_requirements" USING btree ("tenant_id","revision_id","sort_order");
--> statement-breakpoint
CREATE INDEX "idx_lp_workflow_revision" ON "loan_product_workflow_stages" USING btree ("tenant_id","revision_id","stage_order");
--> statement-breakpoint
REVOKE ALL ON "loan_products", "loan_product_policy_revisions", "loan_product_eligibility_rules", "loan_product_document_requirements", "loan_product_workflow_stages" FROM PUBLIC, dialpulse_control_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "loan_products", "loan_product_policy_revisions" TO dialpulse_tenant_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT ON "loan_product_eligibility_rules", "loan_product_document_requirements", "loan_product_workflow_stages" TO dialpulse_tenant_runtime;
--> statement-breakpoint
ALTER TABLE "loan_products" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "dialpulse_tenant_scope" ON "loan_products" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE "loan_product_policy_revisions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "dialpulse_tenant_scope" ON "loan_product_policy_revisions" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE "loan_product_eligibility_rules" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "dialpulse_tenant_scope" ON "loan_product_eligibility_rules" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE "loan_product_document_requirements" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "dialpulse_tenant_scope" ON "loan_product_document_requirements" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE "loan_product_workflow_stages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "dialpulse_tenant_scope" ON "loan_product_workflow_stages" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));