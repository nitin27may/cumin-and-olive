CREATE TABLE "plan_slot_sides" (
	"plan_slot_id" integer NOT NULL,
	"recipe_id" integer NOT NULL,
	"person_id" integer NOT NULL,
	"servings" double precision NOT NULL,
	CONSTRAINT "plan_slot_sides_plan_slot_id_recipe_id_person_id_pk" PRIMARY KEY("plan_slot_id","recipe_id","person_id")
);
--> statement-breakpoint
ALTER TABLE "plan_setups" ADD COLUMN "weekday_max_active_min" integer;--> statement-breakpoint
ALTER TABLE "plan_setups" ADD COLUMN "weekend_max_active_min" integer;--> statement-breakpoint
ALTER TABLE "plan_slot_sides" ADD CONSTRAINT "plan_slot_sides_plan_slot_id_plan_slots_id_fk" FOREIGN KEY ("plan_slot_id") REFERENCES "public"."plan_slots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_slot_sides" ADD CONSTRAINT "plan_slot_sides_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_slot_sides" ADD CONSTRAINT "plan_slot_sides_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;