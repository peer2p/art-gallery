CREATE TABLE "gallerists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"subtitle" text DEFAULT '' NOT NULL,
	"owner_name" text,
	"intro_html" text DEFAULT '' NOT NULL,
	"logo_asset_id" uuid,
	"contact_email" text,
	"contact_phone" text,
	"address" text,
	"opening_hours" text,
	"website" text,
	"imprint_html" text DEFAULT '' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"theme_config" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gallerists" ADD CONSTRAINT "gallerists_logo_asset_id_assets_id_fk" FOREIGN KEY ("logo_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;