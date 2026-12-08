import { beforeAll, describe, expect, it } from "vitest";
import {
  addMember,
  asAnon,
  asService,
  asUser,
  createBusiness,
  createDb,
  createUser,
  expectError,
  type Db,
  type TestBusiness,
} from "./harness";

let db: Db;
let owner: string, cashier: string, outsider: string;
let biz: TestBusiness, other: TestBusiness;
let optedIn: string, emailOnly: string, otherGuest: string;

const SIGNATURE = "public.queue_message(uuid, text, text, jsonb, text, uuid, uuid, text)";

function payload(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    kind: "night_report",
    subject: "Night report",
    text: "Sales today: ₹42,180.00 from 112 bills.",
    html: null,
    business_name: "Brew & Bun",
    brand_color: "#191D3D",
    consent: "none",
    customer_id: null,
    meta_template: null,
    ...overrides,
  });
}

interface QueueArgs {
  business?: TestBusiness;
  channel?: string;
  recipient?: string | null;
  payload?: string;
  relatedTable?: string | null;
  relatedId?: string | null;
  actor?: string | null;
  dedupe?: string | null;
}

function queueArgs(a: QueueArgs = {}) {
  return {
    p_business_id: (a.business ?? biz).id,
    p_channel: a.channel ?? "email",
    p_recipient: a.recipient === undefined ? "owner@brewbun.in" : a.recipient,
    p_payload: a.payload ?? payload(),
    p_related_table: a.relatedTable ?? null,
    p_related_id: a.relatedId ?? null,
    p_actor: a.actor ?? null,
    p_dedupe_key: a.dedupe ?? null,
  };
}

const queue = (a: QueueArgs = {}) => asService(db, (s) => s.rpc<string | null>("queue_message", queueArgs(a)));

async function countJobs(businessId: string): Promise<number> {
  const r = await db.query<{ n: number }>(
    `select count(*)::int as n from public.notification_jobs where business_id = $1 and template = 'message'`,
    [businessId],
  );
  return r.rows[0].n;
}

async function guest(business: TestBusiness, name: string, phone: string, whatsapp: boolean, marketing: boolean) {
  const r = await db.query<{ id: string }>(
    `insert into public.customers (business_id, name, phone, email, whatsapp_opt_in, marketing_opt_in)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [business.id, name, phone, `${name.toLowerCase()}@guest.in`, whatsapp, marketing],
  );
  return r.rows[0].id;
}

beforeAll(async () => {
  db = await createDb();
  owner = await createUser(db, "owner@brewbun.in");
  cashier = await createUser(db, "cashier@brewbun.in");
  outsider = await createUser(db, "owner@otherplace.in");
  biz = await createBusiness(db, owner, { name: "Brew & Bun", prefix: "B" });
  other = await createBusiness(db, outsider, { name: "Other Place", prefix: "O" });
  await addMember(db, biz, cashier, "cashier");
  optedIn = await guest(biz, "Anita", "+919812345678", true, true);
  emailOnly = await guest(biz, "Rahul", "+919812345679", false, false);
  otherGuest = await guest(other, "Neha", "+919812345670", true, true);
});

describe("queue_message: who may call it", () => {
  it("is for the server only", async () => {
    const r = await db.query<{ auth: boolean; anon: boolean; service: boolean }>(
      `select has_function_privilege('authenticated', '${SIGNATURE}', 'execute') as auth,
              has_function_privilege('anon', '${SIGNATURE}', 'execute') as anon,
              has_function_privilege('service_role', '${SIGNATURE}', 'execute') as service`,
    );
    expect(r.rows[0]).toEqual({ auth: false, anon: false, service: true });

    await expectError(asUser(db, owner, (s) => s.rpc("queue_message", queueArgs())), /permission denied/);
    await expectError(asUser(db, cashier, (s) => s.rpc("queue_message", queueArgs())), /permission denied/);
    await expectError(asAnon(db, (s) => s.rpc("queue_message", queueArgs())), /permission denied/);
    expect(await countJobs(biz.id)).toBe(0);
  });

  it("can be called by other security definer functions", async () => {
    await db.exec(`
      create function public.test_queue_alert(p_business_id uuid) returns uuid
      language sql security definer set search_path = public, pg_temp as $$
        select public.queue_message(p_business_id, 'email', 'manager@brewbun.in',
          '{"kind":"feedback_alert","subject":"Low rating","text":"Table 4 rated 2/5","consent":"none"}'::jsonb)
      $$;
      grant execute on function public.test_queue_alert(uuid) to authenticated;
    `);
    const id = await asUser(db, owner, (s) => s.rpc<string>("test_queue_alert", { p_business_id: biz.id }));
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    await db.exec(`delete from public.notification_jobs; drop function public.test_queue_alert(uuid);`);
  });
});

describe("queue_message: queueing", () => {
  it("queues a 'message' job with the payload, recipient, relation and actor", async () => {
    const relatedId = "44444444-4444-4444-8444-444444444444";
    const id = await queue({
      recipient: "  owner@brewbun.in ",
      relatedTable: "day_closes",
      relatedId,
      actor: owner,
      dedupe: " night_report:2026-12-08:email ",
    });
    expect(id).toBeTruthy();
    const job = (
      await db.query<Record<string, unknown>>(
        `select business_id, channel, template, recipient, payload, related_table, related_id, created_by,
                dedupe_key, status, attempts
         from public.notification_jobs where id = $1`,
        [id],
      )
    ).rows[0];
    expect(job).toMatchObject({
      business_id: biz.id,
      channel: "email",
      template: "message",
      recipient: "owner@brewbun.in",
      related_table: "day_closes",
      related_id: relatedId,
      created_by: owner,
      dedupe_key: "night_report:2026-12-08:email",
      status: "queued",
      attempts: 0,
    });
    expect(job.payload).toMatchObject({ kind: "night_report", consent: "none", text: "Sales today: ₹42,180.00 from 112 bills." });
  });

  it("is claimed by the worker with its payload", async () => {
    const claimed = await asService(db, (s) =>
      s.query<{ template: string; payload: { kind: string }; dedupe_key: string | null }>(
        `select template, payload, dedupe_key from public.claim_notification_jobs(50)`,
      ),
    );
    expect(claimed).toHaveLength(1);
    expect(claimed[0]).toMatchObject({ template: "message", payload: { kind: "night_report" } });
    expect(claimed[0].dedupe_key).toBe("night_report:2026-12-08:email");
  });

  it("returns null for a blank or impossible recipient", async () => {
    const before = await countJobs(biz.id);
    expect(await queue({ recipient: "   " })).toBeNull();
    expect(await queue({ recipient: null })).toBeNull();
    expect(await queue({ recipient: `${"a".repeat(250)}@x.in` })).toBeNull();
    expect(await countJobs(biz.id)).toBe(before);
  });

  it("returns null when the business has switched the channel off", async () => {
    const before = await countJobs(biz.id);
    await db.query(`update public.businesses set notify_whatsapp_enabled = false where id = $1`, [biz.id]);
    expect(await queue({ channel: "whatsapp", recipient: "+919800000001" })).toBeNull();
    // Email is a separate switch.
    expect(await queue({ channel: "email" })).toBeTruthy();
    await db.query(`update public.businesses set notify_whatsapp_enabled = true, notify_email_enabled = false where id = $1`, [biz.id]);
    expect(await queue({ channel: "email" })).toBeNull();
    expect(await queue({ channel: "whatsapp", recipient: "+919800000001" })).toBeTruthy();
    await db.query(`update public.businesses set notify_email_enabled = true where id = $1`, [biz.id]);
    expect(await countJobs(biz.id)).toBe(before + 2);
  });

  it("queues a dedupe key once per business", async () => {
    const before = await countJobs(biz.id);
    const first = await queue({ dedupe: "feedback_alert:abc" });
    expect(first).toBeTruthy();
    expect(await queue({ dedupe: "feedback_alert:abc" })).toBeNull();
    expect(await queue({ channel: "whatsapp", recipient: "+919800000001", dedupe: "feedback_alert:abc" })).toBeNull();
    // Another business may use the same key, and jobs without a key never clash.
    expect(await queue({ business: other, recipient: "owner@otherplace.in", dedupe: "feedback_alert:abc" })).toBeTruthy();
    expect(await queue()).toBeTruthy();
    expect(await queue()).toBeTruthy();
    expect(await countJobs(biz.id)).toBe(before + 3);
  });
});

describe("queue_message: guest consent", () => {
  const toGuest = (consent: string, customerId: string, channel: string, recipient: string) =>
    queue({ channel, recipient, payload: payload({ kind: "loyalty", consent, customer_id: customerId }) });

  it("needs WhatsApp opt-in for transactional WhatsApp, nothing extra for email", async () => {
    expect(await toGuest("transactional", optedIn, "whatsapp", "+919812345678")).toBeTruthy();
    expect(await toGuest("transactional", emailOnly, "whatsapp", "+919812345679")).toBeNull();
    expect(await toGuest("transactional", emailOnly, "email", "rahul@guest.in")).toBeTruthy();
  });

  it("needs marketing opt-in for offers on both channels", async () => {
    expect(await toGuest("marketing", optedIn, "whatsapp", "+919812345678")).toBeTruthy();
    expect(await toGuest("marketing", optedIn, "email", "anita@guest.in")).toBeTruthy();
    expect(await toGuest("marketing", emailOnly, "whatsapp", "+919812345679")).toBeNull();
    expect(await toGuest("marketing", emailOnly, "email", "rahul@guest.in")).toBeNull();

    await db.query(`update public.customers set marketing_opt_in = false where id = $1`, [optedIn]);
    expect(await toGuest("marketing", optedIn, "whatsapp", "+919812345678")).toBeNull();
    await db.query(`update public.customers set marketing_opt_in = true where id = $1`, [optedIn]);
  });

  it("never queues for a guest of another business", async () => {
    const before = await countJobs(biz.id);
    expect(await toGuest("transactional", otherGuest, "whatsapp", "+919812345670")).toBeNull();
    expect(await toGuest("marketing", otherGuest, "email", "neha@guest.in")).toBeNull();
    expect(await toGuest("transactional", "99999999-9999-4999-8999-999999999999", "email", "x@guest.in")).toBeNull();
    expect(await countJobs(biz.id)).toBe(before);
  });
});

describe("queue_message: malformed calls", () => {
  it("rejects an unknown channel and a bad payload", async () => {
    await expectError(queue({ channel: "sms" }), /Unknown message channel/);
    await expectError(queue({ payload: JSON.stringify(["not", "an", "object"]) }), /must be a JSON object/);
    await expectError(queue({ payload: payload({ text: "  " }) }), /has no text/);
    await expectError(queue({ payload: payload({ text: "\n\t \n" }) }), /has no text/);
    await expectError(queue({ payload: payload({ kind: "" }) }), /needs a kind/);
    await expectError(queue({ payload: payload({ consent: undefined }) }), /which consent/);
    await expectError(queue({ payload: payload({ consent: "maybe" }) }), /which consent/);
    await expectError(queue({ payload: payload({ consent: "marketing" }) }), /needs customer_id/);
    await expectError(queue({ payload: payload({ consent: "marketing", customer_id: "abc" }) }), /must be a uuid/);
    await expectError(queue({ business: { ...biz, id: "99999999-9999-4999-8999-999999999999" } }), /Business not found/);
  });

  it("rejects a meta_template the worker could not use, and never another environment variable", async () => {
    for (const meta of [
      "META_WA_CAMPAIGN_TEMPLATE_NAME",
      { params: ["a"] },
      { name_env: "SUPABASE_SERVICE_ROLE_KEY", params: [] },
      { name_env: "meta_wa_campaign_template_name", params: [] },
      { name_env: "META_WA_CAMPAIGN_TEMPLATE_NAME", params: "a" },
      { name_env: "META_WA_CAMPAIGN_TEMPLATE_NAME", params: [{ nested: true }] },
      { name_env: "META_WA_CAMPAIGN_TEMPLATE_NAME", params: [null] },
      { name_env: "META_WA_CAMPAIGN_TEMPLATE_NAME", params: Array.from({ length: 21 }, (_, i) => String(i)) },
    ]) {
      await expectError(queue({ payload: payload({ meta_template: meta }) }), /meta_template needs a name_env/);
    }
    // Text and number params, no params, or no template at all are fine.
    for (const meta of [
      { name_env: "META_WA_NIGHT_REPORT_TEMPLATE_NAME", params: ["₹42,180.00", 112] },
      { name_env: "META_WA_NIGHT_REPORT_TEMPLATE_NAME" },
      { name_env: "META_WA_NIGHT_REPORT_TEMPLATE_NAME", params: null },
      null,
    ]) {
      expect(await queue({ payload: payload({ meta_template: meta }) })).toBeTruthy();
    }
  });
});

describe("queue_message: never breaks the caller over the data", () => {
  it("queues WhatsApp text over 4096 characters; the worker marks it failed", async () => {
    // Raising here would roll back the caller's transaction (closing the day, a guest's feedback).
    expect(
      await queue({ channel: "whatsapp", recipient: "+919812345678", payload: payload({ text: "x".repeat(4097) }) }),
    ).toBeTruthy();
    expect(await queue({ payload: payload({ text: "x".repeat(4097) }) })).toBeTruthy();
  });

  it("returns null instead of raising inside another function's transaction", async () => {
    await db.exec(`
      create function public.test_close_day(p_business_id uuid, p_customer uuid) returns text
      language plpgsql security definer set search_path = public, pg_temp as $$
      declare v_job uuid;
      begin
        -- e.g. a guest who never agreed to offers: nothing queued, the caller carries on.
        v_job := public.queue_message(p_business_id, 'whatsapp', '+919812345679',
          jsonb_build_object('kind', 'campaign', 'text', 'Offer', 'consent', 'marketing', 'customer_id', p_customer));
        return coalesce(v_job::text, 'skipped');
      end $$;
    `);
    const r = await asService(db, (s) =>
      s.query<{ result: string }>(`select public.test_close_day($1, $2) as result`, [biz.id, emailOnly]),
    );
    expect(r[0].result).toBe("skipped");
    await db.exec(`drop function public.test_close_day(uuid, uuid);`);
  });
});

describe("notification_jobs with messages", () => {
  it("are visible to the owner but not to another business, and cannot be written by users", async () => {
    const own = await asUser(db, owner, (s) =>
      s.query(`select id from public.notification_jobs where business_id = $1 and template = 'message'`, [biz.id]),
    );
    expect(own.length).toBeGreaterThan(0);
    const foreign = await asUser(db, outsider, (s) =>
      s.query(`select id from public.notification_jobs where business_id = $1`, [biz.id]),
    );
    expect(foreign).toHaveLength(0);
    await expectError(
      asUser(db, owner, (s) =>
        s.query(
          `insert into public.notification_jobs (business_id, channel, template, recipient, dedupe_key)
           values ($1, 'email', 'message', 'x@y.in', 'k')`,
          [biz.id],
        ),
      ),
      /permission denied/,
    );
  });

  it("limit the dedupe key length", async () => {
    await expectError(queue({ dedupe: "k".repeat(201) }), /check constraint|violates/);
  });
});
