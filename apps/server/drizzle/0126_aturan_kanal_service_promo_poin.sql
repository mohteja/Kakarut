CREATE TABLE "aturan_kasir" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"waktu" timestamp with time zone DEFAULT now() NOT NULL,
	"aturan" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mutasi_poin" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"sale_id" uuid,
	"nomor" text NOT NULL,
	"perubahan" bigint NOT NULL,
	"jenis" text NOT NULL,
	"waktu" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pemakaian_voucher" (
	"company_id" uuid NOT NULL,
	"promo_id" uuid NOT NULL,
	"jumlah" integer NOT NULL,
	CONSTRAINT "pemakaian_voucher_company_id_promo_id_pk" PRIMARY KEY("company_id","promo_id")
);
--> statement-breakpoint
ALTER TABLE "open_bills" ADD COLUMN "kanal" text DEFAULT 'toko' NOT NULL;--> statement-breakpoint
ALTER TABLE "open_bills" ADD COLUMN "komisi_persen" numeric DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "pos" jsonb;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "pos" jsonb;--> statement-breakpoint
ALTER TABLE "aturan_kasir" ADD CONSTRAINT "aturan_kasir_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_poin" ADD CONSTRAINT "mutasi_poin_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_poin" ADD CONSTRAINT "mutasi_poin_member_id_customers_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_poin" ADD CONSTRAINT "mutasi_poin_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pemakaian_voucher" ADD CONSTRAINT "pemakaian_voucher_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "aturan_kasir_waktu_idx" ON "aturan_kasir" USING btree ("company_id","waktu");--> statement-breakpoint
CREATE INDEX "mutasi_poin_member_idx" ON "mutasi_poin" USING btree ("company_id","member_id","waktu");