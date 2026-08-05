import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20260805022754 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "onvo_payment" drop constraint if exists "onvo_payment_payment_intent_id_unique";`);
    this.addSql(`alter table if exists "onvo_event" drop constraint if exists "onvo_event_event_key_unique";`);
    this.addSql(`create table if not exists "onvo_event" ("id" text not null, "event_key" text not null, "type" text not null, "payment_intent_id" text null, "order_id" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "onvo_event_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_onvo_event_event_key_unique" ON "onvo_event" ("event_key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_onvo_event_deleted_at" ON "onvo_event" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "onvo_payment" ("id" text not null, "order_id" text not null, "payment_intent_id" text not null, "amount_minor" numeric not null, "currency_code" text not null, "status" text not null, "last_event_type" text null, "raw_amount_minor" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "onvo_payment_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_onvo_payment_payment_intent_id_unique" ON "onvo_payment" ("payment_intent_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_onvo_payment_deleted_at" ON "onvo_payment" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "onvo_event" cascade;`);

    this.addSql(`drop table if exists "onvo_payment" cascade;`);
  }

}
