CREATE TABLE "biaya" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid,
	"client_ref" uuid NOT NULL,
	"kategori" text NOT NULL,
	"nama" text NOT NULL,
	"nominal" numeric(14, 2) NOT NULL,
	"bulan" date NOT NULL,
	"jumlah_bulan" integer DEFAULT 1 NOT NULL,
	"tanggal" date,
	"catatan" text,
	"rutin_id" uuid,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "biaya_valid" CHECK ("biaya"."nominal" > 0 and extract(day from "biaya"."bulan") = 1 and "biaya"."jumlah_bulan" between 1 and 36 and "biaya"."kategori" in ('sewa','listrik_air','gas_bbm','internet_telepon','perawatan','kebersihan','pemasaran','transportasi','perlengkapan','pajak_retribusi','lainnya'))
);
--> statement-breakpoint
CREATE TABLE "biaya_rutin" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid,
	"kategori" text NOT NULL,
	"nama" text NOT NULL,
	"nominal_perkiraan" numeric(14, 2) DEFAULT 0 NOT NULL,
	"aktif" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "biaya_rutin_valid" CHECK ("biaya_rutin"."nominal_perkiraan" >= 0 and "biaya_rutin"."kategori" in ('sewa','listrik_air','gas_bbm','internet_telepon','perawatan','kebersihan','pemasaran','transportasi','perlengkapan','pajak_retribusi','lainnya'))
);
--> statement-breakpoint
ALTER TABLE "kas_shift" ADD COLUMN "jenis_keluar" text;--> statement-breakpoint
ALTER TABLE "kas_shift" ADD COLUMN "kategori_biaya" text;--> statement-breakpoint
ALTER TABLE "biaya" ADD CONSTRAINT "biaya_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "biaya" ADD CONSTRAINT "biaya_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "biaya" ADD CONSTRAINT "biaya_rutin_id_biaya_rutin_id_fk" FOREIGN KEY ("rutin_id") REFERENCES "public"."biaya_rutin"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "biaya" ADD CONSTRAINT "biaya_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "biaya_rutin" ADD CONSTRAINT "biaya_rutin_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "biaya_rutin" ADD CONSTRAINT "biaya_rutin_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "biaya_ref_uq" ON "biaya" USING btree ("company_id","client_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "biaya_rutin_bulan_uq" ON "biaya" USING btree ("rutin_id","bulan");--> statement-breakpoint
CREATE INDEX "biaya_company_bulan_idx" ON "biaya" USING btree ("company_id","bulan");--> statement-breakpoint
CREATE INDEX "biaya_rutin_company_idx" ON "biaya_rutin" USING btree ("company_id");--> statement-breakpoint
ALTER TABLE "kas_shift" ADD CONSTRAINT "kas_shift_jenis_keluar" CHECK ("kas_shift"."jenis_keluar" is null or ("kas_shift"."jenis" = 'keluar' and "kas_shift"."jenis_keluar" in ('biaya','setoran')));--> statement-breakpoint
ALTER TABLE "kas_shift" ADD CONSTRAINT "kas_shift_kategori_biaya" CHECK (("kas_shift"."kategori_biaya" is null) = ("kas_shift"."jenis_keluar" is distinct from 'biaya'));