import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  addMember,
  asAnon,
  asService,
  asUser,
  createBusiness,
  createDb,
  createDish,
  createUser,
  expectError,
  makeRestaurant,
  type Db,
  type TestBusiness,
} from "./harness";
import { buildInvoicePayload } from "./payload";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let db: Db;
let owner: string, manager: string, managerOut2: string, cashier: string, reviewer: string, outsider: string;
let biz: TestBusiness, other: TestBusiness;
let outlet2: string, shopOutlet: string;
let dish: string, otherDish: string;
let neha: string;
let table4: string;

const REVIEW_URL = "https://g.page/r/brew-and-bun/review";
const SUBMIT = "public.submit_invoice_feedback(text, integer, text)";
const SUMMARY = "public.feedback_summary(uuid, uuid, date, date)";
const LIST = "public.feedback_list(uuid, uuid, date, date, boolean, integer, integer)";

// ── helpers ─────────────────────────────────────────────────────────────────

interface Bill {
  id: string;
  public_token: string;
  invoice_number: string;
}

/** A second (or third) outlet with its own invoice series. */
async function addOutlet(business: TestBusiness, name: string, kind: "shop" | "restaurant", prefix: string): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into public.outlets (business_id, name, state_code, kind) values ($1, $2, '27', $3) returning id`,
    [business.id, name, kind],
  );
  const id = r.rows[0].id;
  await db.query(
    `insert into public.invoice_series (business_id, outlet_id, document_type, prefix, financial_year)
     values ($1, $2, 'invoice', $3, public.financial_year(public.ist_today())),
            ($1, $2, 'credit_note', $4, public.financial_year(public.ist_today()))`,
    [business.id, id, prefix, `${prefix}CN`],
  );
  return id;
}

/** Post a real bill the way the settle screen does. */
async function postBill(
  over: { business?: TestBusiness; outletId?: string; customerId?: string | null; customer?: Record<string, string | null> } = {},
): Promise<Bill> {
  const business = over.business ?? biz;
  const payload = buildInvoicePayload({
    businessId: business.id,
    outletId: over.outletId ?? business.outletId,
    customerId: over.customerId ?? null,
    customer: over.customer ?? {},
    lines: [{ productId: business === biz ? dish : otherDish, unitPricePaise: 25000, gstRate: 5, hsnCode: "996331" }],
  });
  const posted = await asService(db, (s) =>
    s.rpc<{ invoice_id: string }>("post_sales_invoice", { p_actor: business.ownerId, p: JSON.stringify(payload) }),
  );
  const r = await db.query<Bill>(`select id, public_token, invoice_number from public.sales_invoices where id = $1`, [
    posted.invoice_id,
  ]);
  return r.rows[0];
}

/** Link a bill to a dine-in order on a table, as link_order_bill would. */
async function seatAtTable(bill: Bill, tableId: string | null, orderNo = 7) {
  const order = await db.query<{ id: string }>(
    `insert into public.orders (business_id, outlet_id, order_no, order_type, channel, status, table_id, client_uuid)
     values ($1, $2, $3, $4, 'captain', 'settled', $5, $6) returning id`,
    [biz.id, biz.outletId, orderNo, tableId ? "dine_in" : "takeaway", tableId, randomUUID()],
  );
  await db.query(
    `insert into public.order_bills (business_id, outlet_id, order_id, bill_no, invoice_id) values ($1, $2, $3, 1, $4)`,
    [biz.id, biz.outletId, order.rows[0].id, bill.id],
  );
}

function submit(token: string, rating: number, comment: string | null = null) {
  return asService(db, (s) =>
    s.rpc<Row>("submit_invoice_feedback", { p_token: token, p_rating: rating, p_comment: comment }),
  );
}

async function feedbackOf(bill: Bill): Promise<Row | undefined> {
  return (await db.query<Row>(`select * from public.guest_feedback where invoice_id = $1`, [bill.id])).rows[0];
}

async function alertsFor(bill: Bill): Promise<Row[]> {
  return (
    await db.query<Row>(
      `select * from public.notification_jobs where template = 'message' and dedupe_key like $1 order by channel`,
      [`feedback:${bill.id}:%`],
    )
  ).rows;
}

/** Assert that a call fails with this hint (the code the app turns into a friendly message). */
async function expectHint(promise: Promise<unknown>, hint: string): Promise<void> {
  let error: (Error & { hint?: string }) | null = null;
  try {
    await promise;
  } catch (e) {
    error = e as Error & { hint?: string };
  }
  if (!error) throw new Error(`Expected an error with hint "${hint}", but the call succeeded`);
  expect(error.hint, error.message).toBe(hint);
}

/** Pretend the guest rated this bill `hours` ago. */
async function ageFeedback(bill: Bill, hours: number) {
  await db.query(`update public.guest_feedback set created_at = now() - make_interval(hours => $2) where invoice_id = $1`, [
    bill.id,
    hours,
  ]);
}

// ── setup ───────────────────────────────────────────────────────────────────

beforeAll(async () => {
  db = await createDb();
  owner = await createUser(db, "owner@brewbun.in", "Owner");
  manager = await createUser(db, "manager@brewbun.in");
  managerOut2 = await createUser(db, "manager2@brewbun.in");
  cashier = await createUser(db, "cashier@brewbun.in");
  reviewer = await createUser(db, "reviewer@brewbun.in");
  outsider = await createUser(db, "owner@otherplace.in");

  biz = await createBusiness(db, owner, { name: "Brew and Bun", prefix: "F" });
  other = await createBusiness(db, outsider, { name: "Other Place", prefix: "Z" });
  await makeRestaurant(db, biz);
  await makeRestaurant(db, other);
  outlet2 = await addOutlet(biz, "Brew and Bun Andheri", "restaurant", "G");
  shopOutlet = await addOutlet(biz, "Bakery shop", "shop", "H");

  await db.query(
    `update public.businesses set email = 'owner@brewbun.in', phone = '022 2345 6789', trade_name = 'Brew & Bun' where id = $1`,
    [biz.id],
  );
  await db.query(`update public.outlets set phone = '98765 43210', google_review_url = $2 where id = $1`, [
    biz.outletId,
    REVIEW_URL,
  ]);

  await addMember(db, biz, manager, "manager");
  await addMember(db, biz, managerOut2, "manager", { outletIds: [outlet2] });
  await addMember(db, biz, cashier, "cashier");
  // A custom role that may read feedback but not the customer list.
  const role = await db.query<{ id: string }>(
    `insert into public.roles (business_id, name) values ($1, 'Feedback reader') returning id`,
    [biz.id],
  );
  await db.query(`insert into public.role_permissions (role_id, permission) values ($1, 'feedback.view')`, [role.rows[0].id]);
  await addMember(db, biz, reviewer, role.rows[0].id);

  dish = await createDish(db, biz, { name: "Masala chai" });
  otherDish = await createDish(db, other, { name: "Filter coffee" });
  neha = (
    await db.query<{ id: string }>(
      `insert into public.customers (business_id, name, phone) values ($1, 'Neha', '+919829012345') returning id`,
      [biz.id],
    )
  ).rows[0].id;
  table4 = (
    await db.query<{ id: string }>(
      `insert into public.dining_tables (business_id, outlet_id, name) values ($1, $2, '4') returning id`,
      [biz.id, biz.outletId],
    )
  ).rows[0].id;
});

// ── tests ───────────────────────────────────────────────────────────────────

describe("who may call what", () => {
  it("only the server submits feedback; signed-in staff read it through the two report functions", async () => {
    const r = await db.query<Row>(
      `select has_function_privilege('authenticated', '${SUBMIT}', 'execute') as submit_auth,
              has_function_privilege('anon', '${SUBMIT}', 'execute') as submit_anon,
              has_function_privilege('service_role', '${SUBMIT}', 'execute') as submit_service,
              has_function_privilege('authenticated', '${SUMMARY}', 'execute') as summary_auth,
              has_function_privilege('anon', '${SUMMARY}', 'execute') as summary_anon,
              has_function_privilege('authenticated', '${LIST}', 'execute') as list_auth,
              has_function_privilege('anon', '${LIST}', 'execute') as list_anon,
              has_function_privilege('authenticated', 'public.feedback_alert_payload(uuid)', 'execute') as payload_auth,
              has_function_privilege('authenticated', 'public.feedback_place(uuid)', 'execute') as place_auth,
              has_function_privilege('authenticated', 'public.feedback_masked_phone(text)', 'execute') as mask_auth,
              has_function_privilege('authenticated', 'public.feedback_alert_phone(text)', 'execute') as phone_auth`,
    );
    expect(r.rows[0]).toEqual({
      submit_auth: false,
      submit_anon: false,
      submit_service: true,
      summary_auth: true,
      summary_anon: false,
      list_auth: true,
      list_anon: false,
      payload_auth: false,
      place_auth: false,
      mask_auth: false,
      phone_auth: false,
    });

    const bill = await postBill();
    const args = { p_token: bill.public_token, p_rating: 5, p_comment: null };
    await expectError(asUser(db, owner, (s) => s.rpc("submit_invoice_feedback", args)), /permission denied/);
    await expectError(asUser(db, cashier, (s) => s.rpc("submit_invoice_feedback", args)), /permission denied/);
    await expectError(asAnon(db, (s) => s.rpc("submit_invoice_feedback", args)), /permission denied/);
    await expectError(asAnon(db, (s) => s.rpc("feedback_summary", { p_business_id: biz.id })), /permission denied/);
    await expectError(asAnon(db, (s) => s.query(`select * from public.guest_feedback`)), /permission denied/);
    expect(await feedbackOf(bill)).toBeUndefined();
  });

  it("nobody writes the table directly, not even the owner", async () => {
    const bill = await postBill();
    await submit(bill.public_token, 4);
    await expectError(
      asUser(db, owner, (s) =>
        s.query(
          `insert into public.guest_feedback (business_id, outlet_id, invoice_id, rating) values ($1, $2, $3, 5)`,
          [biz.id, biz.outletId, randomUUID()],
        ),
      ),
      /permission denied/,
    );
    await expectError(asUser(db, owner, (s) => s.query(`update public.guest_feedback set rating = 5`)), /permission denied/);
    await expectError(asUser(db, owner, (s) => s.query(`delete from public.guest_feedback`)), /permission denied/);
    await expectError(asUser(db, owner, (s) => s.query(`truncate public.guest_feedback`)), /permission denied/);
    expect((await feedbackOf(bill))?.rating).toBe(4);
  });
});

describe("a guest rates the bill", () => {
  it("records one rating per bill, returns the Google link for every rating, and allows changes for 24 hours", async () => {
    const bill = await postBill({ customerId: neha, customer: { name: "Neha", phone: "+919829012345" } });

    const first = await submit(bill.public_token, 5, "  Lovely chai!  ");
    expect(first).toMatchObject({
      ok: true,
      google_review_url: REVIEW_URL,
      rating: 5,
      comment: "Lovely chai!",
      low: false,
      alert_due_at: null,
    });
    expect(first.editable_until).toBeTruthy();
    const row = await feedbackOf(bill);
    expect(row).toMatchObject({
      business_id: biz.id,
      outlet_id: biz.outletId,
      customer_id: neha,
      rating: 5,
      first_rating: 5,
      comment: "Lovely chai!",
    });

    // The Google link comes back for low ratings too: no review gating.
    const changed = await submit(bill.public_token, 2, "Actually the sandwich was cold");
    expect(changed).toMatchObject({ ok: true, google_review_url: REVIEW_URL, rating: 2, low: true });
    const after = await feedbackOf(bill);
    // The first answer is kept, so the manager can see that the rating was changed.
    expect(after).toMatchObject({ id: row!.id, rating: 2, first_rating: 5, comment: "Actually the sandwich was cold" });
    expect((await db.query(`select 1 from public.guest_feedback where invoice_id = $1`, [bill.id])).rows).toHaveLength(1);

    // A blank note is stored as no note.
    expect(await submit(bill.public_token, 3, "   \n ")).toMatchObject({ comment: null });

    await ageFeedback(bill, 25);
    await expectHint(submit(bill.public_token, 5, "changed my mind"), "feedback_locked");
    expect(await feedbackOf(bill)).toMatchObject({ rating: 3, comment: null });
  });

  it("refuses unknown, revoked and cancelled bills, shop bills, very old bills and bad input", async () => {
    await expectHint(submit("not-a-token", 5), "not_found");
    await expectHint(submit("a".repeat(64), 5), "not_found");

    const revoked = await postBill();
    await db.query(`update public.sales_invoices set public_token_revoked_at = now() where id = $1`, [revoked.id]);
    await expectHint(submit(revoked.public_token, 5), "not_found");

    const cancelled = await postBill();
    await asUser(db, owner, (s) => s.rpc("cancel_sales_invoice", { p_invoice_id: cancelled.id, p_reason: "Wrong table" }));
    await expectHint(submit(cancelled.public_token, 1, "never got my food"), "not_found");

    const shop = await postBill({ outletId: shopOutlet });
    await expectHint(submit(shop.public_token, 5), "feedback_closed");

    const old = await postBill();
    await db.query(`alter table public.sales_invoices disable trigger sales_invoices_guard`);
    await db.query(`update public.sales_invoices set created_at = now() - interval '31 days' where id = $1`, [old.id]);
    await db.query(`alter table public.sales_invoices enable trigger sales_invoices_guard`);
    await expectHint(submit(old.public_token, 5), "feedback_closed");

    const fine = await postBill();
    await expectHint(submit(fine.public_token, 0), "rating_invalid");
    await expectHint(submit(fine.public_token, 6), "rating_invalid");
    await expectHint(submit(fine.public_token, 4, "x".repeat(501)), "comment_too_long");
    expect(await submit(fine.public_token, 4, "x".repeat(500))).toMatchObject({ ok: true });

    for (const b of [revoked, cancelled, shop, old]) expect(await feedbackOf(b)).toBeUndefined();
    expect(await alertsFor(cancelled)).toHaveLength(0);
  });
});

describe("low-rating alerts", () => {
  it("alerts the manager once per bill, waits for the guest's note, and never repeats", async () => {
    const bill = await postBill({ customerId: neha, customer: { name: "Neha", phone: "+919829012345" } });
    await seatAtTable(bill, table4);

    const rated = await submit(bill.public_token, 2);
    let jobs = await alertsFor(bill);
    // The server learns when the waiting alert is due, to run the sender then (no pg_cron needed).
    expect(new Date(rated.alert_due_at).getTime()).toBe(new Date(jobs[0].next_attempt_at).getTime());
    expect(new Date(rated.alert_due_at).getTime()).toBeGreaterThan(Date.now() + 60_000);
    expect(jobs.map((j) => [j.channel, j.recipient, j.status])).toEqual([
      ["email", "owner@brewbun.in", "queued"],
      ["whatsapp", "+919876543210", "queued"],
    ]);
    const feedbackId = (await feedbackOf(bill))!.id;
    for (const j of jobs) {
      expect(j).toMatchObject({ template: "message", related_table: "guest_feedback", related_id: feedbackId, created_by: null });
      expect(j.dedupe_key).toBe(`feedback:${bill.id}:${j.channel}`);
      expect(j.payload).toMatchObject({
        kind: "feedback_alert",
        consent: "none",
        business_name: "Brew & Bun",
        subject: "Low rating: 2★ at Main Shop",
        meta_template: { name_env: "META_WA_FEEDBACK_ALERT_TEMPLATE_NAME" },
      });
      expect(j.payload.text).toContain(`Table 4 · Bill ${bill.invoice_number} rated 2★ (no note).`);
      expect(j.payload.text).toContain("Guest: Neha, 98290 •••••");
      expect(j.payload.text).not.toContain("9829012345");
      expect(j.payload.meta_template.params).toEqual(["Main Shop", `Table 4 · Bill ${bill.invoice_number}`, "2", "-", "Neha, 98290 •••••"]);
      // No note yet: the alert waits two minutes for it.
      expect(new Date(j.next_attempt_at).getTime() - new Date(j.created_at).getTime()).toBe(120_000);
    }

    // The note arrives: the waiting alert carries it and is due at once.
    const noted = await submit(bill.public_token, 2, "food was\ncold");
    expect(new Date(noted.alert_due_at).getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    jobs = await alertsFor(bill);
    expect(jobs).toHaveLength(2);
    for (const j of jobs) {
      expect(j.payload.text).toContain(`Table 4 · Bill ${bill.invoice_number} rated 2★: 'food was cold'.`);
      expect(j.payload.meta_template.params[3]).toBe("food was cold");
      expect(new Date(j.next_attempt_at).getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    }
    expect((await feedbackOf(bill))!.comment).toBe("food was\ncold");

    // Once sent, changes never queue another alert.
    await db.query(`update public.notification_jobs set status = 'sent', sent_at = now() where dedupe_key like $1`, [
      `feedback:${bill.id}:%`,
    ]);
    expect(await submit(bill.public_token, 1, "really cold")).toMatchObject({ low: true, alert_due_at: null });
    await submit(bill.public_token, 5);
    expect(await submit(bill.public_token, 2)).toMatchObject({ low: true, alert_due_at: null });
    jobs = await alertsFor(bill);
    expect(jobs).toHaveLength(2);
    expect(jobs.every((j) => j.status === "sent" && j.payload.text.includes("rated 2★: 'food was cold'."))).toBe(true);
  });

  it("never alerts on 4 or 5 stars; withdraws an alert not yet sent when the guest raises the rating", async () => {
    const bill = await postBill();
    await submit(bill.public_token, 5);
    await submit(bill.public_token, 4, "good");
    expect(await alertsFor(bill)).toHaveLength(0);

    // Newly low → alert (no customer, a counter order → token).
    await seatAtTable(bill, null, 12);
    await submit(bill.public_token, 3);
    let jobs = await alertsFor(bill);
    expect(jobs).toHaveLength(2);
    expect(jobs[0].payload.text).toContain(`Token 12 · Bill ${bill.invoice_number} rated 3★ (no note).`);
    expect(jobs[0].payload.text).toContain("Guest: walk-in, no name or number");

    // 3 → 5 before it went out: withdrawn. Back to 1: queued again, once.
    expect(await submit(bill.public_token, 5)).toMatchObject({ low: false, alert_due_at: null });
    expect(await alertsFor(bill)).toHaveLength(0);
    await submit(bill.public_token, 1, "slow service");
    await submit(bill.public_token, 1, "slow service");
    jobs = await alertsFor(bill);
    expect(jobs).toHaveLength(2);
    expect(jobs[0].payload.text).toContain("rated 1★: 'slow service'.");

    // A job the sender already picked up is left alone.
    await db.query(`update public.notification_jobs set status = 'sending', attempts = 1, locked_at = now() where dedupe_key like $1`, [
      `feedback:${bill.id}:%`,
    ]);
    await submit(bill.public_token, 5);
    expect((await alertsFor(bill)).map((j) => j.status)).toEqual(["sending", "sending"]);
  });

  it("skips channels the business switched off and uses the business phone when the outlet has no mobile", async () => {
    await db.query(`update public.outlets set phone = '0141 2345678' where id = $1`, [outlet2]);
    await db.query(`update public.businesses set phone = '+91 99887 76655', notify_email_enabled = false where id = $1`, [biz.id]);
    const bill = await postBill({ outletId: outlet2 });
    await submit(bill.public_token, 1);
    const jobs = await alertsFor(bill);
    expect(jobs.map((j) => [j.channel, j.recipient])).toEqual([["whatsapp", "+919988776655"]]);

    // No channel on and no number: nothing is queued, so the server has nothing to wait for.
    await db.query(`update public.businesses set notify_whatsapp_enabled = false where id = $1`, [biz.id]);
    const silent = await postBill({ outletId: outlet2 });
    expect(await submit(silent.public_token, 1)).toMatchObject({ low: true, alert_due_at: null });
    expect(await alertsFor(silent)).toHaveLength(0);
    await db.query(`update public.businesses set notify_whatsapp_enabled = true where id = $1`, [biz.id]);
    expect(jobs[0].payload.subject).toBe("Low rating: 1★ at Brew and Bun Andheri");
    await db.query(`update public.businesses set phone = '022 2345 6789', notify_email_enabled = true where id = $1`, [biz.id]);
  });

  it("turns typed phone numbers into WhatsApp numbers and masks guests' numbers", async () => {
    const r = await db.query<Row>(
      `select public.feedback_alert_phone('98765 43210') as a, public.feedback_alert_phone('+91-98765-43210') as b,
              public.feedback_alert_phone('098765 43210') as c, public.feedback_alert_phone('022 2345 6789') as d,
              public.feedback_alert_phone('+44 20 7946 0958') as e, public.feedback_alert_phone(null) as f,
              public.feedback_masked_phone('+919829012345') as g, public.feedback_masked_phone('123') as h`,
    );
    expect(r.rows[0]).toEqual({
      a: "+919876543210",
      b: "+919876543210",
      c: "+919876543210",
      d: null,
      e: "+442079460958",
      f: null,
      g: "98290 •••••",
      h: null,
    });
  });
});

describe("reading feedback", () => {
  let b1: Bill, b2: Bill, b3: Bill, theirs: Bill;

  beforeAll(async () => {
    await db.exec(`delete from public.notification_jobs; delete from public.guest_feedback;`);
    b1 = await postBill({ customerId: neha, customer: { name: "Neha", phone: "+919829012345" } });
    await seatAtTable(b1, table4, 21);
    b2 = await postBill();
    b3 = await postBill({ outletId: outlet2 });
    theirs = await postBill({ business: other });
    await submit(b1.public_token, 2, "cold food");
    await submit(b2.public_token, 5);
    await submit(b3.public_token, 4);
    await submit(theirs.public_token, 1, "their guest");
  });

  it("cashiers without feedback.view see nothing; other businesses see nothing", async () => {
    await asUser(db, cashier, async (s) => {
      expect(await s.query(`select * from public.guest_feedback`)).toHaveLength(0);
    });
    await expectError(asUser(db, cashier, (s) => s.rpc("feedback_summary", { p_business_id: biz.id })), /not allowed/i);
    await expectError(asUser(db, cashier, (s) => s.rpc("feedback_list", { p_business_id: biz.id })), /not allowed/i);

    await asUser(db, outsider, async (s) => {
      const rows = await s.query<Row>(`select invoice_id from public.guest_feedback`);
      expect(rows.map((r) => r.invoice_id)).toEqual([theirs.id]);
    });
    await expectError(asUser(db, outsider, (s) => s.rpc("feedback_summary", { p_business_id: biz.id })), /not allowed/i);
    await expectError(asUser(db, outsider, (s) => s.rpc("feedback_list", { p_business_id: biz.id })), /not allowed/i);
    // Their own outlet id with our business id is refused too.
    await expectError(
      asUser(db, owner, (s) => s.rpc("feedback_summary", { p_business_id: biz.id, p_outlet_id: other.outletId })),
      /not allowed/i,
    );
  });

  it("staff see only the outlets they can access", async () => {
    await asUser(db, owner, async (s) => {
      const rows = await s.query<Row>(`select invoice_id from public.guest_feedback order by invoice_id`);
      expect(rows.map((r) => r.invoice_id)).toEqual([b1.id, b2.id, b3.id].sort());
    });
    await asUser(db, managerOut2, async (s) => {
      const rows = await s.query<Row>(`select invoice_id from public.guest_feedback`);
      expect(rows.map((r) => r.invoice_id)).toEqual([b3.id]);
      expect(await s.rpc("feedback_summary", { p_business_id: biz.id })).toMatchObject({ count: 1, average: 4 });
      const list = await s.rpc<Row>("feedback_list", { p_business_id: biz.id });
      expect(list.rows.map((r: Row) => r.invoice_id)).toEqual([b3.id]);
    });
    await expectError(
      asUser(db, managerOut2, (s) => s.rpc("feedback_summary", { p_business_id: biz.id, p_outlet_id: biz.outletId })),
      /not allowed/i,
    );
  });

  it("summarises count, average and the spread of stars, with dates and outlets", async () => {
    const all = await asUser(db, manager, (s) => s.rpc<Row>("feedback_summary", { p_business_id: biz.id }));
    expect(all).toEqual({
      count: 3,
      average: 3.67,
      low_count: 1,
      distribution: { "1": 0, "2": 1, "3": 0, "4": 1, "5": 1 },
    });
    const main = await asUser(db, manager, (s) =>
      s.rpc<Row>("feedback_summary", { p_business_id: biz.id, p_outlet_id: biz.outletId }),
    );
    expect(main).toMatchObject({ count: 2, average: 3.5 });

    // A rating given ten days ago falls outside "today".
    await db.query(`update public.guest_feedback set created_at = now() - interval '10 days' where invoice_id = $1`, [b2.id]);
    const today = (await db.query<{ d: string }>(`select public.ist_today()::text as d`)).rows[0].d;
    const todayOnly = await asUser(db, manager, (s) =>
      s.rpc<Row>("feedback_summary", { p_business_id: biz.id, p_from: today, p_to: today }),
    );
    expect(todayOnly).toMatchObject({ count: 2, average: 3, distribution: { "2": 1, "4": 1, "5": 0 } });

    const empty = await asUser(db, manager, (s) =>
      s.rpc<Row>("feedback_summary", { p_business_id: biz.id, p_from: "2020-01-01", p_to: "2020-01-31" }),
    );
    expect(empty).toEqual({ count: 0, average: null, low_count: 0, distribution: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 } });
  });

  it("lists ratings newest first with the bill, the place and the guest; low ratings on their own", async () => {
    const list = await asUser(db, owner, (s) => s.rpc<Row>("feedback_list", { p_business_id: biz.id }));
    expect(list.total).toBe(3);
    const first = list.rows.find((r: Row) => r.invoice_id === b1.id);
    expect(first).toMatchObject({
      invoice_number: b1.invoice_number,
      invoice_status: "posted",
      outlet_id: biz.outletId,
      outlet_name: "Main Shop",
      place: "Table 4",
      rating: 2,
      first_rating: 2,
      comment: "cold food",
      customer_id: neha,
      guest_name: "Neha",
      guest_phone: "+919829012345",
    });
    const times = list.rows.map((r: Row) => new Date(r.created_at).getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);

    // Without customers.view the number is masked.
    const masked = await asUser(db, reviewer, (s) => s.rpc<Row>("feedback_list", { p_business_id: biz.id, p_low_only: true }));
    expect(masked.total).toBe(1);
    expect(masked.rows[0]).toMatchObject({ invoice_id: b1.id, guest_phone: "98290 •••••" });

    const paged = await asUser(db, owner, (s) =>
      s.rpc<Row>("feedback_list", { p_business_id: biz.id, p_limit: 2, p_offset: 2 }),
    );
    expect(paged.total).toBe(3);
    expect(paged.rows).toHaveLength(1);
  });
});
