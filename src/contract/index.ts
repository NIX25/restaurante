import type { z } from 'zod';

// Contract shared by API and web: data and Zod only, never Express or React.

export const ROLES = ['owner', 'cashier', 'waiter', 'kitchen', 'bar'] as const;
export type Role = (typeof ROLES)[number];

export const MODULE_IDS = [
  'core',
  'orders',
  'prep',
  'timer',
  'stock',
  'counter',
  'events',
  'recipes',
  'shop',
  'appointments',
  'site',
] as const;
export type ModuleId = (typeof MODULE_IDS)[number];

/** `<moduleId>.<action>`; the prefix is checked by the registry at startup. */
export type PermissionKey = `${string}.${string}`;

export interface MenuEntry {
  label: string;
  path: string;
  /** Permission that makes the entry visible; it must be declared by the same manifest. */
  permission: PermissionKey;
}

export interface ModuleManifest<S extends z.ZodType = z.ZodType> {
  id: ModuleId;
  name: string;
  dependsOn: readonly ModuleId[];
  /** Roles allowed per permission. `owner` is implicit in every permission. */
  permissions: Readonly<Record<PermissionKey, readonly Role[]>>;
  /** Zod schema of this module's business settings. */
  settings: S;
  menu: readonly MenuEntry[];
}

export type * from './dto';
export * from './theme/index';
