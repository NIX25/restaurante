import type { Catalog } from '../data/dlg-catalog.ts';
import type { TableSeed, TimedResourceSeed } from '../data/dlg-tables.ts';
import type { Executor } from './executor.ts';

export interface BusinessSeed {
  catalog: Catalog;
  tables: readonly TableSeed[];
  timedResources: readonly TimedResourceSeed[];
  timerComboRules: readonly { combo: string; minutes: number }[];
  /** Colores y logo del negocio (ver src/ui/theme/business-theme.ts). */
  theme?: Readonly<Record<string, string>>;
}

export interface SeedResult {
  products: number;
  combos: number;
  tables: number;
  timedResources: number;
}

/**
 * Carga el menú, las mesas y el billar de un negocio recién creado, en una sola transacción.
 * Se niega si el negocio ya tiene productos: nunca duplica ni pisa datos reales.
 */
export class CatalogSeeder {
  readonly #db: Executor;

  constructor(db: Executor) {
    this.#db = db;
  }

  seed(slug: string, data: BusinessSeed): Promise<SeedResult> {
    return this.#db.transaction(async (tx) => {
      const [business] = await tx.query<{ id: string }>(
        'select id from app.businesses where slug = $1',
        [slug],
      );
      if (!business) throw new Error(`No existe el negocio "${slug}"`);
      const [existing] = await tx.query(
        'select 1 from app.products where business_id = $1 limit 1',
        [business.id],
      );
      if (existing)
        throw new Error(`"${slug}" ya tiene productos: la semilla solo corre en un negocio vacío`);

      if (data.theme) {
        await tx.query('update app.businesses set theme = $2::text::jsonb where id = $1', [
          business.id,
          JSON.stringify(data.theme),
        ]);
      }
      const areas = await this.#byName(
        tx,
        'select id, name from app.areas where business_id = $1 and active',
        business.id,
      );
      const categories = await this.#categories(tx, business.id);
      const products = new Map<string, string>();
      for (const p of data.catalog.products) {
        const area = areas.get(p.area);
        if (!area) throw new Error(`Falta el área ${p.area}`);
        const [row] = await tx.query<{ id: string }>(
          `insert into app.products (business_id, name, price, category_id, area_id)
           values ($1, $2, $3, $4, $5) returning id`,
          [business.id, p.name, p.price, categories[p.category], area],
        );
        products.set(p.name, (row as { id: string }).id);
      }
      for (const combo of data.catalog.combos) {
        const [row] = await tx.query<{ id: string }>(
          `insert into app.products (business_id, name, price, category_id, is_combo)
           values ($1, $2, $3, $4, true) returning id`,
          [business.id, combo.name, combo.price, categories[combo.category ?? 'food']],
        );
        const comboId = (row as { id: string }).id;
        products.set(combo.name, comboId);
        for (const item of combo.items) {
          await tx.query(
            'insert into app.combo_items (business_id, combo_id, product_id, quantity) values ($1, $2, $3, $4)',
            [business.id, comboId, this.#product(products, item.product), item.quantity],
          );
        }
        for (const [order, choice] of (combo.choices ?? []).entries()) {
          const [c] = await tx.query<{ id: string }>(
            `insert into app.combo_choices (business_id, combo_id, label, quantity, sort_order)
             values ($1, $2, $3, $4, $5) returning id`,
            [business.id, comboId, choice.label, choice.quantity, order],
          );
          for (const [i, name] of choice.products.entries()) {
            await tx.query(
              `insert into app.combo_choice_options (business_id, choice_id, product_id, sort_order)
               values ($1, $2, $3, $4)`,
              [business.id, (c as { id: string }).id, this.#product(products, name), i],
            );
          }
        }
      }

      const tables = new Map<string, string>();
      for (const t of data.tables) {
        const [row] = await tx.query<{ id: string }>(
          'insert into app.dining_tables (business_id, number, label, zone, sort) values ($1, $2, $3, $4, $5) returning id',
          [business.id, t.number, t.label, t.zone, t.sort],
        );
        tables.set(t.label, (row as { id: string }).id);
      }
      for (const r of data.timedResources) {
        await tx.query(
          `insert into app.timed_resources (business_id, name, table_id, hourly_rate, block_minutes, grace_minutes)
           values ($1, $2, $3, $4, $5, $6)`,
          [
            business.id,
            r.name,
            tables.get(r.table) ?? null,
            r.hourlyRate,
            r.blockMinutes,
            r.graceMinutes,
          ],
        );
      }
      for (const rule of data.timerComboRules) {
        await tx.query(
          'insert into app.timer_combo_rules (business_id, combo_id, minutes) values ($1, $2, $3)',
          [business.id, this.#product(products, rule.combo), rule.minutes],
        );
      }
      return {
        products: data.catalog.products.length,
        combos: data.catalog.combos.length,
        tables: data.tables.length,
        timedResources: data.timedResources.length,
      };
    });
  }

  /** Comida y Bebidas del negocio: las crea si no existen (un alta nueva solo trae "General"). */
  async #categories(tx: Executor, businessId: string): Promise<Record<'food' | 'drinks', string>> {
    const ids: Partial<Record<'food' | 'drinks', string>> = {};
    for (const [key, name, order] of [
      ['food', 'Comida', 0],
      ['drinks', 'Bebidas', 1],
    ] as const) {
      const [found] = await tx.query<{ id: string }>(
        'select id from app.product_categories where business_id = $1 and lower(name) = lower($2) and active',
        [businessId, name],
      );
      const [row] = found
        ? [found]
        : await tx.query<{ id: string }>(
            'insert into app.product_categories (business_id, name, sort_order) values ($1, $2, $3) returning id',
            [businessId, name, order],
          );
      ids[key] = (row as { id: string }).id;
    }
    return ids as Record<'food' | 'drinks', string>;
  }

  async #byName(tx: Executor, query: string, businessId: string): Promise<Map<string, string>> {
    const rows = await tx.query<{ id: string; name: string }>(query, [businessId]);
    return new Map(rows.map((r) => [r.name, r.id]));
  }

  #product(products: ReadonlyMap<string, string>, name: string): string {
    const id = products.get(name);
    if (!id) throw new Error(`El combo usa un producto que no está en el menú: ${name}`);
    return id;
  }
}
