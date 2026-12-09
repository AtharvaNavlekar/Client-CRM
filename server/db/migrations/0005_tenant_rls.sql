CREATE TABLE "tenant_lead_keys" ("id" text PRIMARY KEY NOT NULL, "tenant_id" text NOT NULL, CONSTRAINT "tenant_lead_keys_tenant_id_id_unique" UNIQUE ("tenant_id","id"), CONSTRAINT "tenant_lead_keys_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id"));
--> statement-breakpoint
-- Preserve deleted lead identifiers; conflicting historical tenant identities abort migration.
INSERT INTO "tenant_lead_keys" ("id","tenant_id")
SELECT id, tenant_id FROM leads
UNION SELECT lead_id, tenant_id FROM calls
UNION SELECT lead_id, tenant_id FROM messages
UNION SELECT lead_id, tenant_id FROM tickets WHERE lead_id IS NOT NULL;
--> statement-breakpoint
CREATE FUNCTION public.dialpulse_remember_lead_key() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id) THEN
    RAISE EXCEPTION 'Lead identity is immutable' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.tenant_lead_keys(id,tenant_id) VALUES (NEW.id,NEW.tenant_id) ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (SELECT 1 FROM public.tenant_lead_keys k WHERE k.id=NEW.id AND k.tenant_id=NEW.tenant_id) THEN
    RAISE EXCEPTION 'Lead tenant reference is invalid' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER dialpulse_lead_identity BEFORE INSERT OR UPDATE OF id,tenant_id ON leads FOR EACH ROW EXECUTE FUNCTION public.dialpulse_remember_lead_key();
--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_tenant_identity_fk" FOREIGN KEY ("tenant_id", "id") REFERENCES "public"."tenant_lead_keys" ("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_tenant_required" CHECK ("tenant_id" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_tenant_lead_fk" FOREIGN KEY ("tenant_id", "lead_id") REFERENCES "public"."tenant_lead_keys" ("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_tenant_rep_fk" FOREIGN KEY ("tenant_id", "rep_id") REFERENCES "public"."users" ("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_tenant_team_fk" FOREIGN KEY ("tenant_id", "team_id") REFERENCES "public"."teams" ("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_tenant_required" CHECK ("tenant_id" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_tenant_lead_fk" FOREIGN KEY ("tenant_id", "lead_id") REFERENCES "public"."tenant_lead_keys" ("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_tenant_rep_fk" FOREIGN KEY ("tenant_id", "rep_id") REFERENCES "public"."users" ("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_tenant_team_fk" FOREIGN KEY ("tenant_id", "team_id") REFERENCES "public"."teams" ("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_tenant_required" CHECK ("tenant_id" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_tenant_lead_fk" FOREIGN KEY ("tenant_id", "lead_id") REFERENCES "public"."tenant_lead_keys" ("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_tenant_rep_fk" FOREIGN KEY ("tenant_id", "assigned_rep_id") REFERENCES "public"."users" ("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "ticket_replies" ADD CONSTRAINT "ticket_replies_ticket_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD CONSTRAINT "tenant_settings_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "compliance_rules" ADD CONSTRAINT "compliance_rules_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_tenant_creator_fk" FOREIGN KEY ("tenant_id", "created_by") REFERENCES "public"."users" ("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_tenant_user_fk" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "public"."users" ("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dialpulse_tenant_runtime') THEN
    CREATE ROLE dialpulse_tenant_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dialpulse_control_runtime') THEN
    CREATE ROLE dialpulse_control_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('dialpulse_tenant_runtime','dialpulse_control_runtime') AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolcanlogin)) THEN
    RAISE EXCEPTION 'Unsafe DialPulse runtime group role';
  END IF;
END $$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO dialpulse_tenant_runtime, dialpulse_control_runtime;
--> statement-breakpoint
GRANT SELECT ON "tenants", "users", "teams", "leads", "calls", "messages", "tickets", "ticket_replies", "tenant_settings", "compliance_rules", "jobs", "ai_usage", "audit_logs", "sessions", "mfa_factors", "tenant_lead_keys", role_permissions TO dialpulse_tenant_runtime;
--> statement-breakpoint
GRANT INSERT, UPDATE, DELETE ON leads TO dialpulse_tenant_runtime;
--> statement-breakpoint
GRANT INSERT, UPDATE ON calls, messages, tickets, tenant_settings, compliance_rules, jobs TO dialpulse_tenant_runtime;
--> statement-breakpoint
GRANT INSERT ON users, ticket_replies, ai_usage, audit_logs, tenant_lead_keys TO dialpulse_tenant_runtime;
--> statement-breakpoint
GRANT UPDATE (id) ON tenants, users, sessions TO dialpulse_tenant_runtime;
--> statement-breakpoint
GRANT SELECT, UPDATE ON tenants TO dialpulse_control_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON users, sessions, mfa_factors TO dialpulse_control_runtime;
--> statement-breakpoint
GRANT SELECT ON role_permissions, tenant_settings, compliance_rules TO dialpulse_control_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON jobs TO dialpulse_control_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT ON audit_logs TO dialpulse_control_runtime;
--> statement-breakpoint
GRANT SELECT, UPDATE ON impersonation_sessions TO dialpulse_control_runtime;
--> statement-breakpoint
GRANT SELECT ON security_alerts, billing_records, feature_flags TO dialpulse_control_runtime;
--> statement-breakpoint
ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY dialpulse_tenant_scope ON "tenants" TO dialpulse_tenant_runtime USING (id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
CREATE POLICY dialpulse_control_scope ON "tenants" TO dialpulse_control_runtime USING (true) WITH CHECK (true);
--> statement-breakpoint
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY dialpulse_tenant_scope ON "users" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
CREATE POLICY dialpulse_control_scope ON "users" TO dialpulse_control_runtime USING (true) WITH CHECK (true);
--> statement-breakpoint
ALTER TABLE "teams" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY dialpulse_tenant_scope ON "teams" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE "leads" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY dialpulse_tenant_scope ON "leads" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE "calls" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY dialpulse_tenant_scope ON "calls" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE "messages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY dialpulse_tenant_scope ON "messages" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE "tickets" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY dialpulse_tenant_scope ON "tickets" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE "ticket_replies" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY dialpulse_tenant_scope ON "ticket_replies" TO dialpulse_tenant_runtime USING (EXISTS (SELECT 1 FROM public.tickets t WHERE t.id = ticket_id AND t.tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''))) WITH CHECK (EXISTS (SELECT 1 FROM public.tickets t WHERE t.id = ticket_id AND t.tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')));
--> statement-breakpoint
ALTER TABLE "tenant_settings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY dialpulse_tenant_scope ON "tenant_settings" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
CREATE POLICY dialpulse_control_scope ON "tenant_settings" TO dialpulse_control_runtime USING (true) WITH CHECK (true);
--> statement-breakpoint
ALTER TABLE "compliance_rules" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY dialpulse_tenant_scope ON "compliance_rules" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
CREATE POLICY dialpulse_control_scope ON "compliance_rules" TO dialpulse_control_runtime USING (true) WITH CHECK (true);
--> statement-breakpoint
ALTER TABLE "jobs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY dialpulse_tenant_scope ON "jobs" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
CREATE POLICY dialpulse_control_scope ON "jobs" TO dialpulse_control_runtime USING (true) WITH CHECK (true);
--> statement-breakpoint
ALTER TABLE "ai_usage" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY dialpulse_tenant_scope ON "ai_usage" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY dialpulse_tenant_scope ON "audit_logs" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
--> statement-breakpoint
CREATE POLICY dialpulse_control_scope ON "audit_logs" TO dialpulse_control_runtime USING (true) WITH CHECK (true);
--> statement-breakpoint
ALTER TABLE "sessions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY dialpulse_tenant_scope ON "sessions" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '') AND user_id = NULLIF(current_setting('dialpulse.actor_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '') AND user_id = NULLIF(current_setting('dialpulse.actor_id', true), ''));
--> statement-breakpoint
CREATE POLICY dialpulse_control_scope ON "sessions" TO dialpulse_control_runtime USING (true) WITH CHECK (true);
--> statement-breakpoint
ALTER TABLE "mfa_factors" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY dialpulse_tenant_scope ON "mfa_factors" TO dialpulse_tenant_runtime USING (user_id = NULLIF(current_setting('dialpulse.actor_id', true), '') AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = user_id AND u.tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''))) WITH CHECK (user_id = NULLIF(current_setting('dialpulse.actor_id', true), '') AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = user_id AND u.tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')));
--> statement-breakpoint
CREATE POLICY dialpulse_control_scope ON "mfa_factors" TO dialpulse_control_runtime USING (true) WITH CHECK (true);
--> statement-breakpoint
ALTER TABLE "tenant_lead_keys" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY dialpulse_tenant_scope ON "tenant_lead_keys" TO dialpulse_tenant_runtime USING (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''));
