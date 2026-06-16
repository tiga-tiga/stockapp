ALTER TABLE "import_snapshots" RENAME COLUMN "internal_barcode" TO "gl_barcode_2";--> statement-breakpoint
ALTER TABLE "products" RENAME COLUMN "internal_barcode" TO "gl_barcode_2";--> statement-breakpoint
DROP INDEX "products_internal_barcode_idx";--> statement-breakpoint
CREATE INDEX "products_gl_barcode_2_idx" ON "products" USING btree ("gl_barcode_2");