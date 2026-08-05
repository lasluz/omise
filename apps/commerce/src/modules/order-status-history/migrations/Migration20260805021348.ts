import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20260805021348 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "order_status_change" ("id" text not null, "order_id" text not null, "from_status" text null, "to_status" text not null, "actor_id" text null, "source" text not null, "reason" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "order_status_change_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_order_status_change_deleted_at" ON "order_status_change" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "order_status_change" cascade;`);
  }

}
