CREATE TYPE "public"."kas_jenis" AS ENUM('masuk', 'keluar');--> statement-breakpoint
CREATE TABLE "kas_shift" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"shift_id" uuid NOT NULL,
	"jenis" "kas_jenis" NOT NULL,
	"nominal" numeric(14, 2) NOT NULL,
	"keterangan" text NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "kas_shift" ADD CONSTRAINT "kas_shift_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kas_shift" ADD CONSTRAINT "kas_shift_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kas_shift" ADD CONSTRAINT "kas_shift_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kas_shift" ADD CONSTRAINT "kas_shift_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "kas_shift_shift_idx" ON "kas_shift" USING btree ("shift_id");