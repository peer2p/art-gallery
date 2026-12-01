CREATE TABLE "gallery_decoration_placements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gallery_id" uuid NOT NULL,
	"decoration_id" uuid NOT NULL,
	"position" jsonb NOT NULL,
	"rotation" jsonb NOT NULL,
	"surface_normal" jsonb,
	"scale_override" double precision DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gallery_decoration_placements" ADD CONSTRAINT "gallery_decoration_placements_gallery_id_galleries_id_fk" FOREIGN KEY ("gallery_id") REFERENCES "public"."galleries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gallery_decoration_placements" ADD CONSTRAINT "gallery_decoration_placements_decoration_id_decorations_id_fk" FOREIGN KEY ("decoration_id") REFERENCES "public"."decorations"("id") ON DELETE cascade ON UPDATE no action;