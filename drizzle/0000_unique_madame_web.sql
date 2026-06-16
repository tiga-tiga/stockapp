CREATE TYPE "public"."audit_action_type" AS ENUM('USER_CREATED', 'USER_UPDATED', 'USER_DELETED', 'LOGIN', 'PRODUCT_CREATED', 'PRODUCT_UPDATED', 'PRODUCT_DELETED', 'PRODUCT_DEACTIVATED', 'PRODUCT_REACTIVATED', 'QUANTITY_UPDATED', 'IMPORT', 'EXPORT');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('ADMIN', 'EDITOR_FULL', 'EDITOR_QUANTITY', 'VIEWER');--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"user_email_snapshot" text,
	"action_type" "audit_action_type" NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text,
	"field_changed" text,
	"old_value" text,
	"new_value" text,
	"metadata" jsonb,
	"correlation_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brand" text DEFAULT 'SAVANNA' NOT NULL,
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
	"stock_mainshop" integer DEFAULT 0 NOT NULL,
	"stock_retailer" integer DEFAULT 0 NOT NULL,
	"sold" integer DEFAULT 0 NOT NULL,
	"notes" text,
	"version" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"deactivated_at" timestamp with time zone,
	"deactivated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"name" text NOT NULL,
	"role" "user_role" NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_deactivated_by_users_id_fk" FOREIGN KEY ("deactivated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_created_at_idx" ON "audit_log" USING btree ("created_at" DESC);--> statement-breakpoint
CREATE INDEX "audit_log_user_id_idx" ON "audit_log" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "audit_log_correlation_id_idx" ON "audit_log" USING btree ("correlation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "products_savanna_barcode_unique" ON "products" USING btree ("savanna_barcode") WHERE "products"."savanna_barcode" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "products_gl_barcode_idx" ON "products" USING btree ("gl_barcode");--> statement-breakpoint
CREATE INDEX "products_internal_barcode_idx" ON "products" USING btree ("internal_barcode");--> statement-breakpoint
CREATE INDEX "products_vendor_code_idx" ON "products" USING btree ("vendor_code");--> statement-breakpoint
CREATE INDEX "products_category_idx" ON "products" USING btree ("category");--> statement-breakpoint
CREATE INDEX "products_season_idx" ON "products" USING btree ("season");--> statement-breakpoint
CREATE INDEX "products_savanna_color_idx" ON "products" USING btree ("savanna_color");--> statement-breakpoint
CREATE INDEX "products_is_active_idx" ON "products" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "products_product_name_trgm_idx" ON "products" USING gin ("product_name" gin_trgm_ops);