ALTER TYPE "public"."audit_action_type" ADD VALUE 'SALE_RECORDED';--> statement-breakpoint
ALTER TYPE "public"."audit_action_type" ADD VALUE 'SALE_VOIDED';--> statement-breakpoint
CREATE TABLE "sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"product_name_snapshot" text NOT NULL,
	"savanna_barcode_snapshot" text,
	"category_snapshot" text,
	"size_snapshot" text,
	"savanna_color_snapshot" text,
	"quantity" integer NOT NULL,
	"unit_price" numeric(10, 2) NOT NULL,
	"total_amount" numeric(12, 2) GENERATED ALWAYS AS (quantity * unit_price) STORED NOT NULL,
	"stock_source" text NOT NULL,
	"customer_name" text,
	"notes" text,
	"sold_at" timestamp with time zone NOT NULL,
	"sold_by" uuid,
	"is_voided" boolean DEFAULT false NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_quantity_positive" CHECK ("sales"."quantity" > 0),
	CONSTRAINT "sales_unit_price_non_negative" CHECK ("sales"."unit_price" >= 0),
	CONSTRAINT "sales_stock_source_valid" CHECK ("sales"."stock_source" IN ('mainshop','website','retailer'))
);
--> statement-breakpoint
ALTER TABLE "import_snapshots" ADD COLUMN "stock_website" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "stock_website" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_sold_by_users_id_fk" FOREIGN KEY ("sold_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sales_product_id_idx" ON "sales" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "sales_sold_at_idx" ON "sales" USING btree ("sold_at" DESC);--> statement-breakpoint
CREATE INDEX "sales_sold_by_idx" ON "sales" USING btree ("sold_by");--> statement-breakpoint
CREATE INDEX "sales_is_voided_idx" ON "sales" USING btree ("is_voided");--> statement-breakpoint
CREATE INDEX "sales_sold_at_active_idx" ON "sales" USING btree ("sold_at" DESC) WHERE "sales"."is_voided" = false;