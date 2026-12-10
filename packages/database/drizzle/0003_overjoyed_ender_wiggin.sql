ALTER TABLE "products" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "image_urls" jsonb DEFAULT '[]'::jsonb NOT NULL;