CREATE TABLE "kanal_ojol" (
	"company_id" uuid NOT NULL,
	"kanal" text NOT NULL,
	"aktif" boolean DEFAULT false NOT NULL,
	"komisi_persen" numeric(5, 2) DEFAULT 20 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kanal_ojol_company_id_kanal_pk" PRIMARY KEY("company_id","kanal"),
	CONSTRAINT "kanal_ojol_kanal_ck" CHECK ("kanal_ojol"."kanal" IN ('gofood', 'grabfood', 'shopeefood')),
	CONSTRAINT "kanal_ojol_komisi_ck" CHECK ("kanal_ojol"."komisi_persen" >= 0 AND "kanal_ojol"."komisi_persen" <= 100)
);
--> statement-breakpoint
CREATE TABLE "menu_harga_kanal" (
	"menu_id" uuid NOT NULL,
	"kanal" text NOT NULL,
	"harga" numeric(12, 2) NOT NULL,
	CONSTRAINT "menu_harga_kanal_menu_id_kanal_pk" PRIMARY KEY("menu_id","kanal"),
	CONSTRAINT "menu_harga_kanal_kanal_ck" CHECK ("menu_harga_kanal"."kanal" IN ('gofood', 'grabfood', 'shopeefood')),
	CONSTRAINT "menu_harga_kanal_harga_ck" CHECK ("menu_harga_kanal"."harga" >= 0)
);
--> statement-breakpoint
ALTER TABLE "open_bills" ADD COLUMN "kanal" text DEFAULT 'langsung' NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "kanal" text DEFAULT 'langsung' NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "komisi_persen" numeric(5, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "kanal_ojol" ADD CONSTRAINT "kanal_ojol_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_harga_kanal" ADD CONSTRAINT "menu_harga_kanal_menu_id_menus_id_fk" FOREIGN KEY ("menu_id") REFERENCES "public"."menus"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "open_bills" ADD CONSTRAINT "open_bills_kanal_ck" CHECK ("open_bills"."kanal" IN ('langsung', 'gofood', 'grabfood', 'shopeefood'));--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_kanal_ck" CHECK ("sales"."kanal" IN ('langsung', 'gofood', 'grabfood', 'shopeefood'));--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_komisi_ck" CHECK ("sales"."komisi_persen" >= 0 AND "sales"."komisi_persen" <= 100);