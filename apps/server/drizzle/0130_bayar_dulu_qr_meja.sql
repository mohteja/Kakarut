ALTER TABLE "companies" ADD COLUMN "bayar_dulu_qr_meja" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pesanan_meja_qr" ADD COLUMN "bayar_dulu" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pesanan_meja_qr" ADD COLUMN "sale_id" uuid;--> statement-breakpoint
ALTER TABLE "pesanan_meja_qr" ADD CONSTRAINT "pesanan_meja_qr_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE set null ON UPDATE no action;