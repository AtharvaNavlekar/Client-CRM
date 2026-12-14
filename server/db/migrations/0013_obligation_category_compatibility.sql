-- DP-CRM-002-B04-H01: Deterministically backfill historical obligation_category and is_secured
-- for pre-0013 rows whose obligation_category was defaulted to 'other_declared' by migration 0012.
UPDATE "customer_financial_obligations"
SET "obligation_category" = 'secured_loan',
    "is_secured" = true
WHERE "obligation_type" IN (
  'car_loan','auto_loan','two_wheeler_loan','home_loan','loan_against_property',
  'commercial_vehicle_loan','gold_loan','equipment_loan','other_secured_loan'
)
AND ("obligation_category" <> 'secured_loan' OR "is_secured" IS DISTINCT FROM true);
--> statement-breakpoint
UPDATE "customer_financial_obligations"
SET "obligation_category" = 'unsecured_loan',
    "is_secured" = false
WHERE "obligation_type" IN (
  'personal_loan','business_loan','professional_loan','education_loan',
  'consumer_durable','other_unsecured_loan'
)
AND ("obligation_category" <> 'unsecured_loan' OR "is_secured" IS DISTINCT FROM false);
--> statement-breakpoint
UPDATE "customer_financial_obligations"
SET "obligation_category" = 'revolving_credit',
    "is_secured" = COALESCE("is_secured", false)
WHERE "obligation_type" IN (
  'credit_card','overdraft','cash_credit','other_revolving_credit'
)
AND ("obligation_category" <> 'revolving_credit' OR "is_secured" IS NULL);
--> statement-breakpoint
UPDATE "customer_financial_obligations"
SET "obligation_category" = 'other_declared'
WHERE "obligation_type" IN (
  'bnpl','informal_borrowing','contractual_commitment','other'
)
AND "obligation_category" <> 'other_declared';
--> statement-breakpoint
ALTER TABLE "customer_financial_obligations" ADD CONSTRAINT "cfo_category_type_consistency_check" CHECK (("customer_financial_obligations"."obligation_category" = 'secured_loan' AND "customer_financial_obligations"."obligation_type" IN ('car_loan','auto_loan','two_wheeler_loan','home_loan','loan_against_property','commercial_vehicle_loan','gold_loan','equipment_loan','other_secured_loan') AND ("customer_financial_obligations"."is_secured" IS NULL OR "customer_financial_obligations"."is_secured" = true)) OR ("customer_financial_obligations"."obligation_category" = 'unsecured_loan' AND "customer_financial_obligations"."obligation_type" IN ('personal_loan','business_loan','professional_loan','education_loan','consumer_durable','other_unsecured_loan') AND ("customer_financial_obligations"."is_secured" IS NULL OR "customer_financial_obligations"."is_secured" = false)) OR ("customer_financial_obligations"."obligation_category" = 'revolving_credit' AND "customer_financial_obligations"."obligation_type" IN ('credit_card','overdraft','cash_credit','other_revolving_credit')) OR ("customer_financial_obligations"."obligation_category" = 'other_declared' AND "customer_financial_obligations"."obligation_type" IN ('bnpl','informal_borrowing','contractual_commitment','other')));