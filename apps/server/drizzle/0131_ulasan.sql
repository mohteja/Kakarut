CREATE TABLE "ulasan" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"rating" integer NOT NULL,
	"komentar" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ditindaklanjuti_at" timestamp with time zone,
	"ditindaklanjuti_oleh" uuid,
	"catatan_tindak_lanjut" text,
	CONSTRAINT "ulasan_rating_ck" CHECK ("ulasan"."rating" BETWEEN 1 AND 5)
);
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "ulasan_aktif" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Dipisah sengaja: ADD COLUMN dengan DEFAULT volatil (gen_random_uuid) menulis
-- ulang SELURUH tabel sales dan mengisi nota lama. Tanpa default, ADD COLUMN
-- cuma mengubah katalog; default baru berlaku untuk nota yang lahir sesudahnya.
ALTER TABLE "sales" ADD COLUMN "ulasan_kode" uuid;--> statement-breakpoint
ALTER TABLE "sales" ALTER COLUMN "ulasan_kode" SET DEFAULT gen_random_uuid();--> statement-breakpoint
ALTER TABLE "ulasan" ADD CONSTRAINT "ulasan_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ulasan" ADD CONSTRAINT "ulasan_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ulasan" ADD CONSTRAINT "ulasan_ditindaklanjuti_oleh_users_id_fk" FOREIGN KEY ("ditindaklanjuti_oleh") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ulasan_sale_uq" ON "ulasan" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "ulasan_company_idx" ON "ulasan" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_ulasan_kode_uq" ON "sales" USING btree ("ulasan_kode");