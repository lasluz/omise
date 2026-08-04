import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20260804184049 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "price_change" ("id" text not null, "variant_id" text not null, "variant_sku" text null, "tier" text not null, "price_list_id" text null, "currency_code" text not null, "previous_amount" numeric null, "new_amount" numeric null, "changed_by" text null, "source" text not null, "raw_previous_amount" jsonb null, "raw_new_amount" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "price_change_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_price_change_deleted_at" ON "price_change" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "price_change" cascade;`);
  }

}
