CREATE TYPE "public"."artwork_kind" AS ENUM('painting', 'sculpture');--> statement-breakpoint
CREATE TYPE "public"."asset_kind" AS ENUM('image', 'model_gltf', 'texture', 'font', 'audio');--> statement-breakpoint
CREATE TYPE "public"."exhibition_status" AS ENUM('draft', 'scheduled', 'published', 'archived');--> statement-breakpoint
CREATE TYPE "public"."exhibition_visibility" AS ENUM('public', 'unlisted', 'password');--> statement-breakpoint
CREATE TYPE "public"."frame_profile_shape" AS ENUM('flat', 'beveled', 'shadow_gap', 'ornate');--> statement-breakpoint
CREATE TYPE "public"."frame_type" AS ENUM('procedural', 'gltf');--> statement-breakpoint
CREATE TYPE "public"."gallery_model_type" AS ENUM('procedural', 'gltf');--> statement-breakpoint
CREATE TYPE "public"."inquiry_status" AS ENUM('new', 'replied', 'closed', 'spam');--> statement-breakpoint
CREATE TYPE "public"."inquiry_type" AS ENUM('purchase', 'info', 'viewing');--> statement-breakpoint
CREATE TYPE "public"."pedestal_shape" AS ENUM('box', 'cylinder');--> statement-breakpoint
CREATE TYPE "public"."pedestal_type" AS ENUM('procedural', 'gltf');--> statement-breakpoint
CREATE TYPE "public"."placement_type" AS ENUM('wall', 'floor', 'pedestal');--> statement-breakpoint
CREATE TYPE "public"."sale_status" AS ENUM('for_sale', 'not_for_sale', 'reserved', 'sold');--> statement-breakpoint
CREATE TYPE "public"."subscriber_status" AS ENUM('pending', 'confirmed', 'unsubscribed');--> statement-breakpoint
CREATE TABLE "artists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"short_bio" text DEFAULT '' NOT NULL,
	"bio" text DEFAULT '' NOT NULL,
	"avatar_asset_id" uuid,
	"website" text,
	"email" text,
	"social_links" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"location" text,
	"birth_year" integer,
	"external_id" text,
	"external_source" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artists_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "artwork_likes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"artwork_id" uuid NOT NULL,
	"exhibition_id" uuid,
	"visitor_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "artworks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"artist_id" uuid NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"kind" "artwork_kind" DEFAULT 'painting' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"year" text,
	"medium" text,
	"edition" text,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"width_cm" double precision NOT NULL,
	"height_cm" double precision NOT NULL,
	"depth_cm" double precision DEFAULT 3 NOT NULL,
	"weight_kg" double precision,
	"primary_asset_id" uuid NOT NULL,
	"gallery_asset_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"default_frame_id" uuid,
	"default_pedestal_id" uuid,
	"sale_status" "sale_status" DEFAULT 'not_for_sale' NOT NULL,
	"price_cents" integer,
	"currency" text DEFAULT 'EUR' NOT NULL,
	"show_price" boolean DEFAULT true NOT NULL,
	"external_buy_url" text,
	"inquiry_enabled" boolean DEFAULT true NOT NULL,
	"likes_count" integer DEFAULT 0 NOT NULL,
	"external_id" text,
	"external_source" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artworks_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "asset_kind" NOT NULL,
	"storage_key" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"original_filename" text NOT NULL,
	"width_px" integer,
	"height_px" integer,
	"variants" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"sha256" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exhibition_placements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exhibition_id" uuid NOT NULL,
	"artwork_id" uuid NOT NULL,
	"placement_type" "placement_type" DEFAULT 'wall' NOT NULL,
	"position" jsonb NOT NULL,
	"rotation" jsonb NOT NULL,
	"scale_override" double precision DEFAULT 1 NOT NULL,
	"surface_mesh_name" text,
	"frame_id_override" uuid,
	"disable_frame" boolean DEFAULT false NOT NULL,
	"pedestal_id_override" uuid,
	"disable_pedestal" boolean DEFAULT false NOT NULL,
	"spotlight_config" jsonb,
	"tour_order" integer,
	"curatorial_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exhibitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gallery_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"subtitle" text DEFAULT '' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"poster_asset_id" uuid,
	"status" "exhibition_status" DEFAULT 'draft' NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"visibility" "exhibition_visibility" DEFAULT 'public' NOT NULL,
	"access_code_hash" text,
	"is_featured" boolean DEFAULT false NOT NULL,
	"theme_config" jsonb NOT NULL,
	"scene_config" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exhibitions_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "frames" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"type" "frame_type" DEFAULT 'procedural' NOT NULL,
	"profile_shape" "frame_profile_shape" DEFAULT 'beveled' NOT NULL,
	"profile_width_cm" double precision DEFAULT 3 NOT NULL,
	"profile_depth_cm" double precision DEFAULT 3.5 NOT NULL,
	"rabbet_depth_cm" double precision DEFAULT 0.8 NOT NULL,
	"matboard_width_cm" double precision DEFAULT 0 NOT NULL,
	"matboard_color" text DEFAULT '#f7f5ef' NOT NULL,
	"has_glass" boolean DEFAULT false NOT NULL,
	"material_config" jsonb NOT NULL,
	"model_asset_id" uuid,
	"preview_asset_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "galleries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"model_type" "gallery_model_type" DEFAULT 'procedural' NOT NULL,
	"procedural_config" jsonb,
	"model_asset_id" uuid,
	"model_metadata" jsonb NOT NULL,
	"preview_asset_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "galleries_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "inquiries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exhibition_id" uuid NOT NULL,
	"artwork_id" uuid NOT NULL,
	"type" "inquiry_type" DEFAULT 'info' NOT NULL,
	"visitor_name" text NOT NULL,
	"visitor_email" text NOT NULL,
	"visitor_phone" text,
	"message" text NOT NULL,
	"status" "inquiry_status" DEFAULT 'new' NOT NULL,
	"internal_notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "instance_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"gallery_title" text DEFAULT '3D Art Gallery' NOT NULL,
	"default_locale" text DEFAULT 'de' NOT NULL,
	"imprint_url" text,
	"privacy_policy_url" text,
	"default_theme_config" jsonb,
	"webhook_urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "newsletter_subscribers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text,
	"status" "subscriber_status" DEFAULT 'pending' NOT NULL,
	"confirm_token" text NOT NULL,
	"unsubscribe_token" text NOT NULL,
	"source_exhibition_id" uuid,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "newsletter_subscribers_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "pedestals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"type" "pedestal_type" DEFAULT 'procedural' NOT NULL,
	"shape" "pedestal_shape" DEFAULT 'box' NOT NULL,
	"width_cm" double precision DEFAULT 50 NOT NULL,
	"depth_cm" double precision DEFAULT 50 NOT NULL,
	"height_cm" double precision DEFAULT 100 NOT NULL,
	"material_config" jsonb NOT NULL,
	"model_asset_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "artists" ADD CONSTRAINT "artists_avatar_asset_id_assets_id_fk" FOREIGN KEY ("avatar_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artwork_likes" ADD CONSTRAINT "artwork_likes_artwork_id_artworks_id_fk" FOREIGN KEY ("artwork_id") REFERENCES "public"."artworks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artwork_likes" ADD CONSTRAINT "artwork_likes_exhibition_id_exhibitions_id_fk" FOREIGN KEY ("exhibition_id") REFERENCES "public"."exhibitions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artworks" ADD CONSTRAINT "artworks_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artworks" ADD CONSTRAINT "artworks_primary_asset_id_assets_id_fk" FOREIGN KEY ("primary_asset_id") REFERENCES "public"."assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artworks" ADD CONSTRAINT "artworks_default_frame_id_frames_id_fk" FOREIGN KEY ("default_frame_id") REFERENCES "public"."frames"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artworks" ADD CONSTRAINT "artworks_default_pedestal_id_pedestals_id_fk" FOREIGN KEY ("default_pedestal_id") REFERENCES "public"."pedestals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exhibition_placements" ADD CONSTRAINT "exhibition_placements_exhibition_id_exhibitions_id_fk" FOREIGN KEY ("exhibition_id") REFERENCES "public"."exhibitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exhibition_placements" ADD CONSTRAINT "exhibition_placements_artwork_id_artworks_id_fk" FOREIGN KEY ("artwork_id") REFERENCES "public"."artworks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exhibition_placements" ADD CONSTRAINT "exhibition_placements_frame_id_override_frames_id_fk" FOREIGN KEY ("frame_id_override") REFERENCES "public"."frames"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exhibition_placements" ADD CONSTRAINT "exhibition_placements_pedestal_id_override_pedestals_id_fk" FOREIGN KEY ("pedestal_id_override") REFERENCES "public"."pedestals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exhibitions" ADD CONSTRAINT "exhibitions_gallery_id_galleries_id_fk" FOREIGN KEY ("gallery_id") REFERENCES "public"."galleries"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exhibitions" ADD CONSTRAINT "exhibitions_poster_asset_id_assets_id_fk" FOREIGN KEY ("poster_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "frames" ADD CONSTRAINT "frames_model_asset_id_assets_id_fk" FOREIGN KEY ("model_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "frames" ADD CONSTRAINT "frames_preview_asset_id_assets_id_fk" FOREIGN KEY ("preview_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "galleries" ADD CONSTRAINT "galleries_model_asset_id_assets_id_fk" FOREIGN KEY ("model_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "galleries" ADD CONSTRAINT "galleries_preview_asset_id_assets_id_fk" FOREIGN KEY ("preview_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_exhibition_id_exhibitions_id_fk" FOREIGN KEY ("exhibition_id") REFERENCES "public"."exhibitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_artwork_id_artworks_id_fk" FOREIGN KEY ("artwork_id") REFERENCES "public"."artworks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_subscribers" ADD CONSTRAINT "newsletter_subscribers_source_exhibition_id_exhibitions_id_fk" FOREIGN KEY ("source_exhibition_id") REFERENCES "public"."exhibitions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedestals" ADD CONSTRAINT "pedestals_model_asset_id_assets_id_fk" FOREIGN KEY ("model_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "artwork_likes_artwork_visitor_uidx" ON "artwork_likes" USING btree ("artwork_id","visitor_hash");