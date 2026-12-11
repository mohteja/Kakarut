ALTER TYPE "public"."metode_bayar" ADD VALUE 'dp';--> statement-breakpoint
CREATE TABLE "mutasi_dp_reservasi" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"reservasi_id" uuid NOT NULL,
	"branch_id" uuid,
	"sale_id" uuid,
	"nomor" text NOT NULL,
	"perubahan" numeric(14, 2) NOT NULL,
	"jenis" text NOT NULL,
	"metode" "metode_bayar",
	"kas_shift_id" uuid,
	"user_id" uuid,
	"client_ref" uuid,
	"waktu" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mutasi_dp_tanda" CHECK (("mutasi_dp_reservasi"."jenis" in ('terima','refund') AND "mutasi_dp_reservasi"."perubahan" > 0) OR ("mutasi_dp_reservasi"."jenis" in ('pakai','kembali','hangus') AND "mutasi_dp_reservasi"."perubahan" < 0))
);
--> statement-breakpoint
CREATE TABLE "reservasi" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"meja_id" uuid,
	"nomor" text NOT NULL,
	"nama" text NOT NULL,
	"wa" text NOT NULL,
	"jumlah_orang" integer NOT NULL,
	"waktu" timestamp with time zone NOT NULL,
	"catatan" text,
	"status" text NOT NULL,
	"sumber" text NOT NULL,
	"client_ref" uuid NOT NULL,
	"dibuat_oleh" uuid,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reservasi_status_sah" CHECK ("reservasi"."status" in ('menunggu','dikonfirmasi','datang','batal','tidak_datang')),
	CONSTRAINT "reservasi_orang_sah" CHECK ("reservasi"."jumlah_orang" between 1 and 1000)
);
--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "reservasi_token" uuid;--> statement-breakpoint
ALTER TABLE "mutasi_dp_reservasi" ADD CONSTRAINT "mutasi_dp_reservasi_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_dp_reservasi" ADD CONSTRAINT "mutasi_dp_reservasi_reservasi_id_reservasi_id_fk" FOREIGN KEY ("reservasi_id") REFERENCES "public"."reservasi"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_dp_reservasi" ADD CONSTRAINT "mutasi_dp_reservasi_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_dp_reservasi" ADD CONSTRAINT "mutasi_dp_reservasi_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_dp_reservasi" ADD CONSTRAINT "mutasi_dp_reservasi_kas_shift_id_kas_shift_id_fk" FOREIGN KEY ("kas_shift_id") REFERENCES "public"."kas_shift"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_dp_reservasi" ADD CONSTRAINT "mutasi_dp_reservasi_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservasi" ADD CONSTRAINT "reservasi_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservasi" ADD CONSTRAINT "reservasi_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservasi" ADD CONSTRAINT "reservasi_meja_id_meja_id_fk" FOREIGN KEY ("meja_id") REFERENCES "public"."meja"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservasi" ADD CONSTRAINT "reservasi_dibuat_oleh_users_id_fk" FOREIGN KEY ("dibuat_oleh") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mutasi_dp_reservasi_idx" ON "mutasi_dp_reservasi" USING btree ("reservasi_id","waktu");--> statement-breakpoint
CREATE INDEX "mutasi_dp_sale_idx" ON "mutasi_dp_reservasi" USING btree ("sale_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mutasi_dp_client_ref_uq" ON "mutasi_dp_reservasi" USING btree ("company_id","client_ref");--> statement-breakpoint
CREATE INDEX "reservasi_cabang_waktu_idx" ON "reservasi" USING btree ("branch_id","waktu");--> statement-breakpoint
CREATE INDEX "reservasi_menunggu_idx" ON "reservasi" USING btree ("branch_id") WHERE "reservasi"."status" = 'menunggu';--> statement-breakpoint
CREATE UNIQUE INDEX "reservasi_client_ref_uq" ON "reservasi" USING btree ("company_id","client_ref");--> statement-breakpoint
ALTER TABLE "branches" ADD CONSTRAINT "branches_reservasi_token_unique" UNIQUE("reservasi_token");