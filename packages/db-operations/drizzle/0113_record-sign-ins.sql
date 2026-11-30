ALTER TABLE "team" DROP CONSTRAINT "team_name_unique";--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "entra_group_id" uuid;--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "type" text;--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "parent_group_id" uuid;--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "refreshed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app_user" ADD COLUMN "last_signed_in_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "team" ADD CONSTRAINT "team_entra_group_id_unique" UNIQUE("entra_group_id");--> statement-breakpoint
ALTER TABLE "team" ADD CONSTRAINT "team_type_check" CHECK ("team"."type" IN ('publishing'));--> statement-breakpoint
-- internal-api records people and their teams' names when someone signs in, which it could only
-- read before.
GRANT INSERT, UPDATE ON "app_user" TO internal_api;--> statement-breakpoint
GRANT INSERT, UPDATE ON "team" TO internal_api;
