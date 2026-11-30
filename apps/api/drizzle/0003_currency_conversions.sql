CREATE TABLE IF NOT EXISTS "currency_conversions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"from_currency" "currency" NOT NULL,
	"to_currency" "currency" NOT NULL,
	"from_amount" numeric(14, 2) NOT NULL,
	"to_amount" numeric(14, 2) NOT NULL,
	"zig_per_usd" numeric(18, 8) NOT NULL,
	"converted_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "currency_conversions" ADD CONSTRAINT "currency_conversions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "conversion_user_created_idx" ON "currency_conversions" USING btree ("user_id","created_at");