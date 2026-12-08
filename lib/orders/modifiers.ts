import type { Paise } from "@/lib/money";
import type { MenuDish, MenuModifierGroup } from "@/lib/restaurant/types";

/**
 * Add-on choice on the order screen. The database enforces the same rules
 * (add_order_items: min/max per group, add-ons of the dish's groups only); this
 * keeps staff from sending a choice it would refuse.
 */

/** The add-on groups of a dish, in its display order (groups without add-ons are already left out by the loader). */
export function dishGroups(dish: Pick<MenuDish, "modifier_group_ids">, groups: readonly MenuModifierGroup[]): MenuModifierGroup[] {
  const byId = new Map(groups.map((g) => [g.id, g]));
  return dish.modifier_group_ids.map((id) => byId.get(id)).filter((g): g is MenuModifierGroup => !!g);
}

/** Pick exactly one (a radio list). */
export function isSingleChoice(group: Pick<MenuModifierGroup, "max_select">): boolean {
  return group.max_select === 1;
}

/** "Choose 1", "Choose up to 3", "Choose 1 to 2", "Choose at least 2", "Optional". */
export function groupRule(group: Pick<MenuModifierGroup, "min_select" | "max_select">): string {
  const min = Math.max(0, group.min_select);
  const max = group.max_select;
  if (min === 0) return max === null ? "Optional" : max === 1 ? "Optional, choose 1" : `Optional, up to ${max}`;
  if (max === null) return `Choose at least ${min}`;
  if (max === min) return `Choose ${min}`;
  return `Choose ${min} to ${max}`;
}

/**
 * Tap an add-on. In a pick-one group the tap replaces the choice (tapping the
 * chosen one again clears it, unless the group needs one). Elsewhere it toggles,
 * and nothing is added once the group's maximum is reached.
 */
export function toggleModifier(group: MenuModifierGroup, selected: readonly string[], modifierId: string): string[] {
  const inGroup = new Set(group.modifiers.map((m) => m.id));
  if (!inGroup.has(modifierId)) return [...selected];
  const chosen = selected.filter((id) => inGroup.has(id));
  const others = selected.filter((id) => !inGroup.has(id));

  if (chosen.includes(modifierId)) {
    if (isSingleChoice(group) && group.min_select >= 1 && chosen.length === 1) return [...selected];
    return selected.filter((id) => id !== modifierId);
  }
  if (isSingleChoice(group)) return [...others, modifierId];
  if (group.max_select !== null && chosen.length >= group.max_select) return [...selected];
  return [...selected, modifierId];
}

/** The group has reached its maximum: the remaining add-ons are disabled. */
export function groupFull(group: MenuModifierGroup, selected: readonly string[]): boolean {
  if (group.max_select === null || isSingleChoice(group)) return false;
  const inGroup = new Set(group.modifiers.map((m) => m.id));
  return selected.filter((id) => inGroup.has(id)).length >= group.max_select;
}

/**
 * A head start for fast ordering: in a "choose 1" group that needs a choice,
 * the first free add-on (usually "Regular") is picked already.
 */
export function defaultSelection(groups: readonly MenuModifierGroup[]): string[] {
  const picked: string[] = [];
  for (const g of groups) {
    if (g.min_select >= 1 && isSingleChoice(g)) {
      const free = g.modifiers.find((m) => m.price_paise === 0);
      if (free) picked.push(free.id);
    }
  }
  return picked;
}

export interface SelectionCheck {
  valid: boolean;
  /** Group id → what is wrong with it. */
  errors: Record<string, string>;
  /** The first problem in display order, for the Add button. */
  first: string | null;
}

/** Check a choice against every group's minimum and maximum. Unknown add-on ids make it invalid. */
export function validateSelection(groups: readonly MenuModifierGroup[], selected: readonly string[]): SelectionCheck {
  const errors: Record<string, string> = {};
  let first: string | null = null;
  const known = new Set<string>();
  for (const g of groups) {
    const ids = new Set(g.modifiers.map((m) => m.id));
    for (const id of ids) known.add(id);
    const count = selected.filter((id) => ids.has(id)).length;
    let error: string | null = null;
    if (count < g.min_select) {
      error = g.min_select === 1 ? `Choose ${g.name.toLowerCase()}` : `Choose at least ${g.min_select} from ${g.name}`;
    } else if (g.max_select !== null && count > g.max_select) {
      error = `Choose at most ${g.max_select} from ${g.name}`;
    }
    if (error) {
      errors[g.id] = error;
      first ??= error;
    }
  }
  if (selected.some((id) => !known.has(id)) || new Set(selected).size !== selected.length) {
    first ??= "Some add-ons are no longer available. Choose again.";
  }
  return { valid: first === null, errors, first };
}

/** Price of the chosen add-ons for one dish. */
export function selectionPrice(groups: readonly MenuModifierGroup[], selected: readonly string[]): Paise {
  const chosen = new Set(selected);
  let sum = 0;
  for (const g of groups) for (const m of g.modifiers) if (chosen.has(m.id)) sum += m.price_paise;
  return sum;
}

/** Add-on ids in menu order (stable payloads and idempotent retries). */
export function orderedSelection(groups: readonly MenuModifierGroup[], selected: readonly string[]): string[] {
  const chosen = new Set(selected);
  const result: string[] = [];
  for (const g of groups) for (const m of g.modifiers) if (chosen.has(m.id)) result.push(m.id);
  return result;
}
