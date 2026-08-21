import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20260821231153 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "produce_classification" drop constraint if exists "produce_classification_cabys_code_unique";`);
    this.addSql(`create table if not exists "produce_classification" ("id" text not null, "cabys_code" text null, "cabys_name" text null, "tax_bracket" text check ("tax_bracket" in ('reduced', 'general')) null, "category" text check ("category" in ('frutas', 'verduras', 'hierbas', 'tuberculos', 'hongos')) not null, "is_available" boolean not null default true, "is_archived" boolean not null default false, "is_incomplete" boolean not null default false, "needs_unit_review" boolean not null default true, "source" text check ("source" in ('spreadsheet', 'manual')) not null default 'spreadsheet', "source_row" integer null, "import_notes" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "produce_classification_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_produce_classification_deleted_at" ON "produce_classification" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_produce_classification_cabys_code_unique" ON "produce_classification" ("cabys_code") WHERE cabys_code IS NOT NULL AND deleted_at IS NULL;`);

    // Hand-added, not generated: a CABYS code is either absent or exactly 13
    // digits, and a wrong one is a tax problem rather than a bug (ADR-0012).
    // The importer checks this too; this is the backstop for every other write
    // path. Keep it if a later `db:generate` offers to drop it.
    this.addSql(`alter table "produce_classification" drop constraint if exists "produce_classification_cabys_code_format";`);
    this.addSql(`alter table "produce_classification" add constraint "produce_classification_cabys_code_format" check ("cabys_code" is null or "cabys_code" ~ '^[0-9]{13}$');`);

    this.addSql(`create table if not exists "produce_presentation" ("id" text not null, "unit_of_sale" text check ("unit_of_sale" in ('kilo', 'unidad', 'caja', 'bandeja', 'saco', 'rollo', 'malla')) not null, "pack_size" integer null, "pack_unit" text check ("pack_unit" in ('kilo', 'unidad', 'caja', 'bandeja', 'saco', 'rollo', 'malla')) null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "produce_presentation_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_produce_presentation_deleted_at" ON "produce_presentation" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "produce_classification" cascade;`);

    this.addSql(`drop table if exists "produce_presentation" cascade;`);
  }

}
