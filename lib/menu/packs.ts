import type { FoodType } from "@/lib/types/db";
import { DEFAULT_DISH_GST, RESTAURANT_SAC } from "@/lib/validation/menu";
import { sizeProductName } from "./sizes";
import { SORT_STEP } from "./sort";

/**
 * Ready-made starter menus, added in one tap during onboarding or from an empty
 * Menu page. They are a starting point: typical dishes at typical Indian prices,
 * which the owner then renames and re-prices to match their own menu card.
 *
 * A dish with `sizes` becomes a main dish (a menu card only) plus one product row
 * per size (docs/RESTAURANTS.md §1.8). Prices are in paise and include GST.
 */

export interface MenuPackSize {
  label: string;
  price_paise: number;
}

export interface MenuPackDish {
  name: string;
  /** Price of a dish without sizes (for a dish with sizes, the lowest size price). */
  price_paise: number;
  food_type: FoodType;
  description?: string;
  /** Two or more sizes, each with its own price. */
  sizes?: MenuPackSize[];
}

export interface MenuPackCategory {
  name: string;
  dishes: MenuPackDish[];
}

export interface MenuPack {
  key: string;
  label: string;
  description: string;
  categories: MenuPackCategory[];
}

/** What every starter dish gets (restaurant GST defaults, docs/RESTAURANTS.md §1.10). The owner confirms GST with their CA. */
export const STARTER_DISH_DEFAULTS = {
  gst_rate: DEFAULT_DISH_GST,
  price_includes_tax: true,
  hsn_code: RESTAURANT_SAC,
  unit_code: "PCS",
  track_inventory: false,
  is_menu_item: true,
  cess_rate: 0,
} as const;

/** Where a starter dish goes: its menu section, kitchen station and place in the section. */
export interface StarterPlacement {
  category_id: string | null;
  station_id: string | null;
  menu_sort: number;
}

/**
 * The `products` row of a starter dish, without `business_id` / `created_by`.
 * A dish with sizes is a menu card only (`has_variants`); it carries the lowest
 * size price so lists can say "from ₹x". Codes come from the database trigger.
 */
export function starterDishRow(dish: Pick<MenuPackDish, "name" | "price_paise" | "food_type" | "description" | "sizes">, at: StarterPlacement) {
  return {
    ...STARTER_DISH_DEFAULTS,
    name: dish.name,
    description: dish.description ?? null,
    food_type: dish.food_type,
    category_id: at.category_id,
    station_id: at.station_id,
    has_variants: (dish.sizes?.length ?? 0) > 0,
    sale_price_paise: dish.price_paise,
    menu_sort: at.menu_sort,
  };
}

/** One `products` row per size of a starter dish, linked to its main row ("Cappuccino (Large)"). */
export function starterSizeRows(dish: Pick<MenuPackDish, "name" | "food_type" | "sizes">, mainId: string, at: Omit<StarterPlacement, "menu_sort">) {
  return (dish.sizes ?? []).map((size, i) => ({
    ...STARTER_DISH_DEFAULTS,
    variant_of: mainId,
    variant_label: size.label,
    name: sizeProductName(dish.name, size.label),
    food_type: dish.food_type,
    category_id: at.category_id,
    station_id: at.station_id,
    has_variants: false,
    sale_price_paise: size.price_paise,
    menu_sort: (i + 1) * SORT_STEP,
  }));
}

const rs = (rupees: number) => rupees * 100;

/** A dish at one price. */
function dish(name: string, rupees: number, food_type: FoodType, description?: string): MenuPackDish {
  return { name, price_paise: rs(rupees), food_type, ...(description ? { description } : {}) };
}

/** A dish that comes in sizes: `[["Regular", 160], ["Large", 200]]`. */
function sized(name: string, sizes: Array<[string, number]>, food_type: FoodType, description?: string): MenuPackDish {
  const list = sizes.map(([label, rupees]) => ({ label, price_paise: rs(rupees) }));
  return {
    name,
    price_paise: Math.min(...list.map((s) => s.price_paise)),
    food_type,
    sizes: list,
    ...(description ? { description } : {}),
  };
}

export const MENU_PACKS: MenuPack[] = [
  {
    key: "cafe",
    label: "Café",
    description: "Coffee, tea, coolers, sandwiches, wraps and desserts.",
    categories: [
      {
        name: "Coffee",
        dishes: [
          dish("Espresso", 120, "veg", "A single shot of strong coffee."),
          sized("Cappuccino", [["Regular", 160], ["Large", 200]], "veg", "Espresso with steamed milk and thick foam."),
          sized("Café Latte", [["Regular", 170], ["Large", 210]], "veg", "Espresso with lots of steamed milk."),
          sized("Cold Coffee", [["Regular", 170], ["Large", 210]], "veg", "Chilled coffee blended with milk and ice cream."),
        ],
      },
      {
        name: "Tea",
        dishes: [dish("Masala Chai", 60, "veg", "Tea brewed with milk, ginger and spices."), dish("Iced Lemon Tea", 140, "veg")],
      },
      {
        name: "Coolers",
        dishes: [dish("Fresh Lime Soda", 110, "veg", "Sweet, salted or mixed."), dish("Virgin Mojito", 170, "veg", "Mint, lime and soda.")],
      },
      {
        name: "Sandwiches",
        dishes: [
          dish("Veg Grilled Sandwich", 150, "veg", "Potato, onion, tomato and cheese, grilled."),
          dish("Chicken Club Sandwich", 240, "non_veg", "Three layers with chicken, lettuce and mayo."),
        ],
      },
      {
        name: "Wraps",
        dishes: [dish("Paneer Tikka Wrap", 190, "veg"), dish("Chicken Tikka Wrap", 220, "non_veg")],
      },
      {
        name: "Desserts",
        dishes: [dish("Chocolate Brownie", 150, "egg"), dish("Blueberry Cheesecake", 240, "egg")],
      },
    ],
  },
  {
    key: "qsr",
    label: "Quick service",
    description: "Burgers, fries, rolls, pizza slices and drinks.",
    categories: [
      {
        name: "Burgers",
        dishes: [
          dish("Aloo Tikki Burger", 79, "veg"),
          dish("Veg Cheese Burger", 119, "veg"),
          dish("Crispy Chicken Burger", 149, "non_veg"),
        ],
      },
      {
        name: "Fries",
        dishes: [
          sized("French Fries", [["Regular", 99], ["Large", 139]], "veg"),
          sized("Peri Peri Fries", [["Regular", 119], ["Large", 159]], "veg"),
        ],
      },
      {
        name: "Rolls",
        dishes: [
          dish("Paneer Kathi Roll", 149, "veg"),
          dish("Egg Roll", 99, "egg"),
          dish("Chicken Kathi Roll", 169, "non_veg"),
        ],
      },
      {
        name: "Pizza slices",
        dishes: [dish("Margherita Pizza Slice", 99, "veg"), dish("Chicken Tikka Pizza Slice", 139, "non_veg")],
      },
      {
        name: "Drinks",
        dishes: [sized("Soft Drink", [["Regular", 60], ["Large", 90]], "veg"), dish("Lemon Iced Tea", 89, "veg")],
      },
    ],
  },
  {
    key: "bakery",
    label: "Bakery",
    description: "Breads, cakes, pastries, puffs, cookies and hot and cold drinks.",
    categories: [
      {
        name: "Breads",
        dishes: [
          dish("White Bread", 45, "veg", "400 g loaf."),
          dish("Brown Bread", 55, "veg", "400 g loaf."),
          dish("Ladi Pav", 40, "veg", "Pack of 6."),
        ],
      },
      {
        name: "Cakes",
        dishes: [
          sized("Black Forest Cake", [["Half kg", 450], ["1 kg", 850]], "egg"),
          sized("Eggless Pineapple Cake", [["Half kg", 400], ["1 kg", 750]], "veg"),
          sized("Chocolate Truffle Cake", [["Half kg", 500], ["1 kg", 950]], "egg"),
        ],
      },
      {
        name: "Pastries and puffs",
        dishes: [
          dish("Black Forest Pastry", 70, "egg"),
          dish("Veg Puff", 25, "veg"),
          dish("Egg Puff", 30, "egg"),
          dish("Chicken Puff", 40, "non_veg"),
        ],
      },
      {
        name: "Cookies",
        dishes: [dish("Nankhatai", 150, "veg", "250 g box."), dish("Choco Chip Cookies", 200, "egg", "250 g box.")],
      },
      {
        name: "Beverages",
        dishes: [dish("Masala Chai", 30, "veg"), dish("Cold Coffee", 90, "veg")],
      },
    ],
  },
  {
    key: "tiffin",
    label: "South Indian tiffin",
    description: "Idli, vada, dosa, uttapam, pongal and filter coffee.",
    categories: [
      {
        name: "Idli and vada",
        dishes: [
          dish("Idli Sambar", 60, "veg", "Two idlis with sambar and chutney."),
          dish("Medu Vada", 70, "veg", "Two vadas with sambar and chutney."),
          dish("Sambar Vada", 80, "veg", "Two vadas soaked in sambar."),
        ],
      },
      {
        name: "Dosa",
        dishes: [
          dish("Plain Dosa", 80, "veg"),
          dish("Masala Dosa", 100, "veg", "With potato masala, sambar and chutney."),
          dish("Mysore Masala Dosa", 120, "veg", "With spicy red chutney and potato masala."),
          dish("Rava Dosa", 110, "veg"),
          dish("Egg Dosa", 110, "egg"),
        ],
      },
      {
        name: "Uttapam and more",
        dishes: [dish("Onion Uttapam", 110, "veg"), dish("Ven Pongal", 80, "veg"), dish("Upma", 60, "veg")],
      },
      {
        name: "Beverages",
        dishes: [dish("Filter Coffee", 40, "veg"), dish("Badam Milk", 60, "veg")],
      },
    ],
  },
  {
    key: "chinese",
    label: "Chinese and momos",
    description: "Momos, noodles, fried rice and Indo-Chinese starters.",
    categories: [
      {
        name: "Momos",
        dishes: [
          sized("Veg Steamed Momos", [["6 pcs", 80], ["10 pcs", 120]], "veg"),
          sized("Paneer Fried Momos", [["6 pcs", 110], ["10 pcs", 160]], "veg"),
          sized("Chicken Steamed Momos", [["6 pcs", 100], ["10 pcs", 150]], "non_veg"),
        ],
      },
      {
        name: "Noodles",
        dishes: [
          sized("Veg Hakka Noodles", [["Half", 110], ["Full", 160]], "veg"),
          sized("Schezwan Noodles", [["Half", 120], ["Full", 170]], "veg"),
          sized("Chicken Hakka Noodles", [["Half", 140], ["Full", 190]], "non_veg"),
        ],
      },
      {
        name: "Fried rice",
        dishes: [
          sized("Veg Fried Rice", [["Half", 110], ["Full", 160]], "veg"),
          sized("Egg Fried Rice", [["Half", 120], ["Full", 170]], "egg"),
          sized("Chicken Fried Rice", [["Half", 140], ["Full", 190]], "non_veg"),
        ],
      },
      {
        name: "Starters",
        dishes: [
          sized("Veg Manchurian", [["Half", 120], ["Full", 180]], "veg"),
          sized("Chilli Paneer", [["Half", 150], ["Full", 220]], "veg"),
          sized("Chilli Chicken", [["Half", 160], ["Full", 240]], "non_veg"),
        ],
      },
    ],
  },
];

export function findMenuPack(key: string): MenuPack | undefined {
  return MENU_PACKS.find((p) => p.key === key);
}

/** Number of dishes in a pack (a dish with sizes counts once). */
export function packDishCount(pack: MenuPack): number {
  return pack.categories.reduce((sum, c) => sum + c.dishes.length, 0);
}

/** A dish or category name compared the way people read it: trimmed, single spaces, any case. */
export function menuNameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * The part of a pack the business does not have yet: categories with only the
 * dishes whose name is not taken by an existing product. Categories left empty
 * are dropped, so adding a pack twice adds nothing.
 */
export function missingPackDishes(pack: MenuPack, existingNames: Iterable<string>): MenuPackCategory[] {
  const taken = new Set<string>();
  for (const name of existingNames) taken.add(menuNameKey(name));
  const result: MenuPackCategory[] = [];
  for (const category of pack.categories) {
    const dishes = category.dishes.filter((d) => {
      const key = menuNameKey(d.name);
      if (taken.has(key)) return false;
      taken.add(key);
      return true;
    });
    if (dishes.length > 0) result.push({ name: category.name, dishes });
  }
  return result;
}
