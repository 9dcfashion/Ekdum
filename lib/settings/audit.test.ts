import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACTION_LABELS,
  AUDIT_GROUPS,
  ENTITY_LABELS,
  auditActionLabel,
  auditEntityLabel,
  collectAuditIds,
  isAuditGroup,
  summariseChange,
} from "./audit";

const ROLE_A = "11111111-1111-4111-8111-111111111111";
const ROLE_B = "22222222-2222-4222-8222-222222222222";

/** The action and entity of every write_audit() call in the migrations. */
function auditCallsInMigrations(): { actions: Set<string>; entities: Set<string> } {
  const dir = path.resolve(__dirname, "../../supabase/migrations");
  const actions = new Set<string>();
  const entities = new Set<string>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
    const sql = readFileSync(path.join(dir, file), "utf8");
    for (const match of sql.matchAll(/write_audit\(/g)) {
      const start = (match.index ?? 0) + match[0].length;
      const call = sql.slice(start, sql.indexOf(";", start));
      if (/^\s*p_business_id uuid/.test(call)) continue; // the function itself
      // The action is a literal, or a CASE choosing between literals.
      for (const [, action] of call.matchAll(/'([a-z_]+\.[a-z_]+)'/g)) actions.add(action);
      const entity = /(?:'[a-z_]+\.[a-z_]+'|\bend)\s*,\s*'([a-z_]+)'/.exec(call);
      if (entity) entities.add(entity[1]);
    }
  }
  return { actions, entities };
}

describe("audit helpers", () => {
  it("labels known actions and humanises unknown ones", () => {
    expect(auditActionLabel("member.deactivated")).toBe("Staff member deactivated");
    expect(auditActionLabel("thing.was_done")).toBe("Thing was done");
  });

  it("knows the filter groups", () => {
    expect(isAuditGroup("member")).toBe(true);
    expect(isAuditGroup("member.%")).toBe(false);
  });

  it("labels restaurant order actions and has an order group", () => {
    expect(isAuditGroup("order")).toBe(true);
    expect(auditActionLabel("order.item_voided")).toBe("Item cancelled after the KOT");
    expect(auditActionLabel("order.item_comped")).toBe("Free dish given or taken back");
    expect(auditActionLabel("order.cancelled")).toBe("Order cancelled");
    expect(auditActionLabel("order.merged")).toBe("Orders merged");
    expect(auditActionLabel("order.rejected")).toBe("Guest order rejected");
  });

  it("labels the café actions: day close, stock, recipes, offers and rewards", () => {
    for (const group of ["day", "stock", "menu", "campaign", "customer", "loyalty"]) expect(isAuditGroup(group), group).toBe(true);
    expect(AUDIT_GROUPS.find((g) => g.value === "loyalty")?.label).toBe("Rewards");
    expect(auditActionLabel("day.closed")).toBe("Day closed");
    expect(auditActionLabel("stock.transfer_posted")).toBe("Stock moved between outlets");
    expect(auditActionLabel("stock.wastage")).toBe("Wastage logged");
    expect(auditActionLabel("menu.recipe_saved")).toBe("Recipe saved");
    expect(auditActionLabel("campaign.sent")).toBe("WhatsApp offer sent");
    expect(auditActionLabel("customer.marketing_opt_out")).toBe("Guest stopped offers by link");
    expect(auditActionLabel("loyalty.redeemed")).toBe("Reward given on an order");
    expect(auditEntityLabel("day_closes")).toBe("Day close");
    expect(auditEntityLabel("stock_transfers")).toBe("Stock transfer");
    expect(auditEntityLabel("loyalty_rewards")).toBe("Reward");
  });

  it("has a label and a filter group for every action the database writes", () => {
    const { actions, entities } = auditCallsInMigrations();
    expect(actions.size).toBeGreaterThan(30); // the scan found the calls
    for (const action of actions) {
      expect(ACTION_LABELS[action], action).toBeTruthy();
      expect(isAuditGroup(action.split(".")[0]), action).toBe(true);
    }
    for (const entity of entities) expect(ENTITY_LABELS[entity], entity).toBeTruthy();
  });

  it("summarises before → after with names for ids", () => {
    const text = summariseChange({ role_id: ROLE_A }, { role_id: ROLE_B, user_id: ROLE_A }, { [ROLE_A]: "Cashier", [ROLE_B]: "Manager" });
    expect(text).toBe("Role: Cashier → Manager · User: Cashier");
  });

  it("formats booleans and money, and hides secrets", () => {
    expect(summariseChange({ is_active: true }, { is_active: false })).toBe("Is active: yes → no");
    expect(summariseChange(null, { total_paise: 123450, public_token: "abc" })).toBe("Total: ₹1,234.50");
  });

  it("collects ids to look up", () => {
    expect(collectAuditIds([{ before: { role_id: ROLE_A }, after: { role_id: ROLE_B, note: "x" } }])).toEqual([ROLE_A, ROLE_B]);
  });
});
