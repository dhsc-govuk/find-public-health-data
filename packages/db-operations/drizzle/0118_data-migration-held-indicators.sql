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
ALTER TABLE "data_migration_held_indicator" ADD CONSTRAINT "data_migration_held_indicator_indicator_id_indicator_id_fk" FOREIGN KEY ("indicator_id") REFERENCES "public"."indicator"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_migration_held_row" ADD CONSTRAINT "data_migration_held_row_indicator_id_indicator_id_fk" FOREIGN KEY ("indicator_id") REFERENCES "public"."indicator"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "data_migration_held_row_indicator_id_idx" ON "data_migration_held_row" USING btree ("indicator_id");