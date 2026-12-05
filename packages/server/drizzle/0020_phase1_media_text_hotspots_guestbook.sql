ALTER TYPE "public"."asset_kind" ADD VALUE IF NOT EXISTS 'video';--> statement-breakpoint
ALTER TYPE "public"."artwork_kind" ADD VALUE IF NOT EXISTS 'video';--> statement-breakpoint
ALTER TYPE "public"."decoration_type" ADD VALUE IF NOT EXISTS 'video';--> statement-breakpoint
ALTER TYPE "public"."decoration_type" ADD VALUE IF NOT EXISTS 'text_mesh';--> statement-breakpoint
CREATE TYPE "public"."guestbook_status" AS ENUM('pending', 'approved', 'hidden');--> statement-breakpoint
ALTER TABLE "artworks" ADD COLUMN "audio_guide_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "exhibition_placements" ADD COLUMN "audio_guide_asset_id_override" uuid;--> statement-breakpoint
ALTER TABLE "decorations" ADD COLUMN "video_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "decorations" ADD COLUMN "video_loop" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "decorations" ADD COLUMN "video_muted" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "decorations" ADD COLUMN "video_autoplay" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "decorations" ADD COLUMN "text_content" text;--> statement-breakpoint
ALTER TABLE "decorations" ADD COLUMN "text_font" text;--> statement-breakpoint
ALTER TABLE "decorations" ADD COLUMN "text_size" double precision DEFAULT 0.45 NOT NULL;--> statement-breakpoint
ALTER TABLE "decorations" ADD COLUMN "text_depth" double precision DEFAULT 0.06 NOT NULL;--> statement-breakpoint
ALTER TABLE "decorations" ADD COLUMN "text_resolution" integer DEFAULT 8 NOT NULL;--> statement-breakpoint
ALTER TABLE "decorations" ADD COLUMN "material_config" jsonb;--> statement-breakpoint
ALTER TABLE "decorations" ADD COLUMN "hotspot_config" jsonb;--> statement-breakpoint
ALTER TABLE "exhibition_decoration_placements" ADD COLUMN "hotspot_override" jsonb;--> statement-breakpoint
ALTER TABLE "gallery_decoration_placements" ADD COLUMN "hotspot_override" jsonb;--> statement-breakpoint
CREATE TABLE "guestbook_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exhibition_id" uuid NOT NULL,
	"artwork_id" uuid,
	"author_name" text NOT NULL,
	"author_location" text,
	"message" text NOT NULL,
	"status" "guestbook_status" DEFAULT 'approved' NOT NULL,
	"visitor_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "artworks" ADD CONSTRAINT "artworks_audio_guide_asset_id_assets_id_fk" FOREIGN KEY ("audio_guide_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exhibition_placements" ADD CONSTRAINT "exhibition_placements_audio_guide_asset_id_override_assets_id_fk" FOREIGN KEY ("audio_guide_asset_id_override") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decorations" ADD CONSTRAINT "decorations_video_asset_id_assets_id_fk" FOREIGN KEY ("video_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guestbook_entries" ADD CONSTRAINT "guestbook_entries_exhibition_id_exhibitions_id_fk" FOREIGN KEY ("exhibition_id") REFERENCES "public"."exhibitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guestbook_entries" ADD CONSTRAINT "guestbook_entries_artwork_id_artworks_id_fk" FOREIGN KEY ("artwork_id") REFERENCES "public"."artworks"("id") ON DELETE cascade ON UPDATE no action;
