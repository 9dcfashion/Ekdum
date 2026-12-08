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

/*
 * WhatsApp offers (docs/RESTAURANTS.md §2, W2-CAMPAIGNS): only guests who said
 * yes to offers and have a phone are queued, every message carries a personal
 * stop link, sending is idempotent and limited, and the public opt-out flips
 * consent through a service-role-only function.
 */

const APP = "https://sethly.test";

let db: Db;
let owner: string, manager: string, managerMain: string, cashier: string, captain: string, messenger: string;
let outsider: string;
let biz: TestBusiness, other: TestBusiness;
let outlet2: string;
let dish: string;
let rohan: string, neha: string, priya: string, kavya: string, otherGuest: string;

function rpc<T = any>(user: string, fn: string, args: Record<string, unknown>): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  return asUser(db, user, (s) => s.rpc<T>(fn, args));
}

function send(user: string, over: Record<string, unknown> = {}, business: TestBusiness = biz) {
  return rpc<Row>(user, "send_campaign", {
    p: JSON.stringify({
      client_uuid: randomUUID(),
      business_id: business.id,
      name: "We miss you",
      segment: "all",
      message: "Hi {name}, your coffee is on us this weekend.",
      app_url: APP,
      ...over,
    }),
  });
}

async function guest(business: TestBusiness, name: string, phone: string | null, extra: Record<string, unknown> = {}) {
  const cols = ["business_id", "name", "phone", ...Object.keys(extra)];
  const values = [business.id, name, phone, ...Object.values(extra)];
  const r = await db.query<{ id: string }>(
    `insert into public.customers (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning id`,
    values,
  );
  return r.rows[0].id;
}

/** Post a real bill for a guest now (as the settle screen would). Returns its total. */
async function bill(customerId: string, paise = 250_00, outletId = biz.outletId): Promise<number> {
  const payload = buildInvoicePayload({
    businessId: biz.id,
    outletId,
    customerId,
    lines: [{ productId: dish, description: "Sandwich", unitPricePaise: paise, gstRate: 5, hsnCode: "996331" }],
  });
  const r = await asService(db, (s) =>
    s.rpc<{ invoice_id: string }>("post_sales_invoice", { p_actor: biz.ownerId, p: JSON.stringify(payload) }),
  );
  const t = await db.query<{ total: string }>(`select total_paise::text as total from public.sales_invoices where id = $1`, [
    r.invoice_id,
  ]);
  return Number(t.rows[0].total);
}

/** The worker finishing a job (sent, or failed for good). */
function finishJob(jobId: string, success: boolean) {
  return asService(db, (s) =>
    s.query(`select public.complete_notification_job($1, $2, null, $3, true)`, [jobId, success, success ? null : "Not on WhatsApp"]),
  );
}

/** Moves every offer of a business (and its recipients) back two days: frees the daily limit and the 24-hour rule. */
async function ageOffers(business: TestBusiness = biz) {
  await db.query(
    `update public.campaign_recipients set created_at = created_at - interval '2 days' where business_id = $1`,
    [business.id],
  );
  await db.query(
    `update public.campaigns set created_at = created_at - interval '2 days', queued_at = queued_at - interval '2 days'
     where business_id = $1`,
    [business.id],
  );
}

async function jobsOf(campaignId: string) {
  const r = await db.query<Row>(
    `select * from public.notification_jobs where related_table = 'campaigns' and related_id = $1 order by recipient`,
    [campaignId],
  );
  return r.rows;
}

async function recipientsOf(campaignId: string) {
  const r = await db.query<Row>(`select * from public.campaign_recipients where campaign_id = $1`, [campaignId]);
  return r.rows;
}

beforeAll(async () => {
  db = await createDb();
  owner = await createUser(db, "owner@offers.in", "Owner");
  manager = await createUser(db, "manager@offers.in");
  managerMain = await createUser(db, "manager.main@offers.in");
  cashier = await createUser(db, "cashier@offers.in");
  captain = await createUser(db, "captain@offers.in");
  messenger = await createUser(db, "messenger@offers.in");
  outsider = await createUser(db, "outsider@offers.in");

  biz = await createBusiness(db, owner, { name: "Brew and Bun", prefix: "W" });
  other = await createBusiness(db, outsider, { name: "Other Cafe", prefix: "X" });
  await makeRestaurant(db, biz);
  await makeRestaurant(db, other);

  await addMember(db, biz, manager, "manager");
  await addMember(db, biz, cashier, "cashier");
  await addMember(db, biz, captain, "captain");
  const messengerRole = await asUser(db, owner, async (s) => {
    const role = await s.one<{ id: string }>(`insert into public.roles (business_id, name) values ($1, 'Offers') returning id`, [
      biz.id,
    ]);
    await s.query(`insert into public.role_permissions (role_id, permission) values ($1, 'guests.message')`, [role.id]);
    return role.id;
  });
  await addMember(db, biz, messenger, messengerRole);

  dish = await createDish(db, biz, { name: "Sandwich", sale_price_paise: 250_00 });

  rohan = await guest(biz, "rohan sharma", "+919829012345", { marketing_opt_in: true, whatsapp_opt_in: true, email: "rohan@guest.in" });
  neha = await guest(biz, "Dr. Neha Kapoor", "+919811100004", { marketing_opt_in: true });
  priya = await guest(biz, "Priya Nair", "+919811100001", { whatsapp_opt_in: true }); // never said yes to offers
  kavya = await guest(biz, "Kavya Menon", null, { marketing_opt_in: true }); // no phone
  otherGuest = await guest(other, "Rohan Elsewhere", "+919829012345", { marketing_opt_in: true });
});

describe("first names in offers", () => {
  it("turns a saved name into a friendly first name", async () => {
    const r = await db.query<{ a: string; b: string; c: string; d: string; e: string; f: string; g: string }>(
      `select public.campaign_first_name('rohan sharma') as a, public.campaign_first_name('Dr. Meera Iyer') as b,
              public.campaign_first_name('9829012345') as c, public.campaign_first_name('  ') as d,
              public.campaign_first_name('ROHAN') as e, public.campaign_first_name('McDonald') as f,
              public.campaign_first_name(null) as g`,
    );
    expect(r.rows[0]).toEqual({ a: "Rohan", b: "Meera", c: "there", d: "there", e: "Rohan", f: "McDonald", g: "there" });
  });
});

describe("who an offer can reach", () => {
  it("counts each group and how many said yes, for guests.message only", async () => {
    const a = await rpc<Row>(messenger, "campaign_audience", { p_business_id: biz.id, p_outlet_id: null });
    expect(a.segments.all).toEqual({ total: 4, said_yes: 2, recent: 0, ready: 2 });
    expect(a.segments.slipping_away.total).toBe(0);
    expect(a).toMatchObject({ sent_today: 0, daily_limit: 3, max_recipients: 1000, whatsapp_enabled: true });
    // One outlet: the label names it.
    expect(a.sender_label).toBe("Brew and Bun, Main Shop");

    // A cashier can see guests but cannot send offers.
    await expectError(rpc(cashier, "campaign_audience", { p_business_id: biz.id, p_outlet_id: null }), /Not allowed/);
    await expectError(rpc(outsider, "campaign_audience", { p_business_id: biz.id, p_outlet_id: null }), /Not allowed/);
  });
});

describe("sending an offer", () => {
  let first: Row;

  it("queues WhatsApp messages only to guests who said yes and have a phone", async () => {
    first = await send(owner, { channel: "whatsapp_email" });
    expect(first).toMatchObject({ queued: 2, skipped: 2, not_opted_in: 2, recent: 0, over_cap: 0, emails: 1, existing: false });

    const recipients = await recipientsOf(first.campaign_id);
    expect(recipients.map((r) => r.customer_id).sort()).toEqual([neha, rohan].sort());

    const jobs = await jobsOf(first.campaign_id);
    const whatsapp = jobs.filter((j) => j.channel === "whatsapp");
    const email = jobs.filter((j) => j.channel === "email");
    expect(whatsapp.map((j) => j.recipient).sort()).toEqual(["+919811100004", "+919829012345"]);
    expect(email.map((j) => j.recipient)).toEqual(["rohan@guest.in"]);
    // Nobody else's number, and no job for the guest without consent.
    expect(jobs.some((j) => j.recipient === "+919811100001")).toBe(false);

    const rohanRow = recipients.find((r) => r.customer_id === rohan)!;
    const rohanJob = whatsapp.find((j) => j.recipient === "+919829012345")!;
    expect(rohanRow.job_id).toBe(rohanJob.id);
    expect(rohanRow.unsubscribe_token).toMatch(/^[a-f0-9]{64}$/);
    expect(rohanJob.template).toBe("message");
    expect(rohanJob.dedupe_key).toBe(`campaign:${first.campaign_id}:${rohan}`);
    expect(rohanJob.payload).toMatchObject({ kind: "campaign", consent: "marketing", customer_id: rohan, business_name: "Brew and Bun" });
    const stop = `${APP}/u/${rohanRow.unsubscribe_token}`;
    expect(rohanJob.payload.text).toBe(
      `Hi Rohan, your coffee is on us this weekend.\n\nBrew and Bun, Main Shop\nTo stop offers: ${stop}`,
    );
    expect(rohanJob.payload.meta_template).toEqual({
      name_env: "META_WA_CAMPAIGN_TEMPLATE_NAME",
      params: ["Rohan", "Hi Rohan, your coffee is on us this weekend.", stop],
    });
    // The email carries the same text and stop link, without the Meta template.
    expect(email[0].payload.text).toBe(rohanJob.payload.text);
    expect(email[0].payload.meta_template).toBeUndefined();
    expect(email[0].dedupe_key).toBe(`campaign:${first.campaign_id}:${rohan}:email`);

    const nehaJob = whatsapp.find((j) => j.recipient === "+919811100004")!;
    expect(nehaJob.payload.text).toMatch(/^Hi Neha, your coffee/);

    const c = await db.query<Row>(`select * from public.campaigns where id = $1`, [first.campaign_id]);
    expect(c.rows[0]).toMatchObject({
      status: "queued",
      recipients_count: 2,
      skipped_count: 2,
      channel: "whatsapp_email",
      created_by: owner,
      segment: "all",
    });
    const audit = await db.query<Row>(`select * from public.audit_log where action = 'campaign.sent' and entity_id = $1`, [
      first.campaign_id,
    ]);
    expect(audit.rows).toHaveLength(1);
  });

  it("is idempotent on client_uuid (a double tap sends once)", async () => {
    await ageOffers();
    const clientUuid = randomUUID();
    const a = await send(owner, { client_uuid: clientUuid });
    const b = await send(owner, { client_uuid: clientUuid });
    expect(b).toMatchObject({ campaign_id: a.campaign_id, queued: 2, existing: true });
    expect(await jobsOf(a.campaign_id)).toHaveLength(2);
    // Another business cannot reuse it to read the offer.
    await expectError(send(outsider, { client_uuid: clientUuid }, other), /Not allowed/);
  });

  it("skips guests who got an offer in the last 24 hours", async () => {
    await expectError(send(owner), /Nobody in this group can get an offer right now/);
    const audience = await rpc<Row>(owner, "campaign_audience", { p_business_id: biz.id, p_outlet_id: null });
    expect(audience.segments.all).toMatchObject({ said_yes: 2, recent: 2, ready: 0 });

    const meera = await guest(biz, "Meera", "+919811100009", { marketing_opt_in: true });
    const r = await send(owner);
    expect(r).toMatchObject({ queued: 1, skipped: 4, recent: 2 });
    expect((await recipientsOf(r.campaign_id)).map((x) => x.customer_id)).toEqual([meera]);
  });

  it("allows at most 3 offers a day per business", async () => {
    // Today: the idempotency offer and Meera's offer. One more is allowed.
    await db.query(`update public.campaign_recipients set created_at = created_at - interval '2 days' where business_id = $1`, [
      biz.id,
    ]);
    const third = await send(owner);
    expect(third.queued).toBe(3);
    await db.query(`update public.campaign_recipients set created_at = created_at - interval '2 days' where business_id = $1`, [
      biz.id,
    ]);
    await expectError(send(owner), /up to 3 offers a day/);
    const audience = await rpc<Row>(owner, "campaign_audience", { p_business_id: biz.id, p_outlet_id: null });
    expect(audience.sent_today).toBe(3);
    // Another business has its own limit.
    expect((await send(outsider, {}, other)).queued).toBe(1);
    await ageOffers();
    await ageOffers(other);
  });

  it("checks what was typed and the WhatsApp switch", async () => {
    await expectError(send(owner, { message: "x".repeat(1001) }), /up to 1,000 characters/);
    await expectError(send(owner, { message: "   \n " }), /up to 1,000 characters/);
    await expectError(send(owner, { name: "" }), /name of up to 80/);
    await expectError(send(owner, { segment: "everyone" }), /Unknown guest group/);
    await expectError(send(owner, { app_url: "javascript:alert(1)" }), /app address/);
    await expectError(send(owner, { channel: "sms" }), /Unknown channel/);

    await db.query(`update public.businesses set notify_whatsapp_enabled = false where id = $1`, [biz.id]);
    try {
      await expectError(send(owner), /WhatsApp messages are switched off/);
    } finally {
      await db.query(`update public.businesses set notify_whatsapp_enabled = true where id = $1`, [biz.id]);
    }
    // A group with nobody in it.
    await expectError(send(owner, { segment: "regulars" }), /Nobody in this group/);
  });
});

describe("permissions and tenants", () => {
  it("refuses people without guests.message and other businesses", async () => {
    await expectError(send(cashier), /Not allowed/);
    await expectError(send(captain), /Not allowed/);
    await expectError(send(outsider), /Not allowed/);
    await expectError(send(owner, { business_id: other.id }), /Not allowed/);
    await expectError(rpc(owner, "send_campaign", { p: JSON.stringify({ business_id: "nope" }) }), /Not allowed/);
  });

  it("checks outlet access for an offer to one outlet", async () => {
    outlet2 = await asUser(db, owner, async (s) => {
      const o = await s.one<{ id: string }>(
        `insert into public.outlets (business_id, name, state_code, kind) values ($1, 'Cafe Two', '27', 'restaurant') returning id`,
        [biz.id],
      );
      return o.id;
    });
    await addMember(db, biz, managerMain, "manager", { outletIds: [biz.outletId] });
    await expectError(send(managerMain, { outlet_id: outlet2 }), /Not allowed/);
    await expectError(rpc(managerMain, "campaign_audience", { p_business_id: biz.id, p_outlet_id: outlet2 }), /Not allowed/);
    // Nobody has eaten at Cafe Two yet.
    await expectError(send(owner, { outlet_id: outlet2 }), /Nobody in this group/);
    // With two outlets, an offer to everyone is signed with the business name only.
    const a = await rpc<Row>(owner, "campaign_audience", { p_business_id: biz.id, p_outlet_id: null });
    expect(a.sender_label).toBe("Brew and Bun");
  });

  it("lets only guests.message read offers, and never the opt-out tokens", async () => {
    const ownRows = await asUser(db, messenger, (s) => s.query(`select id from public.campaigns where business_id = $1`, [biz.id]));
    expect(ownRows.length).toBeGreaterThan(0);
    expect(await asUser(db, cashier, (s) => s.query(`select id from public.campaigns`))).toHaveLength(0);
    expect(await asUser(db, outsider, (s) => s.query(`select id from public.campaigns where business_id = $1`, [biz.id]))).toHaveLength(0);
    expect(
      await asUser(db, outsider, (s) => s.query(`select id from public.campaign_recipients where business_id = $1`, [biz.id])),
    ).toHaveLength(0);

    // Phone numbers need customers.view as well.
    expect(await asUser(db, messenger, (s) => s.query(`select id from public.campaign_recipients`))).toHaveLength(0);
    expect((await asUser(db, manager, (s) => s.query(`select id, phone from public.campaign_recipients`))).length).toBeGreaterThan(0);
    await expectError(
      asUser(db, owner, (s) => s.query(`select unsubscribe_token from public.campaign_recipients`)),
      /permission denied/,
    );

    // No direct writes.
    await expectError(
      asUser(db, owner, (s) =>
        s.query(
          `insert into public.campaigns (business_id, name, segment, message, client_uuid) values ($1, 'x', 'all', 'x', $2)`,
          [biz.id, randomUUID()],
        ),
      ),
      /permission denied/,
    );
    await expectError(
      asUser(db, owner, (s) => s.query(`update public.campaigns set name = 'x' where business_id = $1`, [biz.id])),
      /permission denied/,
    );
    await expectError(asUser(db, owner, (s) => s.query(`delete from public.campaign_recipients`)), /permission denied/);
  });

  it("keeps lists and stats inside the business", async () => {
    const list = await rpc<Row>(owner, "campaign_list", { p_business_id: biz.id, p_offset: 0, p_limit: 25 });
    expect(list.total).toBe(4);
    expect(list.rows.every((r: Row) => r.segment === "all")).toBe(true);
    const otherList = await rpc<Row>(outsider, "campaign_list", { p_business_id: other.id, p_offset: 0, p_limit: 25 });
    expect(otherList.total).toBe(1);
    await expectError(rpc(outsider, "campaign_list", { p_business_id: biz.id, p_offset: 0, p_limit: 25 }), /Not allowed/);
    await expectError(rpc(cashier, "campaign_list", { p_business_id: biz.id, p_offset: 0, p_limit: 25 }), /Not allowed/);

    const id = list.rows[0].id;
    await expectError(rpc(outsider, "campaign_stats", { p_campaign_id: id }), /Not allowed/);
    await expectError(rpc(outsider, "campaign_recipient_list", { p_campaign_id: id, p_offset: 0, p_limit: 50 }), /Not allowed/);
    await expectError(rpc(outsider, "cancel_campaign", { p_campaign_id: id }), /Not allowed/);
    await expectError(rpc(cashier, "campaign_stats", { p_campaign_id: id }), /Not allowed/);
    await expectError(rpc(owner, "campaign_stats", { p_campaign_id: randomUUID() }), /Offer not found/);

    // The other business's offer never reached this business's guest with the same number.
    const otherJobs = await db.query<Row>(
      `select payload from public.notification_jobs where business_id = $1 and related_table = 'campaigns'`,
      [other.id],
    );
    expect(otherJobs.rows.map((j) => j.payload.customer_id)).toEqual([otherGuest]);
  });
});

describe("figures", () => {
  it("counts sent, failed and guests who came back within 14 days", async () => {
    await ageOffers();
    const before = await bill(rohan); // before the offer: does not count
    expect(before).toBeGreaterThan(0);
    const offer = await send(owner, { message: "Rain special: chai + pakoda for ₹99 till 8 PM." });
    const jobs = await jobsOf(offer.campaign_id);
    const byPhone = Object.fromEntries(jobs.map((j) => [j.recipient, j.id]));

    let stats = await rpc<Row>(messenger, "campaign_stats", { p_campaign_id: offer.campaign_id });
    expect(stats).toMatchObject({ recipients: 3, waiting: 3, sent: 0, failed: 0, came_back: 0, sales_paise: 0, state: "sending" });

    await finishJob(byPhone["+919829012345"], true); // Rohan: sent
    await finishJob(byPhone["+919811100004"], false); // Neha: failed
    const rohanTotal = await bill(rohan, 300_00);
    await bill(neha); // her message failed: not counted
    let c = await db.query<Row>(`select status, sent_at from public.campaigns where id = $1`, [offer.campaign_id]);
    expect(c.rows[0].status).toBe("queued"); // Meera's message is still waiting

    await finishJob(byPhone["+919811100009"], true);
    c = await db.query<Row>(`select status, sent_at from public.campaigns where id = $1`, [offer.campaign_id]);
    expect(c.rows[0].status).toBe("sent");
    expect(c.rows[0].sent_at).not.toBeNull();

    stats = await rpc<Row>(owner, "campaign_stats", { p_campaign_id: offer.campaign_id });
    expect(stats).toMatchObject({
      recipients: 3,
      waiting: 0,
      sent: 2,
      failed: 1,
      withdrawn: 0,
      came_back: 1,
      came_back_bills: 1,
      sales_paise: rohanTotal,
      state: "sent",
    });

    // The recipients list: masked phones; names only with customers.view.
    const ownerView = await rpc<Row>(owner, "campaign_recipient_list", { p_campaign_id: offer.campaign_id, p_offset: 0, p_limit: 50 });
    expect(ownerView.total).toBe(3);
    const rohanRow = ownerView.rows.find((r: Row) => r.customer_id === rohan);
    expect(rohanRow).toMatchObject({ name: "rohan sharma", phone: "98290 •••••", status: "sent", came_back: true, opted_out: false });
    expect(ownerView.rows.find((r: Row) => r.customer_id === neha)).toMatchObject({ status: "failed", came_back: false });
    expect(ownerView.rows.find((r: Row) => r.customer_id === neha).error).toMatch(/Not on WhatsApp/);
    const messengerView = await rpc<Row>(messenger, "campaign_recipient_list", {
      p_campaign_id: offer.campaign_id,
      p_offset: 0,
      p_limit: 50,
    });
    expect(messengerView.rows.every((r: Row) => r.name === null && r.customer_id === null)).toBe(true);
    expect(messengerView.rows.map((r: Row) => r.phone)).toContain("98290 •••••");

    // A bill more than 14 days after the offer does not count.
    await db.query(`update public.campaigns set queued_at = queued_at - interval '20 days' where id = $1`, [offer.campaign_id]);
    stats = await rpc<Row>(owner, "campaign_stats", { p_campaign_id: offer.campaign_id });
    expect(stats).toMatchObject({ came_back: 0, sales_paise: 0 });

    const list = await rpc<Row>(owner, "campaign_list", { p_business_id: biz.id, p_offset: 0, p_limit: 1 });
    expect(list.rows).toHaveLength(1);
    expect(list.rows[0]).toMatchObject({ id: offer.campaign_id, sent: 2, failed: 1, state: "sent", recipients_count: 3 });
  });

  it("stops an offer that is still going out", async () => {
    await ageOffers();
    const offer = await send(manager);
    await expectError(rpc(cashier, "cancel_campaign", { p_campaign_id: offer.campaign_id }), /Not allowed/);
    const r = await rpc<Row>(messenger, "cancel_campaign", { p_campaign_id: offer.campaign_id });
    expect(r.withdrawn).toBe(3);
    expect(await jobsOf(offer.campaign_id)).toHaveLength(0);
    expect((await recipientsOf(offer.campaign_id)).every((x) => x.job_id === null)).toBe(true);
    const stats = await rpc<Row>(owner, "campaign_stats", { p_campaign_id: offer.campaign_id });
    expect(stats).toMatchObject({ recipients: 3, withdrawn: 3, waiting: 0, state: "cancelled" });
    await expectError(rpc(owner, "cancel_campaign", { p_campaign_id: offer.campaign_id }), /already stopped/);
    // A stopped offer's guests can get the next one.
    const audience = await rpc<Row>(owner, "campaign_audience", { p_business_id: biz.id, p_outlet_id: null });
    expect(audience.segments.all.recent).toBe(0);

    // Nothing left to withdraw.
    await ageOffers();
    const done = await send(owner);
    for (const job of await jobsOf(done.campaign_id)) await finishJob(job.id, true);
    await expectError(rpc(owner, "cancel_campaign", { p_campaign_id: done.campaign_id }), /already gone out/);
  });
});

describe("opting out by link", () => {
  it("is for the server only", async () => {
    const [row] = await recipientsOf((await db.query<Row>(`select id from public.campaigns where business_id = $1 limit 1`, [biz.id])).rows[0].id);
    await expectError(rpc(owner, "unsubscribe_marketing", { p_token: row.unsubscribe_token }), /permission denied/);
    await expectError(asAnon(db, (s) => s.rpc("unsubscribe_marketing", { p_token: row.unsubscribe_token })), /permission denied/);
    await expectError(asAnon(db, (s) => s.rpc("campaign_unsubscribe_info", { p_token: row.unsubscribe_token })), /permission denied/);
    await expectError(rpc(owner, "campaign_unsubscribe_info", { p_token: row.unsubscribe_token }), /permission denied/);
  });

  it("turns offers off for that guest only, once, and keeps bills on WhatsApp", async () => {
    const r = await db.query<Row>(
      `select cr.unsubscribe_token, cr.campaign_id from public.campaign_recipients cr where cr.customer_id = $1 order by cr.created_at desc limit 1`,
      [rohan],
    );
    const token = r.rows[0].unsubscribe_token;

    const info = await asService(db, (s) => s.rpc<Row>("campaign_unsubscribe_info", { p_token: token }));
    expect(info).toEqual({ business_name: "Brew and Bun", opted_out: false });

    const out = await asService(db, (s) => s.rpc<Row>("unsubscribe_marketing", { p_token: token }));
    expect(out).toEqual({ business_name: "Brew and Bun", already: false });
    const c = await db.query<Row>(
      `select marketing_opt_in, marketing_opt_in_at, whatsapp_opt_in from public.customers where id = $1`,
      [rohan],
    );
    expect(c.rows[0]).toEqual({ marketing_opt_in: false, marketing_opt_in_at: null, whatsapp_opt_in: true });
    const nehaNow = await db.query<Row>(`select marketing_opt_in from public.customers where id = $1`, [neha]);
    expect(nehaNow.rows[0].marketing_opt_in).toBe(true);

    const rec = await db.query<Row>(`select unsubscribed_at from public.campaign_recipients where unsubscribe_token = $1`, [token]);
    expect(rec.rows[0].unsubscribed_at).not.toBeNull();
    const audit = await db.query<Row>(
      `select actor_id, after from public.audit_log where action = 'customer.marketing_opt_out' and entity_id = $1`,
      [rohan],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]).toMatchObject({ actor_id: null, after: { marketing_opt_in: false, source: "opt_out_link" } });

    // Idempotent.
    const again = await asService(db, (s) => s.rpc<Row>("unsubscribe_marketing", { p_token: token }));
    expect(again).toEqual({ business_name: "Brew and Bun", already: true });
    expect(
      (await db.query(`select 1 from public.audit_log where action = 'customer.marketing_opt_out' and entity_id = $1`, [rohan])).rows,
    ).toHaveLength(1);
    expect(await asService(db, (s) => s.rpc<Row>("campaign_unsubscribe_info", { p_token: token }))).toMatchObject({ opted_out: true });

    // The stats show it; the next offer skips Rohan.
    const stats = await rpc<Row>(owner, "campaign_stats", { p_campaign_id: r.rows[0].campaign_id });
    expect(stats.opted_out).toBe(1);
    await ageOffers();
    const next = await send(owner);
    expect((await recipientsOf(next.campaign_id)).map((x) => x.customer_id)).not.toContain(rohan);

    // Unknown and malformed links.
    expect(await asService(db, (s) => s.rpc("campaign_unsubscribe_info", { p_token: "x".repeat(64) }))).toBeNull();
    expect(await asService(db, (s) => s.rpc("campaign_unsubscribe_info", { p_token: "bad token" }))).toBeNull();
    await expectError(asService(db, (s) => s.rpc("unsubscribe_marketing", { p_token: "x".repeat(64) })), /not valid/);
    await expectError(asService(db, (s) => s.rpc("unsubscribe_marketing", { p_token: "'; drop table x" })), /not valid/);
    expect(priya).toBeTruthy();
    expect(kavya).toBeTruthy();
  });
});

describe("an offer for one outlet", () => {
  it("reaches only guests who ate there, is signed with the outlet and stays with that outlet's team", async () => {
    await ageOffers();
    await db.query(
      `insert into public.invoice_series (business_id, outlet_id, document_type, prefix, financial_year)
       values ($1, $2, 'invoice', 'W2', public.financial_year(public.ist_today())),
              ($1, $2, 'credit_note', 'W2CN', public.financial_year(public.ist_today()))`,
      [biz.id, outlet2],
    );
    const isha = await guest(biz, "Isha Rao", "+919811100022", { marketing_opt_in: true, email: "isha@guest.in" });
    await bill(isha, 180_00, outlet2);

    const audience = await rpc<Row>(owner, "campaign_audience", { p_business_id: biz.id, p_outlet_id: outlet2 });
    expect(audience.segments.all).toEqual({ total: 1, said_yes: 1, recent: 0, ready: 1 });
    expect(audience.sender_label).toBe("Brew and Bun, Cafe Two");

    const offer = await send(owner, { outlet_id: outlet2, channel: "whatsapp_email" });
    expect(offer).toMatchObject({ queued: 1, skipped: 0, emails: 1, existing: false });
    const [rec] = await recipientsOf(offer.campaign_id);
    expect(rec.customer_id).toBe(isha);
    const jobs = await jobsOf(offer.campaign_id);
    const whatsapp = jobs.find((j) => j.channel === "whatsapp")!;
    const email = jobs.find((j) => j.channel === "email")!;
    expect(whatsapp.recipient).toBe("+919811100022");
    expect(whatsapp.payload.text).toBe(
      `Hi Isha, your coffee is on us this weekend.\n\nBrew and Bun, Cafe Two\nTo stop offers: ${APP}/u/${rec.unsubscribe_token}`,
    );
    expect(email.recipient).toBe("isha@guest.in");

    // Done only when the email has gone out too.
    await finishJob(whatsapp.id, true);
    const status = async () =>
      (await db.query<Row>(`select status from public.campaigns where id = $1`, [offer.campaign_id])).rows[0].status;
    expect(await status()).toBe("queued");
    await finishJob(email.id, true);
    expect(await status()).toBe("sent");

    // A manager of the main outlet only cannot see, read or stop it.
    const list = await rpc<Row>(managerMain, "campaign_list", { p_business_id: biz.id, p_offset: 0, p_limit: 100 });
    expect(list.rows.map((r: Row) => r.id)).not.toContain(offer.campaign_id);
    expect(list.total).toBe(list.rows.length);
    await expectError(rpc(managerMain, "campaign_stats", { p_campaign_id: offer.campaign_id }), /Not allowed/);
    await expectError(
      rpc(managerMain, "campaign_recipient_list", { p_campaign_id: offer.campaign_id, p_offset: 0, p_limit: 50 }),
      /Not allowed/,
    );
    await expectError(rpc(managerMain, "cancel_campaign", { p_campaign_id: offer.campaign_id }), /Not allowed/);
    expect(
      await asUser(db, managerMain, (s) => s.query(`select id from public.campaigns where id = $1`, [offer.campaign_id])),
    ).toHaveLength(0);
    expect(
      await asUser(db, managerMain, (s) =>
        s.query(`select id from public.campaign_recipients where campaign_id = $1`, [offer.campaign_id]),
      ),
    ).toHaveLength(0);
  });
});

describe("stopping while a message is being sent", () => {
  it("withdraws only messages not picked up, and a late finish does not reopen the offer", async () => {
    await ageOffers();
    const offer = await send(owner);
    const jobs = await jobsOf(offer.campaign_id);
    expect(jobs.length).toBeGreaterThan(1);
    // The worker has just picked up the first message.
    await db.query(`update public.notification_jobs set status = 'sending', locked_at = now(), attempts = 1 where id = $1`, [
      jobs[0].id,
    ]);

    const r = await rpc<Row>(owner, "cancel_campaign", { p_campaign_id: offer.campaign_id });
    expect(r.withdrawn).toBe(jobs.length - 1);
    await finishJob(jobs[0].id, true);

    const c = await db.query<Row>(`select status from public.campaigns where id = $1`, [offer.campaign_id]);
    expect(c.rows[0].status).toBe("cancelled");
    const stats = await rpc<Row>(owner, "campaign_stats", { p_campaign_id: offer.campaign_id });
    expect(stats).toMatchObject({ sent: 1, waiting: 0, withdrawn: jobs.length - 1, state: "cancelled" });
  });
});

describe("offer messages stay out of the staff outbox", () => {
  it("staff cannot read offer jobs (their text holds the stop link) or queue them again", async () => {
    await ageOffers();
    const offer = await send(owner);
    const jobs = await jobsOf(offer.campaign_id);
    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs.every((j) => String(j.payload.text).includes(`${APP}/u/`))).toBe(true);

    // A bill receipt job of the same business, for comparison.
    const receipt = await db.query<{ id: string }>(
      `insert into public.notification_jobs (business_id, channel, template, recipient, payload, related_table, related_id, status, created_by)
       values ($1, 'whatsapp', 'invoice', '+919811100001', '{}', 'sales_invoices', gen_random_uuid(), 'failed', $2) returning id`,
      [biz.id, owner],
    );
    const receiptId = receipt.rows[0].id;

    // sales.view_all reads the receipt job, never an offer job (not even by id or by its offer).
    for (const user of [owner, manager]) {
      const seen = await asUser(db, user, (s) =>
        s.query<Row>(`select id, related_table, payload from public.notification_jobs where business_id = $1`, [biz.id]),
      );
      expect(seen.map((j) => j.id)).toContain(receiptId);
      expect(seen.filter((j) => j.related_table === "campaigns")).toEqual([]);
      expect(
        await asUser(db, user, (s) =>
          s.query(`select id from public.notification_jobs where id = any ($1) or related_id = $2`, [
            jobs.map((j) => j.id),
            offer.campaign_id,
          ]),
        ),
      ).toHaveLength(0);
    }

    // The offer screens still get their figures (through the functions).
    await finishJob(jobs[0].id, false);
    const stats = await rpc<Row>(owner, "campaign_stats", { p_campaign_id: offer.campaign_id });
    expect(stats).toMatchObject({ failed: 1 });

    // "Send again" (bill receipts) cannot re-queue an offer message: it looks unknown.
    for (const user of [owner, manager, cashier]) {
      await expectError(rpc(user, "retry_notification_job", { p_job_id: jobs[0].id }), /^Not allowed$/);
    }
    const after = await db.query<Row>(`select status, attempts from public.notification_jobs where id = $1`, [jobs[0].id]);
    expect(after.rows[0].status).toBe("failed");
    // A receipt is still retried as before.
    await rpc(owner, "retry_notification_job", { p_job_id: receiptId });
    const retried = await db.query<Row>(`select status, attempts from public.notification_jobs where id = $1`, [receiptId]);
    expect(retried.rows[0]).toMatchObject({ status: "queued", attempts: 0 });
    await expectError(rpc(outsider, "retry_notification_job", { p_job_id: receiptId }), /^Not allowed$/);
    await db.query(`delete from public.notification_jobs where id = $1`, [receiptId]);
  });
});
