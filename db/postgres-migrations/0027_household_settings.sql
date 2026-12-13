ALTER TABLE "households" ADD COLUMN "time_zone" text;--> statement-breakpoint
ALTER TABLE "households" ADD COLUMN "locale" text;--> statement-breakpoint
ALTER TABLE "households" ADD COLUMN "paper_size" text;--> statement-breakpoint
ALTER TABLE "households" ADD CONSTRAINT "households_paper_size_check" CHECK ("households"."paper_size" in ('a4', 'letter'));