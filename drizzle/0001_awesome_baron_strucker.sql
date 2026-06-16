CREATE TYPE "public"."import_status" AS ENUM('PENDING', 'COMPLETED', 'ROLLED_BACK', 'FAILED');--> statement-breakpoint
CREATE TABLE "import_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"import_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"brand" text NOT NULL,
	"category" text NOT NULL,
	"season" text,
	"product_name" text NOT NULL,
	"gl_color" text,
	"savanna_color" text,
	"size" text,
	"price" numeric(10, 2),
	"vendor_code" text,
	"gl_barcode" text,
	"internal_barcode" text,
	"savanna_barcode" text,
	"stock_mainshop" integer NOT NULL,
	"stock_retailer" integer NOT NULL,
	"sold" integer NOT NULL,
	"notes" text,
	"is_active" boolean NOT NULL,
	"version" integer NOT NULL,
	"snapshot_taken_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"filename" text NOT NULL,
	"uploaded_by" uuid,
	"status" "import_status" DEFAULT 'PENDING' NOT NULL,
	"rows_in_file" integer,
	"products_created" integer,
	"products_updated" integer,
	"products_deactivated" integer,
	"products_unchanged" integer,
	"errors_count" integer,
	"source_file" "bytea",
	"preview_summary" jsonb,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"rolled_back_at" timestamp with time zone,
	"rolled_back_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "import_snapshots" ADD CONSTRAINT "import_snapshots_import_id_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_rolled_back_by_users_id_fk" FOREIGN KEY ("rolled_back_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_snapshots_import_id_idx" ON "import_snapshots" USING btree ("import_id");--> statement-breakpoint
CREATE INDEX "import_snapshots_product_id_idx" ON "import_snapshots" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "imports_one_pending_at_a_time" ON "imports" USING btree ((1)) WHERE "imports"."status" = 'PENDING';--> statement-breakpoint
CREATE INDEX "imports_status_idx" ON "imports" USING btree ("status");--> statement-breakpoint
CREATE INDEX "imports_created_at_idx" ON "imports" USING btree ("created_at" DESC);