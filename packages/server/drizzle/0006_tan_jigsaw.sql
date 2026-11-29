ALTER TABLE "artists" ADD COLUMN "external_links" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "frames" ADD COLUMN "padding_cm" double precision DEFAULT 0 NOT NULL;