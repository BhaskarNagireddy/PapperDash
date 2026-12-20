CREATE SCHEMA "notifications";
--> statement-breakpoint
CREATE TABLE "notifications"."sent_notifications" (
	"dedupe_key" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"kind" text NOT NULL,
	"sent_at" timestamp with time zone NOT NULL
);
