CREATE TABLE "data_migration_catch_up" (
	"migration_id" text NOT NULL,
	"package_sha256" text NOT NULL,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "data_migration_catch_up_migration_id_applied_at_pk" PRIMARY KEY("migration_id","applied_at"),
	CONSTRAINT "data_migration_catch_up_sha256_check" CHECK ("data_migration_catch_up"."package_sha256" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE "data_migration_held_indicator" (
	"indicator_id" uuid PRIMARY KEY NOT NULL,
	"since_migration_id" text NOT NULL,
	"held_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "data_migration_held_row" (
	"table_name" text NOT NULL,
	"row_id" uuid NOT NULL,
	"indicator_id" uuid NOT NULL,
	CONSTRAINT "data_migration_held_row_table_name_row_id_pk" PRIMARY KEY("table_name","row_id")
);
--> statement-breakpoint
ALTER TABLE "data_migration" ADD COLUMN "snapshot_manifest_sha256" text;--> statement-breakpoint
ALTER TABLE "data_migration_catch_up" ADD CONSTRAINT "data_migration_catch_up_migration_id_data_migration_id_fk" FOREIGN KEY ("migration_id") REFERENCES "public"."data_migration"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_migration_held_indicator" ADD CONSTRAINT "data_migration_held_indicator_indicator_id_indicator_id_fk" FOREIGN KEY ("indicator_id") REFERENCES "public"."indicator"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_migration_held_row" ADD CONSTRAINT "data_migration_held_row_indicator_id_indicator_id_fk" FOREIGN KEY ("indicator_id") REFERENCES "public"."indicator"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "data_migration_held_row_indicator_id_idx" ON "data_migration_held_row" USING btree ("indicator_id");--> statement-breakpoint
ALTER TABLE "data_migration" ADD CONSTRAINT "data_migration_snapshot_manifest_sha256_check" CHECK ("data_migration"."snapshot_manifest_sha256" ~ '^[a-f0-9]{64}$');--> statement-breakpoint
CREATE OR REPLACE VIEW published.data_migration_version AS
  SELECT greatest(
    (SELECT max(applied_at) FROM data_migration),
    (SELECT max(applied_at) FROM data_migration_catch_up)
  ) AS applied_at;
