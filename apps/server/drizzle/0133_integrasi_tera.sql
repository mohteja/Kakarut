CREATE TABLE "antrean_tera" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"urutan" integer NOT NULL,
	"jenis" text NOT NULL,
	"isi" jsonb NOT NULL,
	"status" text DEFAULT 'menunggu' NOT NULL,
	"percobaan" integer DEFAULT 0 NOT NULL,
	"coba_lagi" timestamp with time zone DEFAULT now() NOT NULL,
	"galat" text,
	"balasan" jsonb,
	"dibuat" timestamp with time zone DEFAULT now() NOT NULL,
	"terkirim" timestamp with time zone,
	CONSTRAINT "antrean_tera_status" CHECK ("antrean_tera"."status" in ('menunggu','terkirim','ditolak')),
	CONSTRAINT "antrean_tera_jenis" CHECK ("antrean_tera"."jenis" in ('jual','refund','batal','hapus','pulih'))
);
--> statement-breakpoint
CREATE TABLE "sambungan_tera" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"kunci" text NOT NULL,
	"petunjuk" text NOT NULL,
	"nama_tera" text NOT NULL,
	"disambung_oleh" uuid NOT NULL,
	"disambung_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"terakhir_sukses" timestamp with time zone,
	"galat" text,
	"galat_pada" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "antrean_tera" ADD CONSTRAINT "antrean_tera_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sambungan_tera" ADD CONSTRAINT "sambungan_tera_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "antrean_tera_urutan" ON "antrean_tera" USING btree ("company_id","sale_id","urutan");--> statement-breakpoint
CREATE INDEX "antrean_tera_jatuh_tempo" ON "antrean_tera" USING btree ("status","coba_lagi");--> statement-breakpoint
CREATE INDEX "antrean_tera_riwayat" ON "antrean_tera" USING btree ("company_id","dibuat");