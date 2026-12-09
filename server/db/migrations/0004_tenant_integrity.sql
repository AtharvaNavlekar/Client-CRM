ALTER TABLE "teams" ADD CONSTRAINT "teams_tenant_id_id_unique" UNIQUE ("tenant_id", "id");
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_tenant_id_id_unique" UNIQUE ("tenant_id", "id");
--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_tenant_team_fk" FOREIGN KEY ("tenant_id", "team_id") REFERENCES "public"."teams" ("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_tenant_required" CHECK ("tenant_id" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_team_requires_tenant" CHECK ("team_id" IS NULL OR "tenant_id" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_tenant_assignee_fk" FOREIGN KEY ("tenant_id", "assigned_rep_id") REFERENCES "public"."users" ("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_tenant_team_fk" FOREIGN KEY ("tenant_id", "team_id") REFERENCES "public"."teams" ("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_tenant_required" CHECK ("tenant_id" IS NOT NULL);
