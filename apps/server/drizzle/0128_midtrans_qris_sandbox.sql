CREATE TABLE "akun_qris" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"merchant" text NOT NULL,
	"dibuat" timestamp with time zone DEFAULT now() NOT NULL,
	"kunci" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cabang_qris" (
	"branch_id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"akun_id" uuid NOT NULL,
	"aktif" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pembayaran_meja" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"akun_id" uuid NOT NULL,
	"status" text NOT NULL,
	"nominal" bigint NOT NULL,
	"snapshot" jsonb NOT NULL,
	"cadangan" jsonb NOT NULL,
	"qr_url" text,
	"transaksi" text,
	"berakhir" timestamp with time zone NOT NULL,
	"cek_lagi" timestamp with time zone DEFAULT now() NOT NULL,
	"sale_id" uuid,
	"diterima_pada" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "akun_qris" ADD CONSTRAINT "akun_qris_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cabang_qris" ADD CONSTRAINT "cabang_qris_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cabang_qris" ADD CONSTRAINT "cabang_qris_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cabang_qris" ADD CONSTRAINT "cabang_qris_akun_id_akun_qris_id_fk" FOREIGN KEY ("akun_id") REFERENCES "public"."akun_qris"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pembayaran_meja" ADD CONSTRAINT "pembayaran_meja_id_pesanan_meja_qr_id_fk" FOREIGN KEY ("id") REFERENCES "public"."pesanan_meja_qr"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pembayaran_meja" ADD CONSTRAINT "pembayaran_meja_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pembayaran_meja" ADD CONSTRAINT "pembayaran_meja_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pembayaran_meja" ADD CONSTRAINT "pembayaran_meja_akun_id_akun_qris_id_fk" FOREIGN KEY ("akun_id") REFERENCES "public"."akun_qris"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pembayaran_meja" ADD CONSTRAINT "pembayaran_meja_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pembayaran_meja_cek" ON "pembayaran_meja" USING btree ("status","cek_lagi");--> statement-breakpoint
CREATE UNIQUE INDEX "pembayaran_meja_sale" ON "pembayaran_meja" USING btree ("sale_id");