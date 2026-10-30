ALTER TABLE "products" ADD COLUMN "consecutive_not_found" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_verified_at" timestamp with time zone;