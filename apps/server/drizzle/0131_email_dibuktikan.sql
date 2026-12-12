ALTER TABLE "users" ADD COLUMN "email_dibuktikan_at" timestamp with time zone;--> statement-breakpoint
-- Akun yang sudah ada dianggap terbukti (perilaku lama dipertahankan); hanya
-- akun buatan tenant SESUDAH migrasi ini yang mulai tanpa bukti.
UPDATE "users" SET "email_dibuktikan_at" = "email_verified_at" WHERE "email_verified_at" IS NOT NULL;
