ALTER TABLE "plan_setups" ADD COLUMN "same_breakfast" boolean;--> statement-breakpoint
ALTER TABLE "plan_slots" ADD COLUMN "reasons" jsonb;--> statement-breakpoint
ALTER TABLE "plan_slots" ADD COLUMN "skip" text;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "warnings" jsonb;