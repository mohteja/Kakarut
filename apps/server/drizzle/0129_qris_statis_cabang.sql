CREATE TABLE "bukti_qr_statis" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"isi" text,
	"sidik" text NOT NULL,
	"diunggah" timestamp with time zone DEFAULT now() NOT NULL,
	"referensi" text,
	"kasir_id" uuid,
	"catatan" text,
	"diputus" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "perubahan_qr_statis" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"email" text NOT NULL,
	"merchant" text NOT NULL,
	"sidik" text NOT NULL,
	"isi" text,
	"aksi" text NOT NULL,
	"status" text NOT NULL,
	"otp" text,
	"percobaan" integer DEFAULT 0 NOT NULL,
	"dibuat" timestamp with time zone DEFAULT now() NOT NULL,
	"diputus" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "pembayaran_meja" ALTER COLUMN "akun_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "pembayaran_meja" ADD COLUMN "versi_statis_id" uuid;--> statement-breakpoint
ALTER TABLE "bukti_qr_statis" ADD CONSTRAINT "bukti_qr_statis_id_pembayaran_meja_id_fk" FOREIGN KEY ("id") REFERENCES "public"."pembayaran_meja"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bukti_qr_statis" ADD CONSTRAINT "bukti_qr_statis_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bukti_qr_statis" ADD CONSTRAINT "bukti_qr_statis_kasir_id_users_id_fk" FOREIGN KEY ("kasir_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perubahan_qr_statis" ADD CONSTRAINT "perubahan_qr_statis_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perubahan_qr_statis" ADD CONSTRAINT "perubahan_qr_statis_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perubahan_qr_statis" ADD CONSTRAINT "perubahan_qr_statis_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bukti_statis_ref" ON "bukti_qr_statis" USING btree ("company_id","referensi");--> statement-breakpoint
CREATE UNIQUE INDEX "bukti_statis_terpakai" ON "bukti_qr_statis" USING btree ("company_id","sidik") WHERE "bukti_qr_statis"."referensi" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "qr_statis_aktif" ON "perubahan_qr_statis" USING btree ("branch_id") WHERE "perubahan_qr_statis"."status" = 'aktif';--> statement-breakpoint
CREATE INDEX "qr_statis_riwayat" ON "perubahan_qr_statis" USING btree ("company_id","branch_id","dibuat");--> statement-breakpoint
ALTER TABLE "pembayaran_meja" ADD CONSTRAINT "pembayaran_meja_versi_statis_id_perubahan_qr_statis_id_fk" FOREIGN KEY ("versi_statis_id") REFERENCES "public"."perubahan_qr_statis"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pembayaran_meja" ADD CONSTRAINT "pembayaran_meja_penyedia" CHECK (num_nonnulls("pembayaran_meja"."akun_id", "pembayaran_meja"."versi_statis_id") = 1);