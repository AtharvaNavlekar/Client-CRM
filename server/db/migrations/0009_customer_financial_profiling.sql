ALTER TABLE "leads" ADD CONSTRAINT "leads_tenant_id_id_unique" UNIQUE("tenant_id","id");
--> statement-breakpoint
ALTER TABLE "loan_product_policy_revisions" ADD CONSTRAINT "lp_revisions_tenant_product_id_unique" UNIQUE("tenant_id","product_id","id");
--> statement-breakpoint
CREATE TABLE "customer_financial_profiles" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"lead_id" text NOT NULL,
	"customer_category" text NOT NULL,
	"residence_type" text DEFAULT 'other' NOT NULL,
	"city" text,
	"state" text,
	"postal_code" text,
	"age_years" integer,
	"dependents_count" integer,
	"banking_vintage_months" integer,
	"primary_bank_name" text,
	"credit_score_band" text DEFAULT 'unknown' NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"monthly_net_income_minor" bigint DEFAULT 0 NOT NULL,
	"monthly_existing_obligations_minor" bigint DEFAULT 0 NOT NULL,
	"profile_status" text DEFAULT 'draft' NOT NULL,
	"current_revision_number" integer DEFAULT 1 NOT NULL,
	"current_revision_id" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL,
	"created_by" text NOT NULL,
	"updated_by" text NOT NULL,
	CONSTRAINT "cfp_tenant_id_id_unique" UNIQUE("tenant_id","id"),
	CONSTRAINT "cfp_tenant_id_lead_unique" UNIQUE("tenant_id","id","lead_id"),
	CONSTRAINT "cfp_tenant_lead_unique" UNIQUE("tenant_id","lead_id"),
	CONSTRAINT "cfp_customer_category_check" CHECK ("customer_financial_profiles"."customer_category" IN ('salaried','self_employed_professional','self_employed_business','corporate','partnership','nri','other')),
	CONSTRAINT "cfp_residence_type_check" CHECK ("customer_financial_profiles"."residence_type" IN ('owned_self','owned_family','rented','company_provided','other')),
	CONSTRAINT "cfp_credit_score_band_check" CHECK ("customer_financial_profiles"."credit_score_band" IN ('unknown','below_600','600_649','650_699','700_749','750_plus')),
	CONSTRAINT "cfp_profile_status_check" CHECK ("customer_financial_profiles"."profile_status" IN ('draft','active','archived')),
	CONSTRAINT "cfp_currency_check" CHECK ("customer_financial_profiles"."currency" IN ('INR','USD','AED','GBP','EUR','SGD')),
	CONSTRAINT "cfp_age_check" CHECK ("customer_financial_profiles"."age_years" IS NULL OR ("customer_financial_profiles"."age_years" >= 18 AND "customer_financial_profiles"."age_years" <= 100)),
	CONSTRAINT "cfp_dependents_check" CHECK ("customer_financial_profiles"."dependents_count" IS NULL OR ("customer_financial_profiles"."dependents_count" >= 0 AND "customer_financial_profiles"."dependents_count" <= 20)),
	CONSTRAINT "cfp_banking_vintage_check" CHECK ("customer_financial_profiles"."banking_vintage_months" IS NULL OR ("customer_financial_profiles"."banking_vintage_months" >= 0 AND "customer_financial_profiles"."banking_vintage_months" <= 720)),
	CONSTRAINT "cfp_money_bounds_check" CHECK ("customer_financial_profiles"."monthly_net_income_minor" >= 0 AND "customer_financial_profiles"."monthly_existing_obligations_minor" >= 0),
	CONSTRAINT "cfp_revision_version_check" CHECK ("customer_financial_profiles"."current_revision_number" >= 1 AND "customer_financial_profiles"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "customer_loan_enquiries" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"lead_id" text NOT NULL,
	"financial_profile_id" text NOT NULL,
	"loan_product_id" text NOT NULL,
	"policy_revision_id" text NOT NULL,
	"enquiry_code" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"requested_amount_minor" bigint NOT NULL,
	"requested_tenure_months" integer NOT NULL,
	"down_payment_minor" bigint,
	"purpose_notes" text DEFAULT '' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL,
	"created_by" text NOT NULL,
	"updated_by" text NOT NULL,
	CONSTRAINT "cle_tenant_id_id_unique" UNIQUE("tenant_id","id"),
	CONSTRAINT "cle_tenant_profile_id_unique" UNIQUE("tenant_id","financial_profile_id","id"),
	CONSTRAINT "cle_tenant_code_unique" UNIQUE("tenant_id","enquiry_code"),
	CONSTRAINT "cle_status_check" CHECK ("customer_loan_enquiries"."status" IN ('draft','profiling','submitted_for_review','withdrawn','closed')),
	CONSTRAINT "cle_currency_check" CHECK ("customer_loan_enquiries"."currency" IN ('INR','USD','AED','GBP','EUR','SGD')),
	CONSTRAINT "cle_amount_bounds_check" CHECK ("customer_loan_enquiries"."requested_amount_minor" > 0 AND ("customer_loan_enquiries"."down_payment_minor" IS NULL OR "customer_loan_enquiries"."down_payment_minor" >= 0)),
	CONSTRAINT "cle_tenure_bounds_check" CHECK ("customer_loan_enquiries"."requested_tenure_months" >= 1 AND "customer_loan_enquiries"."requested_tenure_months" <= 600),
	CONSTRAINT "cle_version_check" CHECK ("customer_loan_enquiries"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "customer_income_employment" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"financial_profile_id" text NOT NULL,
	"employment_type" text NOT NULL,
	"employer_or_business_name" text NOT NULL,
	"industry_sector" text,
	"designation_or_role" text,
	"current_tenure_months" integer,
	"total_experience_months" integer,
	"currency" text DEFAULT 'INR' NOT NULL,
	"gross_monthly_income_minor" bigint NOT NULL,
	"net_monthly_income_minor" bigint NOT NULL,
	"annual_turnover_minor" bigint,
	"income_proof_availability" text DEFAULT 'not_declared' NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL,
	CONSTRAINT "cie_tenant_id_id_unique" UNIQUE("tenant_id","id"),
	CONSTRAINT "cie_employment_type_check" CHECK ("customer_income_employment"."employment_type" IN ('salaried','self_employed_professional','self_employed_business','corporate','partnership','pension','rental','other')),
	CONSTRAINT "cie_proof_availability_check" CHECK ("customer_income_employment"."income_proof_availability" IN ('not_declared','salary_slip_available','itr_available','bank_statement_available','audited_financials_available','other_available')),
	CONSTRAINT "cie_currency_check" CHECK ("customer_income_employment"."currency" IN ('INR','USD','AED','GBP','EUR','SGD')),
	CONSTRAINT "cie_income_bounds_check" CHECK ("customer_income_employment"."gross_monthly_income_minor" >= 0 AND "customer_income_employment"."net_monthly_income_minor" >= 0 AND "customer_income_employment"."gross_monthly_income_minor" >= "customer_income_employment"."net_monthly_income_minor" AND ("customer_income_employment"."annual_turnover_minor" IS NULL OR "customer_income_employment"."annual_turnover_minor" >= 0)),
	CONSTRAINT "cie_tenure_bounds_check" CHECK (("customer_income_employment"."current_tenure_months" IS NULL OR ("customer_income_employment"."current_tenure_months" >= 0 AND "customer_income_employment"."current_tenure_months" <= 720)) AND ("customer_income_employment"."total_experience_months" IS NULL OR ("customer_income_employment"."total_experience_months" >= 0 AND "customer_income_employment"."total_experience_months" <= 720)))
);
--> statement-breakpoint
CREATE TABLE "customer_financial_obligations" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"financial_profile_id" text NOT NULL,
	"obligation_type" text NOT NULL,
	"lender_name" text,
	"currency" text DEFAULT 'INR' NOT NULL,
	"monthly_emi_minor" bigint NOT NULL,
	"outstanding_principal_minor" bigint,
	"remaining_tenure_months" integer,
	"to_be_foreclosed" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"notes" text,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL,
	CONSTRAINT "cfo_tenant_id_id_unique" UNIQUE("tenant_id","id"),
	CONSTRAINT "cfo_obligation_type_check" CHECK ("customer_financial_obligations"."obligation_type" IN ('home_loan','auto_loan','personal_loan','business_loan','credit_card','consumer_durable','education_loan','other')),
	CONSTRAINT "cfo_currency_check" CHECK ("customer_financial_obligations"."currency" IN ('INR','USD','AED','GBP','EUR','SGD')),
	CONSTRAINT "cfo_amount_bounds_check" CHECK ("customer_financial_obligations"."monthly_emi_minor" >= 0 AND ("customer_financial_obligations"."outstanding_principal_minor" IS NULL OR "customer_financial_obligations"."outstanding_principal_minor" >= 0)),
	CONSTRAINT "cfo_tenure_bounds_check" CHECK ("customer_financial_obligations"."remaining_tenure_months" IS NULL OR ("customer_financial_obligations"."remaining_tenure_months" >= 0 AND "customer_financial_obligations"."remaining_tenure_months" <= 600))
);
--> statement-breakpoint
CREATE TABLE "customer_vehicle_relationships" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"financial_profile_id" text NOT NULL,
	"enquiry_id" text,
	"relationship_type" text NOT NULL,
	"vehicle_condition" text NOT NULL,
	"make" text NOT NULL,
	"model" text NOT NULL,
	"variant" text,
	"manufacture_year" integer,
	"registration_state_code" text,
	"odometer_km" integer,
	"ownership_count" integer,
	"currency" text DEFAULT 'INR' NOT NULL,
	"ex_showroom_price_minor" bigint,
	"on_road_price_minor" bigint,
	"estimated_market_value_minor" bigint,
	"existing_hypothecation" boolean DEFAULT false NOT NULL,
	"existing_lender_name" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL,
	CONSTRAINT "cvr_tenant_id_id_unique" UNIQUE("tenant_id","id"),
	CONSTRAINT "cvr_relationship_type_check" CHECK ("customer_vehicle_relationships"."relationship_type" IN ('target_purchase','existing_owned','collateral','trade_in')),
	CONSTRAINT "cvr_vehicle_condition_check" CHECK ("customer_vehicle_relationships"."vehicle_condition" IN ('new','used')),
	CONSTRAINT "cvr_currency_check" CHECK ("customer_vehicle_relationships"."currency" IN ('INR','USD','AED','GBP','EUR','SGD')),
	CONSTRAINT "cvr_manufacture_year_check" CHECK ("customer_vehicle_relationships"."manufacture_year" IS NULL OR ("customer_vehicle_relationships"."manufacture_year" >= 1980 AND "customer_vehicle_relationships"."manufacture_year" <= 2100)),
	CONSTRAINT "cvr_odometer_check" CHECK ("customer_vehicle_relationships"."odometer_km" IS NULL OR ("customer_vehicle_relationships"."odometer_km" >= 0 AND "customer_vehicle_relationships"."odometer_km" <= 2000000)),
	CONSTRAINT "cvr_ownership_count_check" CHECK ("customer_vehicle_relationships"."ownership_count" IS NULL OR ("customer_vehicle_relationships"."ownership_count" >= 0 AND "customer_vehicle_relationships"."ownership_count" <= 20)),
	CONSTRAINT "cvr_price_bounds_check" CHECK (("customer_vehicle_relationships"."ex_showroom_price_minor" IS NULL OR "customer_vehicle_relationships"."ex_showroom_price_minor" >= 0) AND ("customer_vehicle_relationships"."on_road_price_minor" IS NULL OR "customer_vehicle_relationships"."on_road_price_minor" >= 0) AND ("customer_vehicle_relationships"."estimated_market_value_minor" IS NULL OR "customer_vehicle_relationships"."estimated_market_value_minor" >= 0))
);
--> statement-breakpoint
CREATE TABLE "customer_financial_profile_revisions" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"financial_profile_id" text NOT NULL,
	"lead_id" text NOT NULL,
	"revision_number" integer NOT NULL,
	"change_summary" text DEFAULT '' NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"monthly_net_income_minor" bigint NOT NULL,
	"monthly_existing_obligations_minor" bigint NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "cfp_revisions_tenant_id_id_unique" UNIQUE("tenant_id","id"),
	CONSTRAINT "cfp_revisions_profile_rev_unique" UNIQUE("tenant_id","financial_profile_id","revision_number"),
	CONSTRAINT "cfp_revisions_currency_check" CHECK ("customer_financial_profile_revisions"."currency" IN ('INR','USD','AED','GBP','EUR','SGD')),
	CONSTRAINT "cfp_revisions_money_bounds_check" CHECK ("customer_financial_profile_revisions"."monthly_net_income_minor" >= 0 AND "customer_financial_profile_revisions"."monthly_existing_obligations_minor" >= 0),
	CONSTRAINT "cfp_revisions_number_check" CHECK ("customer_financial_profile_revisions"."revision_number" >= 1)
);
--> statement-breakpoint
ALTER TABLE "customer_financial_profiles" ADD CONSTRAINT "cfp_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_financial_profiles" ADD CONSTRAINT "cfp_tenant_lead_fk" FOREIGN KEY ("tenant_id","lead_id") REFERENCES "public"."leads"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_financial_profiles" ADD CONSTRAINT "cfp_tenant_created_by_fk" FOREIGN KEY ("tenant_id","created_by") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_financial_profiles" ADD CONSTRAINT "cfp_tenant_updated_by_fk" FOREIGN KEY ("tenant_id","updated_by") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_loan_enquiries" ADD CONSTRAINT "cle_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_loan_enquiries" ADD CONSTRAINT "cle_tenant_lead_fk" FOREIGN KEY ("tenant_id","lead_id") REFERENCES "public"."leads"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_loan_enquiries" ADD CONSTRAINT "cle_tenant_profile_lead_fk" FOREIGN KEY ("tenant_id","financial_profile_id","lead_id") REFERENCES "public"."customer_financial_profiles"("tenant_id","id","lead_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_loan_enquiries" ADD CONSTRAINT "cle_tenant_product_fk" FOREIGN KEY ("tenant_id","loan_product_id") REFERENCES "public"."loan_products"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_loan_enquiries" ADD CONSTRAINT "cle_tenant_product_revision_fk" FOREIGN KEY ("tenant_id","loan_product_id","policy_revision_id") REFERENCES "public"."loan_product_policy_revisions"("tenant_id","product_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_loan_enquiries" ADD CONSTRAINT "cle_tenant_created_by_fk" FOREIGN KEY ("tenant_id","created_by") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_loan_enquiries" ADD CONSTRAINT "cle_tenant_updated_by_fk" FOREIGN KEY ("tenant_id","updated_by") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_income_employment" ADD CONSTRAINT "cie_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_income_employment" ADD CONSTRAINT "cie_tenant_profile_fk" FOREIGN KEY ("tenant_id","financial_profile_id") REFERENCES "public"."customer_financial_profiles"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_financial_obligations" ADD CONSTRAINT "cfo_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_financial_obligations" ADD CONSTRAINT "cfo_tenant_profile_fk" FOREIGN KEY ("tenant_id","financial_profile_id") REFERENCES "public"."customer_financial_profiles"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_vehicle_relationships" ADD CONSTRAINT "cvr_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_vehicle_relationships" ADD CONSTRAINT "cvr_tenant_profile_fk" FOREIGN KEY ("tenant_id","financial_profile_id") REFERENCES "public"."customer_financial_profiles"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_vehicle_relationships" ADD CONSTRAINT "cvr_tenant_profile_enquiry_fk" FOREIGN KEY ("tenant_id","financial_profile_id","enquiry_id") REFERENCES "public"."customer_loan_enquiries"("tenant_id","financial_profile_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_financial_profile_revisions" ADD CONSTRAINT "cfp_revisions_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_financial_profile_revisions" ADD CONSTRAINT "cfp_revisions_tenant_profile_lead_fk" FOREIGN KEY ("tenant_id","financial_profile_id","lead_id") REFERENCES "public"."customer_financial_profiles"("tenant_id","id","lead_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_financial_profile_revisions" ADD CONSTRAINT "cfp_revisions_tenant_created_by_fk" FOREIGN KEY ("tenant_id","created_by") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "idx_cfp_tenant_status_updated" ON "customer_financial_profiles" USING btree ("tenant_id","profile_status","updated_at");
--> statement-breakpoint
CREATE INDEX "idx_cle_tenant_profile_created" ON "customer_loan_enquiries" USING btree ("tenant_id","financial_profile_id","created_at");
--> statement-breakpoint
CREATE INDEX "idx_cle_tenant_lead" ON "customer_loan_enquiries" USING btree ("tenant_id","lead_id");
--> statement-breakpoint
CREATE INDEX "idx_cle_tenant_product_revision" ON "customer_loan_enquiries" USING btree ("tenant_id","loan_product_id","policy_revision_id");
--> statement-breakpoint
CREATE INDEX "idx_cle_tenant_status" ON "customer_loan_enquiries" USING btree ("tenant_id","status");
--> statement-breakpoint
CREATE INDEX "idx_cie_tenant_profile_active" ON "customer_income_employment" USING btree ("tenant_id","financial_profile_id","active");
--> statement-breakpoint
CREATE INDEX "idx_cfo_tenant_profile_active" ON "customer_financial_obligations" USING btree ("tenant_id","financial_profile_id","active");
--> statement-breakpoint
CREATE INDEX "idx_cvr_tenant_profile_active" ON "customer_vehicle_relationships" USING btree ("tenant_id","financial_profile_id","active");
--> statement-breakpoint
CREATE INDEX "idx_cvr_tenant_enquiry" ON "customer_vehicle_relationships" USING btree ("tenant_id","enquiry_id");
--> statement-breakpoint
CREATE INDEX "idx_cfp_revisions_profile" ON "customer_financial_profile_revisions" USING btree ("tenant_id","financial_profile_id","revision_number");
--> statement-breakpoint
REVOKE ALL ON "customer_financial_profiles", "customer_loan_enquiries", "customer_income_employment", "customer_financial_obligations", "customer_vehicle_relationships", "customer_financial_profile_revisions" FROM PUBLIC, dialpulse_control_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "customer_financial_profiles", "customer_loan_enquiries", "customer_income_employment", "customer_financial_obligations", "customer_vehicle_relationships" TO dialpulse_tenant_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT ON "customer_financial_profile_revisions" TO dialpulse_tenant_runtime;
--> statement-breakpoint
ALTER TABLE "customer_financial_profiles" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "dialpulse_tenant_scope" ON "customer_financial_profiles" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE "customer_loan_enquiries" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "dialpulse_tenant_scope" ON "customer_loan_enquiries" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE "customer_income_employment" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "dialpulse_tenant_scope" ON "customer_income_employment" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE "customer_financial_obligations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "dialpulse_tenant_scope" ON "customer_financial_obligations" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE "customer_vehicle_relationships" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "dialpulse_tenant_scope" ON "customer_vehicle_relationships" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE "customer_financial_profile_revisions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "dialpulse_tenant_scope" ON "customer_financial_profile_revisions" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
