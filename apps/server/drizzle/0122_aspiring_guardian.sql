CREATE TABLE "pembatalan_pesanan" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"open_bill_id" uuid,
	"label_bill" text,
	"item" text NOT NULL,
	"nilai" numeric(14, 2) NOT NULL,
	"cakupan" text NOT NULL,
	"kategori" text NOT NULL,
	"catatan" text,
	"kasir_id" uuid,
	"user_id" uuid NOT NULL,
	"disetujui_oleh" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pembatalan_pesanan" ADD CONSTRAINT "pembatalan_pesanan_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pembatalan_pesanan" ADD CONSTRAINT "pembatalan_pesanan_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pembatalan_pesanan" ADD CONSTRAINT "pembatalan_pesanan_kasir_id_users_id_fk" FOREIGN KEY ("kasir_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pembatalan_pesanan" ADD CONSTRAINT "pembatalan_pesanan_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pembatalan_pesanan" ADD CONSTRAINT "pembatalan_pesanan_disetujui_oleh_users_id_fk" FOREIGN KEY ("disetujui_oleh") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pembatalan_pesanan_company_waktu_idx" ON "pembatalan_pesanan" USING btree ("company_id","created_at");