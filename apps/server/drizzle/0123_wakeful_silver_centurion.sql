ALTER TABLE "sales" ADD COLUMN "diskon_kategori" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "diskon_catatan" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "diskon_disetujui_oleh" uuid;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_diskon_disetujui_oleh_users_id_fk" FOREIGN KEY ("diskon_disetujui_oleh") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;