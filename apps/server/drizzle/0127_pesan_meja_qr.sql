CREATE TABLE "pesanan_meja_qr" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meja_id" uuid NOT NULL,
	"shift_id" uuid NOT NULL,
	"ref" uuid NOT NULL,
	"items" jsonb NOT NULL,
	"status" text DEFAULT 'menunggu' NOT NULL,
	"waktu" timestamp with time zone DEFAULT now() NOT NULL,
	"bill_id" uuid
);
--> statement-breakpoint
ALTER TABLE "meja" ADD COLUMN "qr_token" uuid;--> statement-breakpoint
ALTER TABLE "open_bill_items" ADD COLUMN "dari_qr" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pesanan_meja_qr" ADD CONSTRAINT "pesanan_meja_qr_meja_id_meja_id_fk" FOREIGN KEY ("meja_id") REFERENCES "public"."meja"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pesanan_meja_qr" ADD CONSTRAINT "pesanan_meja_qr_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pesanan_meja_qr" ADD CONSTRAINT "pesanan_meja_qr_bill_id_open_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."open_bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pesanan_qr_meja_ref" ON "pesanan_meja_qr" USING btree ("meja_id","ref");--> statement-breakpoint
CREATE INDEX "pesanan_qr_shift_status" ON "pesanan_meja_qr" USING btree ("shift_id","status");--> statement-breakpoint
ALTER TABLE "meja" ADD CONSTRAINT "meja_qr_token_unique" UNIQUE("qr_token");