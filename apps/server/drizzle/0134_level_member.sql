CREATE TABLE "pemakaian_promo_ultah" (
	"company_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"tahun" integer NOT NULL,
	"sale_id" uuid NOT NULL,
	CONSTRAINT "pemakaian_promo_ultah_company_id_member_id_tahun_pk" PRIMARY KEY("company_id","member_id","tahun")
);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "tanggal_lahir" date;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "level_kunci" uuid;--> statement-breakpoint
ALTER TABLE "pemakaian_promo_ultah" ADD CONSTRAINT "pemakaian_promo_ultah_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pemakaian_promo_ultah" ADD CONSTRAINT "pemakaian_promo_ultah_member_id_customers_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pemakaian_promo_ultah" ADD CONSTRAINT "pemakaian_promo_ultah_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sales_member_waktu_idx" ON "sales" USING btree ("company_id","customer_id","waktu") WHERE "sales"."customer_id" IS NOT NULL AND "sales"."deleted_at" IS NULL;