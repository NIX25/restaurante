import { parseMoneyInput } from '../cash/money-input';

// Formulario de producto del dueño: valida antes de mandar y arma el cuerpo del contrato
// (POST/PATCH /api/core/products). El servidor vuelve a validar todo.

export type Category = 'food' | 'drinks';

export interface ProductDraft {
  name: string;
  price: string;
  category: Category;
  areaId: string;
  isCombo: boolean;
  /** Existencias: solo cuenta si el negocio tiene el módulo; un combo nunca lleva conteo. */
  trackStock: boolean;
  components: { productId: string; quantity: number }[];
  /** Partes a elegir al pedir: "5 Cervezas, Gallo o Cabro" (la primera opción, prellenada). */
  choices: ChoiceDraft[];
}

export interface ChoiceDraft {
  label: string;
  quantity: number;
  productIds: string[];
}

export type DraftErrors = Partial<
  Record<'name' | 'price' | 'areaId' | 'components' | 'choices', string>
>;

export interface NewProductBody {
  name: string;
  price: string;
  category: Category;
  areaId: string | null;
  isCombo: boolean;
  trackStock: boolean;
  comboItems?: { productId: string; quantity: number }[];
  comboChoices?: ChoiceDraft[];
}

export const emptyDraft = (category: Category = 'food'): ProductDraft => ({
  name: '',
  price: '',
  category,
  areaId: '',
  isCombo: false,
  trackStock: false,
  components: [],
  choices: [],
});

export const emptyChoice = (): ChoiceDraft => ({ label: '', quantity: 1, productIds: [] });

function choicesProblem(choices: readonly ChoiceDraft[]): string | undefined {
  for (const choice of choices) {
    if (!choice.label.trim()) return 'Ponle nombre a cada parte a elegir (Cervezas, Salsa…).';
    if (choice.productIds.length < 2) {
      return 'Cada parte a elegir necesita al menos dos opciones; con una sola es una parte fija.';
    }
  }
  return undefined;
}

export function validateDraft(draft: ProductDraft): { body?: NewProductBody; errors: DraftErrors } {
  const errors: DraftErrors = {};
  const name = draft.name.trim();
  if (name.length === 0) errors.name = 'Escribe el nombre como sale en el menú.';
  else if (name.length > 80) errors.name = 'Máximo 80 letras.';
  const price = parseMoneyInput(draft.price);
  if (!price) errors.price = 'Escribe un precio como 35 o 35.50.';
  if (draft.isCombo) {
    if (draft.components.length === 0 && draft.choices.length === 0) {
      errors.components = 'Agrega al menos un producto o una parte a elegir.';
    }
    const choices = choicesProblem(draft.choices);
    if (choices) errors.choices = choices;
  } else if (!draft.areaId) {
    errors.areaId = 'Elige quién lo prepara.';
  }
  if (Object.keys(errors).length > 0 || !price) return { errors };
  return {
    errors,
    body: {
      name,
      price,
      category: draft.category,
      areaId: draft.isCombo ? null : draft.areaId,
      isCombo: draft.isCombo,
      trackStock: draft.trackStock && !draft.isCombo,
      ...(draft.isCombo && draft.components.length > 0 ? { comboItems: draft.components } : {}),
      ...(draft.isCombo && draft.choices.length > 0
        ? {
            comboChoices: draft.choices.map((c) => ({
              label: c.label.trim(),
              quantity: c.quantity,
              productIds: c.productIds,
            })),
          }
        : {}),
    },
  };
}

/** Solo lo que cambió, para PATCH (el contrato exige al menos un campo). */
export function changes<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
): Partial<T> {
  return Object.fromEntries(
    Object.entries(after).filter(([key, value]) => value !== undefined && value !== before[key]),
  ) as Partial<T>;
}
