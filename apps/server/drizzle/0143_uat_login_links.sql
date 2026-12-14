CREATE TABLE "uat_login_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token" text NOT NULL,
	"label" text NOT NULL,
	"company_id" uuid NOT NULL,
	"role" "user_role" NOT NULL,
	"branch_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "uat_login_links_token_unique" UNIQUE("token"),
	CONSTRAINT "uat_login_links_cashier_branch_ck" CHECK ("uat_login_links"."role"::text NOT IN ('cashier','tim','kitchen','bar') OR "uat_login_links"."branch_id" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "uat_login_links" ADD CONSTRAINT "uat_login_links_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uat_login_links" ADD CONSTRAINT "uat_login_links_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uat_login_links" ADD CONSTRAINT "uat_login_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "uat_login_links_company_idx" ON "uat_login_links" USING btree ("company_id");