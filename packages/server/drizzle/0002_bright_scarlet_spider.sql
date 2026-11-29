CREATE TYPE "public"."decoration_type" AS ENUM('gltf', 'procedural');--> statement-breakpoint
CREATE TYPE "public"."procedural_decoration_kind" AS ENUM('museum_bench', 'plant_pot', 'info_kiosk');--> statement-breakpoint
CREATE TABLE "decorations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"type" "decoration_type" DEFAULT 'gltf' NOT NULL,
	"procedural_kind" "procedural_decoration_kind",
	"model_asset_id" uuid,
	"scale" double precision DEFAULT 1 NOT NULL,
	"align_x" double precision DEFAULT 0.5 NOT NULL,
	"align_z" double precision DEFAULT 0.5 NOT NULL,
	"rotation_y_deg" double precision DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exhibition_decoration_placements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exhibition_id" uuid NOT NULL,
	"decoration_id" uuid NOT NULL,
	"position" jsonb NOT NULL,
	"rotation" jsonb NOT NULL,
	"scale_override" double precision DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "decorations" ADD CONSTRAINT "decorations_model_asset_id_assets_id_fk" FOREIGN KEY ("model_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exhibition_decoration_placements" ADD CONSTRAINT "exhibition_decoration_placements_exhibition_id_exhibitions_id_fk" FOREIGN KEY ("exhibition_id") REFERENCES "public"."exhibitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exhibition_decoration_placements" ADD CONSTRAINT "exhibition_decoration_placements_decoration_id_decorations_id_fk" FOREIGN KEY ("decoration_id") REFERENCES "public"."decorations"("id") ON DELETE cascade ON UPDATE no action;