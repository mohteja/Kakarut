CREATE INDEX "mutasi_poin_sale_idx" ON "mutasi_poin" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "open_bills_sale_idx" ON "open_bills" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "pesanan_qr_sale" ON "pesanan_meja_qr" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "productions_asal_ing_idx" ON "productions" USING btree ("asal_branch_id","ingredient_id");--> statement-breakpoint
CREATE INDEX "productions_dari_branch_idx" ON "productions" USING btree ("dari_branch_id");--> statement-breakpoint
CREATE INDEX "productions_company_faktur_idx" ON "productions" USING btree ("company_id","faktur_id");--> statement-breakpoint
CREATE INDEX "sale_consumptions_sale_idx" ON "sale_consumptions" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "sync_commands_created_idx" ON "sync_commands" USING btree ("created_at");