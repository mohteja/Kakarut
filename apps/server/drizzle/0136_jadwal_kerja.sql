CREATE TABLE "jadwal_kerja" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"tanggal" date NOT NULL,
	"libur" boolean DEFAULT false NOT NULL,
	"shift_id" uuid,
	"nama_shift" text,
	"jam_mulai" text,
	"jam_selesai" text,
	"toleransi_telat_menit" integer,
	"diubah_oleh" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jadwal_kerja_isi" CHECK (("jadwal_kerja"."libur" and "jadwal_kerja"."jam_mulai" is null and "jadwal_kerja"."jam_selesai" is null and "jadwal_kerja"."nama_shift" is null and "jadwal_kerja"."toleransi_telat_menit" is null)
        or (not "jadwal_kerja"."libur" and "jadwal_kerja"."jam_mulai" is not null and "jadwal_kerja"."jam_selesai" is not null and "jadwal_kerja"."nama_shift" is not null and "jadwal_kerja"."toleransi_telat_menit" is not null))
);
--> statement-breakpoint
CREATE TABLE "shift_kerja" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"nama" text NOT NULL,
	"jam_mulai" text NOT NULL,
	"jam_selesai" text NOT NULL,
	"toleransi_telat_menit" integer DEFAULT 0 NOT NULL,
	"aktif" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shift_kerja_jam" CHECK ("shift_kerja"."jam_mulai" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and "shift_kerja"."jam_selesai" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	CONSTRAINT "shift_kerja_toleransi" CHECK ("shift_kerja"."toleransi_telat_menit" between 0 and 240)
);
--> statement-breakpoint
ALTER TABLE "jadwal_kerja" ADD CONSTRAINT "jadwal_kerja_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jadwal_kerja" ADD CONSTRAINT "jadwal_kerja_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jadwal_kerja" ADD CONSTRAINT "jadwal_kerja_shift_id_shift_kerja_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shift_kerja"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jadwal_kerja" ADD CONSTRAINT "jadwal_kerja_diubah_oleh_users_id_fk" FOREIGN KEY ("diubah_oleh") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_kerja" ADD CONSTRAINT "shift_kerja_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "jadwal_kerja_company_user_tanggal_uq" ON "jadwal_kerja" USING btree ("company_id","user_id","tanggal");--> statement-breakpoint
CREATE INDEX "jadwal_kerja_company_tanggal_idx" ON "jadwal_kerja" USING btree ("company_id","tanggal");--> statement-breakpoint
CREATE INDEX "shift_kerja_company_idx" ON "shift_kerja" USING btree ("company_id");