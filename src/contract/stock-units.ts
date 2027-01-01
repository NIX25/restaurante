// Unidades de uso de un insumo, con su nombre para la interfaz. Las mismas que valida la base.

export const SUPPLY_UNITS = [
  'unidad',
  'onza',
  'tira',
  'libra',
  'gramo',
  'porcion',
  'pieza',
  'rodaja',
  'botella',
] as const;

export type SupplyUnit = (typeof SUPPLY_UNITS)[number];

const names: Record<SupplyUnit, [singular: string, plural: string]> = {
  unidad: ['unidad', 'unidades'],
  onza: ['onza', 'onzas'],
  tira: ['tira', 'tiras'],
  libra: ['libra', 'libras'],
  gramo: ['gramo', 'gramos'],
  porcion: ['porción', 'porciones'],
  pieza: ['pieza', 'piezas'],
  rodaja: ['rodaja', 'rodajas'],
  botella: ['botella', 'botellas'],
};

/** "1 onza", "40 tiras": el nombre de la unidad según la cantidad. */
export function unitName(unit: SupplyUnit, quantity: number): string {
  return names[unit][Math.abs(quantity) === 1 ? 0 : 1];
}

/** "40 tiras", "1 onza". */
export function withUnit(quantity: number, unit: SupplyUnit): string {
  return `${quantity} ${unitName(unit, quantity)}`;
}
