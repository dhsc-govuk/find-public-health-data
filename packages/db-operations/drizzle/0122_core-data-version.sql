CREATE TABLE "core_data_version" (
	"id" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"digest" text NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "core_data_version_one_row" CHECK ("core_data_version"."id"),
	CONSTRAINT "core_data_version_sha256_check" CHECK ("core_data_version"."digest" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE VIEW published.core_data_version AS SELECT digest FROM core_data_version;--> statement-breakpoint
GRANT SELECT ON published.core_data_version TO public_api, internal_api;--> statement-breakpoint
CREATE VIEW published.data_migration_version AS SELECT max(applied_at) AS applied_at FROM data_migration;--> statement-breakpoint
GRANT SELECT ON published.data_migration_version TO public_api, internal_api;
