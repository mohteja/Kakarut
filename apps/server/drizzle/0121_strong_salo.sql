CREATE TYPE "public"."jenis_refund" AS ENUM('refund', 'void');--> statement-breakpoint
ALTER TABLE "sale_refunds" ADD COLUMN "jenis" "jenis_refund" DEFAULT 'refund' NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "dibatalkan_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "dibatalkan_oleh" uuid;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "batal_kategori" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "batal_catatan" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "batal_disetujui_oleh" uuid;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_dibatalkan_oleh_users_id_fk" FOREIGN KEY ("dibatalkan_oleh") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_batal_disetujui_oleh_users_id_fk" FOREIGN KEY ("batal_disetujui_oleh") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;