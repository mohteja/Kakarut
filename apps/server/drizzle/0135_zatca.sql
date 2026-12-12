CREATE TABLE "zatca_dokumen" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"jenis" text NOT NULL,
	"nomor" text NOT NULL,
	"icv" integer NOT NULL,
	"hash" text NOT NULL,
	"pih" text NOT NULL,
	"xml" text NOT NULL,
	"qr" text NOT NULL,
	"total" numeric(16, 2) NOT NULL,
	"vat" numeric(16, 2) NOT NULL,
	"tarif" numeric(5, 2) NOT NULL,
	"status" text DEFAULT 'menunggu' NOT NULL,
	"percobaan" integer DEFAULT 0 NOT NULL,
	"coba_lagi" timestamp with time zone DEFAULT now() NOT NULL,
	"galat" text,
	"catatan" jsonb,
	"terbit" timestamp with time zone NOT NULL,
	"dilaporkan" timestamp with time zone,
	CONSTRAINT "zatca_dokumen_status" CHECK ("zatca_dokumen"."status" in ('menunggu','dilaporkan','ditolak')),
	CONSTRAINT "zatca_dokumen_jenis" CHECK ("zatca_dokumen"."jenis" in ('faktur','nota_kredit')),
	CONSTRAINT "zatca_dokumen_icv" CHECK ("zatca_dokumen"."icv" >= 1)
);
--> statement-breakpoint
CREATE TABLE "zatca_unit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"status" text DEFAULT 'draf' NOT NULL,
	"lingkungan" text NOT NULL,
	"penjual" jsonb NOT NULL,
	"kunci" text NOT NULL,
	"csr" text NOT NULL,
	"sertifikat" text,
	"rahasia" text,
	"sertifikat_sampai" timestamp with time zone,
	"icv" integer DEFAULT 0 NOT NULL,
	"hash_terakhir" text NOT NULL,
	"galat" text,
	"galat_pada" timestamp with time zone,
	"diaktifkan_pada" timestamp with time zone,
	"dibuat" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "zatca_unit_status" CHECK ("zatca_unit"."status" in ('draf','aktif')),
	CONSTRAINT "zatca_unit_lingkungan" CHECK ("zatca_unit"."lingkungan" in ('sandbox','simulation','production')),
	CONSTRAINT "zatca_unit_icv" CHECK ("zatca_unit"."icv" >= 0)
);
--> statement-breakpoint
ALTER TABLE "zatca_dokumen" ADD CONSTRAINT "zatca_dokumen_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zatca_dokumen" ADD CONSTRAINT "zatca_dokumen_unit_id_zatca_unit_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."zatca_unit"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zatca_unit" ADD CONSTRAINT "zatca_unit_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zatca_unit" ADD CONSTRAINT "zatca_unit_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "zatca_dokumen_urutan" ON "zatca_dokumen" USING btree ("unit_id","icv");--> statement-breakpoint
CREATE INDEX "zatca_dokumen_jatuh_tempo" ON "zatca_dokumen" USING btree ("status","coba_lagi");--> statement-breakpoint
CREATE INDEX "zatca_dokumen_nota" ON "zatca_dokumen" USING btree ("company_id","sale_id");--> statement-breakpoint
CREATE INDEX "zatca_dokumen_riwayat" ON "zatca_dokumen" USING btree ("company_id","terbit");--> statement-breakpoint
CREATE UNIQUE INDEX "zatca_unit_cabang" ON "zatca_unit" USING btree ("branch_id");--> statement-breakpoint
CREATE INDEX "zatca_unit_perusahaan" ON "zatca_unit" USING btree ("company_id");