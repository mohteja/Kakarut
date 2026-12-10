ALTER TABLE "sales" ADD COLUMN "bayar_tunai" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "bayar_qris" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "bayar_transfer" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Isi data lama: transaksi satu metode — seluruh nilai ditagih di kolom metodenya.
UPDATE "sales" SET
  "bayar_tunai" = CASE WHEN "metode_bayar" = 'tunai' THEN GREATEST("total" + "refund_total", 0) ELSE 0 END,
  "bayar_qris" = CASE WHEN "metode_bayar" = 'qris' THEN GREATEST("total" + "refund_total", 0) ELSE 0 END,
  "bayar_transfer" = CASE WHEN "metode_bayar" = 'transfer' THEN GREATEST("total" + "refund_total", 0) ELSE 0 END;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_bayar_ck" CHECK ("sales"."bayar_tunai" >= 0 AND "sales"."bayar_qris" >= 0 AND "sales"."bayar_transfer" >= 0);