CREATE TYPE "public"."artist_payout_status" AS ENUM('unpaid', 'scheduled', 'paid');--> statement-breakpoint
CREATE TYPE "public"."commission_base" AS ENUM('gross', 'net_after_tax', 'net_after_fees');--> statement-breakpoint
CREATE TYPE "public"."exhibition_commerce_mode" AS ENUM('showcase', 'inquiry', 'external', 'direct_stripe', 'mixed');--> statement-breakpoint
CREATE TYPE "public"."sale_channel" AS ENUM('inquiry', 'direct_stripe', 'external', 'offline');--> statement-breakpoint
CREATE TYPE "public"."sale_payment_status" AS ENUM('pending', 'paid', 'refunded', 'cancelled');--> statement-breakpoint
ALTER TYPE "public"."inquiry_status" ADD VALUE 'contacted' BEFORE 'replied';--> statement-breakpoint
ALTER TYPE "public"."inquiry_status" ADD VALUE 'reserved' BEFORE 'closed';--> statement-breakpoint
ALTER TYPE "public"."inquiry_status" ADD VALUE 'won' BEFORE 'closed';--> statement-breakpoint
ALTER TYPE "public"."inquiry_status" ADD VALUE 'lost' BEFORE 'closed';--> statement-breakpoint
CREATE TABLE "sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sale_number" text NOT NULL,
	"channel" "sale_channel" DEFAULT 'inquiry' NOT NULL,
	"exhibition_id" uuid,
	"artwork_id" uuid NOT NULL,
	"artist_id" uuid NOT NULL,
	"inquiry_id" uuid,
	"quantity" integer DEFAULT 1 NOT NULL,
	"currency" text DEFAULT 'EUR' NOT NULL,
	"gross_amount_cents" integer NOT NULL,
	"net_amount_cents" integer NOT NULL,
	"shipping_cents" integer DEFAULT 0 NOT NULL,
	"tax_rate_bps" integer DEFAULT 0 NOT NULL,
	"tax_amount_cents" integer DEFAULT 0 NOT NULL,
	"payment_fee_cents" integer DEFAULT 0 NOT NULL,
	"commission_bps_applied" integer NOT NULL,
	"commission_base_applied" "commission_base" DEFAULT 'net_after_tax' NOT NULL,
	"gallery_share_cents" integer NOT NULL,
	"artist_share_cents" integer NOT NULL,
	"buyer_name" text NOT NULL,
	"buyer_email" text,
	"buyer_country" text,
	"payment_status" "sale_payment_status" DEFAULT 'paid' NOT NULL,
	"artist_payout_status" "artist_payout_status" DEFAULT 'unpaid' NOT NULL,
	"artist_paid_at" timestamp with time zone,
	"artist_payout_reference" text,
	"external_order_id" text,
	"notes" text DEFAULT '' NOT NULL,
	"sold_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_sale_number_unique" UNIQUE("sale_number")
);
--> statement-breakpoint
ALTER TABLE "artists" ADD COLUMN "default_commission_bps" integer;--> statement-breakpoint
ALTER TABLE "artists" ADD COLUMN "commission_base" "commission_base";--> statement-breakpoint
ALTER TABLE "artists" ADD COLUMN "agreement_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "artists" ADD COLUMN "agreement_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "artworks" ADD COLUMN "edition_sold_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "artworks" ADD COLUMN "shipping_cost_cents" integer;--> statement-breakpoint
ALTER TABLE "artworks" ADD COLUMN "direct_buy_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "exhibition_artist_calls" ADD COLUMN "commission_bps_override" integer;--> statement-breakpoint
ALTER TABLE "exhibition_artist_calls" ADD COLUMN "participation_fee_cents" integer;--> statement-breakpoint
ALTER TABLE "exhibition_artist_calls" ADD COLUMN "terms_accepted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "exhibitions" ADD COLUMN "commerce_mode" "exhibition_commerce_mode" DEFAULT 'inquiry' NOT NULL;--> statement-breakpoint
ALTER TABLE "exhibitions" ADD COLUMN "hide_prices" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "exhibitions" ADD COLUMN "allow_general_inquiries" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "exhibitions" ADD COLUMN "purchase_terms_override" jsonb;--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "offered_price_cents" integer;--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "reserved_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "assigned_user_id" uuid;--> statement-breakpoint
ALTER TABLE "instance_settings" ADD COLUMN "commerce_settings" jsonb;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_exhibition_id_exhibitions_id_fk" FOREIGN KEY ("exhibition_id") REFERENCES "public"."exhibitions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_artwork_id_artworks_id_fk" FOREIGN KEY ("artwork_id") REFERENCES "public"."artworks"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artists" ADD CONSTRAINT "artists_agreement_asset_id_assets_id_fk" FOREIGN KEY ("agreement_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;