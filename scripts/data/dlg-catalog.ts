/**
 * Catalogo de desarrollo de "Donde los Grillos" (vault/reference/menu-dlg.md, plan 04 §6).
 * Un producto por nombre y precio; sabor, carne o tipo de cafe van en la nota del pedido.
 * El billar (Q35/hora) no es producto: sale de `time_blocks` del modulo timer (aun no existe).
 */

export type CatalogArea = 'Cocina' | 'Barra';

export interface CatalogProduct {
  name: string;
  /** Quetzales con dos decimales, como string (numeric(12,2)). */
  price: string;
  category: 'food' | 'drinks';
  area: CatalogArea;
}

export interface CatalogCombo {
  name: string;
  price: string;
  /** Por defecto comida; el cubetazo va con las bebidas. */
  category?: 'food' | 'drinks';
  items: { product: string; quantity: number }[];
  /** Partes a elegir al pedir; la primera opción viene prellenada. */
  choices?: { label: string; quantity: number; products: string[] }[];
}

export interface Catalog {
  products: CatalogProduct[];
  combos: CatalogCombo[];
}

const food = (name: string, price: string): CatalogProduct => ({
  name,
  price,
  category: 'food',
  area: 'Cocina',
});

const drink = (name: string, price: string): CatalogProduct => ({
  name,
  price,
  category: 'drinks',
  area: 'Barra',
});

/** Un cubetazo son 5 cervezas que el cliente reparte entre Gallo y Cabro. */
const bucketBeers = { label: 'Cervezas', quantity: 5, products: ['Gallo', 'Cabro'] };

const cocktails = [
  'Blue Lagoon',
  'Mojito',
  'Cuba Libre',
  'Vodka Citrus',
  'Vodka Mango',
  'Mango Loco',
  'Paloma Tamarindo',
  'Inditas preparadas',
  'Ron Botrán 12 a las rocas',
];

export const dlgCatalog: Catalog = {
  products: [
    // Platos fuertes (todos con papas fritas)
    food('Carne Asada', '40.00'),
    food('Quesadillas', '35.00'),
    food('Dogo Don Grillo', '35.00'),
    food('Dogo Cheese', '35.00'),
    food('Chili Dogo', '35.00'),
    food('Alitas BBQ 6', '45.00'),
    food('Alitas BBQ 10', '69.00'),
    food('Alitas BBQ 15', '95.00'),
    food('Hamburguesa Clásica', '30.00'),
    food('Quesoburguesa', '35.00'),
    food("Peter's Burger", '35.00'),
    food("Peter's Burger Doble", '45.00'),
    food('La Mera Burger', '40.00'),
    food('Chipotle Burger', '40.00'),
    // Boquitas
    food('Papa Supreme', '25.00'),
    food('Papa Chili Beans', '30.00'),
    food('Nachos Supreme', '25.00'),
    food('Nachos Chili Beans', '30.00'),
    food('Salchipapas', '30.00'),
    food('Tacos', '35.00'),
    // Desayunos y extras
    food('Desayuno Santacruceño', '25.00'),
    food('Desayuno de la Casa', '30.00'),
    food('Panqueques con fruta', '25.00'),
    food('Waffle con fruta', '25.00'),
    food('Extra Nutella', '5.00'),
    food('Extra fruta', '5.00'),
    food('Extra longaniza', '5.00'),
    food('Tortilla extra (3)', '2.00'),
    food('Topping extra', '3.00'),
    // Cafe y espresso
    drink('Espresso', '10.00'),
    drink('Americano', '10.00'),
    drink('Café con leche', '10.00'),
    drink('Cappuccino', '12.00'),
    drink('Moca', '12.00'),
    drink('Caramel Macchiato', '12.00'),
    drink('Café frío', '16.00'),
    drink('Chocolate', '12.00'),
    drink('Té', '12.00'),
    drink('Té con leche', '12.00'),
    // Sodas y naturales
    drink('Naranjada con soda (botella)', '10.00'),
    drink('Limonada con soda (botella)', '10.00'),
    drink('Orange Tiki', '10.00'),
    drink('Mineral', '10.00'),
    drink('Naranjada natural', '15.00'),
    drink('Limonada natural', '15.00'),
    drink('Jarritos', '16.00'),
    drink('Té frío', '12.00'),
    drink('Agua pura', '8.00'),
    drink('Mineral preparada', '16.00'),
    drink('Coca Cola', '12.00'),
    // Cervezas
    drink('Gallo', '13.00'),
    drink('Cabro', '13.00'),
    drink('Montecarlo', '18.00'),
    drink('Heineken', '20.00'),
    drink('Dorada Draft', '18.00'),
    // Cocktails
    ...cocktails.map((name) => drink(name, '25.00')),
  ],
  combos: [
    { name: 'Cubetazo', price: '60.00', category: 'drinks', items: [], choices: [bucketBeers] },
    {
      name: 'Combo Grillo',
      price: '85.00',
      items: [{ product: 'Alitas BBQ 6', quantity: 1 }],
      choices: [bucketBeers],
    },
    {
      // La hora de billar del combo la agrega el modulo timer (timer_combo_rules).
      name: 'Combo Billar',
      price: '120.00',
      items: [{ product: 'Alitas BBQ 10', quantity: 1 }],
      choices: [bucketBeers],
    },
  ],
};
