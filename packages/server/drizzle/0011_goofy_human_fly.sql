ALTER TYPE "public"."decoration_type" ADD VALUE 'decal';--> statement-breakpoint
ALTER TABLE "decorations" ADD COLUMN "texture_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "decorations" ADD COLUMN "decal_width_meters" double precision DEFAULT 1.2 NOT NULL;--> statement-breakpoint
ALTER TABLE "decorations" ADD COLUMN "decal_height_meters" double precision DEFAULT 1.2 NOT NULL;--> statement-breakpoint
ALTER TABLE "decorations" ADD COLUMN "decal_opacity" double precision DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "decorations" ADD COLUMN "decal_tint_color" text DEFAULT '#ffffff' NOT NULL;--> statement-breakpoint
ALTER TABLE "decorations" ADD COLUMN "collidable" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "exhibition_decoration_placements" ADD COLUMN "surface_normal" jsonb;--> statement-breakpoint
ALTER TABLE "decorations" ADD CONSTRAINT "decorations_texture_asset_id_assets_id_fk" FOREIGN KEY ("texture_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;