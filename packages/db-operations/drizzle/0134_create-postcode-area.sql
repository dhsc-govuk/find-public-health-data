CREATE TABLE "postcode_area" (
	"postcode" text PRIMARY KEY NOT NULL,
	"msoa_area_id" uuid NOT NULL,
	"icb_area_id" uuid NOT NULL,
	CONSTRAINT "postcode_area_format_check" CHECK ("postcode_area"."postcode" ~ '^[A-Z]{1,2}[0-9][A-Z0-9]?[0-9][A-Z]{2}$')
);
--> statement-breakpoint
ALTER TABLE "postcode_area" ADD CONSTRAINT "postcode_area_msoa_area_id_area_id_fk" FOREIGN KEY ("msoa_area_id") REFERENCES "public"."area"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "postcode_area" ADD CONSTRAINT "postcode_area_icb_area_id_area_id_fk" FOREIGN KEY ("icb_area_id") REFERENCES "public"."area"("id") ON DELETE no action ON UPDATE no action;