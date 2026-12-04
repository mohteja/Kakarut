ALTER TYPE "public"."metode_bayar" ADD VALUE 'campuran';--> statement-breakpoint
CREATE TABLE "kas_shift" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shift_id" uuid NOT NULL,
	"client_ref" uuid NOT NULL,
	"jenis" text NOT NULL,
	"nominal" numeric(14, 2) NOT NULL,
	"alasan" text NOT NULL,
	"user_id" uuid NOT NULL,
	"waktu" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kas_shift_valid" CHECK ("kas_shift"."nominal" > 0 and "kas_shift"."jenis" in ('masuk','keluar'))
);
--> statement-breakpoint
CREATE TABLE "refund_payments" (
	"refund_id" uuid NOT NULL,
	"metode" "metode_bayar" NOT NULL,
	"nominal" numeric(14, 2) NOT NULL,
	CONSTRAINT "refund_payments_refund_id_metode_pk" PRIMARY KEY("refund_id","metode")
);
--> statement-breakpoint
CREATE TABLE "sale_payments" (
	"sale_id" uuid NOT NULL,
	"metode" "metode_bayar" NOT NULL,
	"nominal" numeric(14, 2) NOT NULL,
	CONSTRAINT "sale_payments_sale_id_metode_pk" PRIMARY KEY("sale_id","metode"),
	CONSTRAINT "sale_payment_valid" CHECK ("sale_payments"."nominal" > 0)
);
--> statement-breakpoint
ALTER TABLE "kas_shift" ADD CONSTRAINT "kas_shift_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kas_shift" ADD CONSTRAINT "kas_shift_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_payments" ADD CONSTRAINT "refund_payments_refund_id_sale_refunds_id_fk" FOREIGN KEY ("refund_id") REFERENCES "public"."sale_refunds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "kas_shift_ref_uq" ON "kas_shift" USING btree ("shift_id","client_ref");