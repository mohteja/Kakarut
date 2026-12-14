ALTER TYPE "public"."metode_bayar" ADD VALUE 'piutang';--> statement-breakpoint
CREATE TABLE "mutasi_piutang" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"branch_id" uuid,
	"sale_id" uuid,
	"nomor" text NOT NULL,
	"perubahan" numeric(14, 2) NOT NULL,
	"jenis" text NOT NULL,
	"metode" "metode_bayar",
	"kas_shift_id" uuid,
	"user_id" uuid,
	"disetujui_oleh" uuid,
	"client_ref" uuid,
	"catatan" text,
	"waktu" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mutasi_piutang_tanda" CHECK (("mutasi_piutang"."jenis" = 'penjualan' AND "mutasi_piutang"."perubahan" > 0) OR ("mutasi_piutang"."jenis" <> 'penjualan' AND "mutasi_piutang"."perubahan" < 0))
);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "batas_piutang" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "mutasi_piutang" ADD CONSTRAINT "mutasi_piutang_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_piutang" ADD CONSTRAINT "mutasi_piutang_member_id_customers_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_piutang" ADD CONSTRAINT "mutasi_piutang_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_piutang" ADD CONSTRAINT "mutasi_piutang_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_piutang" ADD CONSTRAINT "mutasi_piutang_kas_shift_id_kas_shift_id_fk" FOREIGN KEY ("kas_shift_id") REFERENCES "public"."kas_shift"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_piutang" ADD CONSTRAINT "mutasi_piutang_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_piutang" ADD CONSTRAINT "mutasi_piutang_disetujui_oleh_users_id_fk" FOREIGN KEY ("disetujui_oleh") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mutasi_piutang_member_idx" ON "mutasi_piutang" USING btree ("company_id","member_id","waktu");--> statement-breakpoint
CREATE INDEX "mutasi_piutang_sale_idx" ON "mutasi_piutang" USING btree ("sale_id") WHERE "mutasi_piutang"."sale_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "mutasi_piutang_client_ref_uq" ON "mutasi_piutang" USING btree ("company_id","client_ref");