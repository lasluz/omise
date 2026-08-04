import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20260804002502 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "product_lead_time" ("id" text not null, "lead_time_days" integer not null, "note" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "product_lead_time_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_lead_time_deleted_at" ON "product_lead_time" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "product_lead_time" cascade;`);
  }

}
