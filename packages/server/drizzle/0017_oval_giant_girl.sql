ALTER TABLE "artworks" ADD COLUMN "soft_reserved_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "artworks" ADD COLUMN "soft_reserved_session_id" text;