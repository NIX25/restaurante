// Mesas de Donde los Grillos (pedido de Kevin, plan 06): datos del negocio, no código de la plataforma.

export interface TableSeed {
  number: number;
  label: string;
  zone: string;
  /** Orden de la zona en la pantalla. */
  sort: number;
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

export const dlgTables: readonly TableSeed[] = [
  ...range(1, 6).map((n) => ({ number: n, label: `Mesa ${n}`, zone: 'Adentro', sort: 1 })),
  ...range(7, 10).map((n) => ({ number: n, label: `Mesa ${n}`, zone: 'Afuera', sort: 2 })),
  ...range(1, 2).map((n) => ({ number: n, label: `Billar ${n}`, zone: 'Billar', sort: 3 })),
];

export interface TimedResourceSeed {
  name: string;
  /** Nombre de la mesa donde se muestra. */
  table: string;
  hourlyRate: string;
  blockMinutes: number[];
  graceMinutes: number;
}

/** Billar de Donde los Grillos: Q35 la hora, bloques de media hora y una hora, 10 min de tolerancia. */
export const dlgTimedResources: readonly TimedResourceSeed[] = [1, 2].map((n) => ({
  name: `Billar ${n}`,
  table: `Billar ${n}`,
  hourlyRate: '35.00',
  blockMinutes: [30, 60],
  graceMinutes: 10,
}));

/** Combos que incluyen billar y cuántos minutos. */
export const dlgTimerComboRules: readonly { combo: string; minutes: number }[] = [
  { combo: 'Combo Billar', minutes: 60 },
];

/** Tema de Donde los Grillos (el mismo que tenía en la plataforma; el logo está en public/). */
export const dlgTheme = {
  logo: '/brand/dlg/logo.png',
  accent: '#9A4A28',
  accentSoft: '#E8A57E',
  accentWash: '#F0B48C',
};
