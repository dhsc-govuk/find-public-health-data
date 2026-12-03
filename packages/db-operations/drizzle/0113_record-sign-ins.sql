ALTER TABLE "team" DROP CONSTRAINT "team_name_unique";--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "entra_group_id" uuid;--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "type" text;--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "parent_group_id" uuid;--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "refreshed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app_user" ADD COLUMN "last_signed_in_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "team" ADD CONSTRAINT "team_entra_group_id_unique" UNIQUE("entra_group_id");--> statement-breakpoint
ALTER TABLE "team" ADD CONSTRAINT "team_type_check" CHECK ("team"."type" IN ('publishing'));--> statement-breakpoint
-- internal-api records people and their teams' names when someone signs in, which it could only
-- read before. Only the columns that recording a sign-in writes, so it can't change a person's
-- kind or identity, or a team's group, once they're recorded. The inserts name every column,
-- including those their defaults fill, so those are granted for INSERT too.
GRANT INSERT ("id", "display_name", "kind", "oidc_issuer", "oidc_subject", "last_signed_in_at", "created_at", "updated_at") ON "app_user" TO internal_api;--> statement-breakpoint
GRANT UPDATE ("display_name", "last_signed_in_at", "updated_at") ON "app_user" TO internal_api;--> statement-breakpoint
GRANT INSERT ("id", "name", "entra_group_id", "type", "parent_group_id", "refreshed_at", "created_at", "updated_at") ON "team" TO internal_api;--> statement-breakpoint
GRANT UPDATE ("name", "type", "parent_group_id", "refreshed_at", "updated_at") ON "team" TO internal_api;
