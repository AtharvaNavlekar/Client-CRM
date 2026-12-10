-- Persist explicit opt-in through refresh rotation. Legacy rows default to
-- false: never infer browser-cookie consent from a remaining lifetime.
ALTER TABLE "sessions" ADD COLUMN "remember_session" boolean DEFAULT false NOT NULL;
