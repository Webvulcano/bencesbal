import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "./fake-db";
import { reg, ticket } from "./fixtures";

const state = vi.hoisted(() => ({ db: null, sent: [], pending: [], failFor: null, admin: true }));

vi.mock("next/server", () => ({ after: (fn) => state.pending.push(fn) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/admin-auth", () => ({
  requireAdmin: async () => {
    if (!state.admin) throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/lib/supabase-admin", () => ({ getSupabaseAdmin: () => state.db }));
vi.mock("@/lib/mailer", () => ({
  sendMail: async (m) => {
    if (m.to === state.failFor) throw new Error("SMTP down");
    state.sent.push(m);
  },
}));
vi.mock("@/lib/pdf/ticket", () => ({ buildTicketsPdf: (r) => `PDF:${r.tickets.map((t) => t.holder_name).join(",")}` }));

const { markPaid, cancelRegistration, createGuest, setPrinted, setCapacity, renameMember, restoreMemberName } = await import("@/app/admin/actions");
const { submitRegistration } = await import("@/app/(jelentkezes)/actions");

const form = (ref) => {
  const f = new FormData();
  f.set("ref", ref);
  return f;
};
// Runs the after() callbacks, like Next.js does once the response is sent.
const flush = async () => {
  while (state.pending.length) await state.pending.shift()();
};
const mails = () => state.sent.map((m) => ({ to: m.to, subject: m.subject.split(" — ")[0], pdf: m.attachments?.map((a) => a.content) ?? [] }));

const family = () =>
  reg([ticket(1, "Anna", "anna@example.com"), ticket(2, "Béla", "par@example.com"), ticket(3, "Bea", "par@example.com"), ticket(4, "Cili", "cili@example.com")]);

beforeEach(() => {
  state.sent = [];
  state.pending = [];
  state.failFor = null;
  state.admin = true;
});

describe("Fizetve gomb", () => {
  it("nem fizetett → fizetés-email a kapcsolattartónak + mindenki a saját címére a saját jegyét", async () => {
    state.db = fakeDb([family()]);
    await markPaid(form("GYBB-0042"));
    await flush();
    expect(mails()).toEqual([
      { to: "anna@example.com", subject: "Megérkezett az utalása", pdf: ["PDF:Anna"] },
      { to: "par@example.com", subject: "Belépőjegy", pdf: ["PDF:Béla,Bea"] },
      { to: "cili@example.com", subject: "Belépőjegy", pdf: ["PDF:Cili"] },
    ]);
  });

  it("rögzíti a küldést (payment_email_sent_at, ticket_email_sent_at)", async () => {
    state.db = fakeDb([family()]);
    await markPaid(form("GYBB-0042"));
    await flush();
    const r = state.db.byRef.get("GYBB-0042");
    expect(r.payment_email_sent_at).toBeTruthy();
    expect(r.tickets.filter((t) => t.seq > 1).every((t) => t.ticket_email_sent_at)).toBe(true);
  });

  it("dupla kattintás → csak egyszer mennek ki az emailek", async () => {
    state.db = fakeDb([family()]);
    await markPaid(form("GYBB-0042"));
    await markPaid(form("GYBB-0042"));
    await flush();
    expect(state.sent).toHaveLength(3);
  });

  it("már fizetett → nem megy ki újra semmi", async () => {
    state.db = fakeDb([reg([ticket(1, "Anna", "anna@example.com")], { status: "paid" })]);
    await markPaid(form("GYBB-0042"));
    await flush();
    expect(state.sent).toHaveLength(0);
  });

  it("egy email hibája nem állítja meg a többit, és a hiba rögzítődik", async () => {
    state.db = fakeDb([family()]);
    state.failFor = "par@example.com";
    await markPaid(form("GYBB-0042"));
    await flush();
    expect(mails().map((m) => m.to)).toEqual(["anna@example.com", "cili@example.com"]);
    const t = state.db.byRef.get("GYBB-0042").tickets.find((x) => x.holder_name === "Béla");
    expect(t.ticket_email_error).toBe("SMTP down");
  });
});

describe("Lemondás gomb", () => {
  it("nem fizetett → lemondó email a kapcsolattartónak", async () => {
    state.db = fakeDb([family()]);
    await cancelRegistration(form("GYBB-0042"));
    await flush();
    expect(mails()).toEqual([{ to: "anna@example.com", subject: "Jelentkezés törölve", pdf: [] }]);
    expect(state.db.byRef.get("GYBB-0042").cancellation_email_sent_at).toBeTruthy();
  });

  it("fizetett → ugyanaz a lemondó email megy ki", async () => {
    state.db = fakeDb([reg([ticket(1, "Anna", "anna@example.com")], { status: "paid" })]);
    await cancelRegistration(form("GYBB-0042"));
    await flush();
    expect(mails()).toEqual([{ to: "anna@example.com", subject: "Jelentkezés törölve", pdf: [] }]);
    expect(state.db.byRef.get("GYBB-0042").status).toBe("cancelled");
    expect(state.db.byRef.get("GYBB-0042").cancellation_email_sent_at).toBeTruthy();
  });

  it("már lemondott → nem megy ki újra", async () => {
    state.db = fakeDb([reg([ticket(1, "Anna", "anna@example.com")], { status: "cancelled" })]);
    await cancelRegistration(form("GYBB-0042"));
    await flush();
    expect(state.sent).toHaveLength(0);
  });
});

describe("Titkos másolat (MAIL_BCC)", () => {
  afterEach(() => {
    delete process.env.MAIL_BCC;
    delete process.env.JELENTKEZES_NYITVA;
  });

  it("csak a jelentkezés-visszaigazolás megy BCC-vel, a fizetés / jegy / lemondás nem", async () => {
    process.env.MAIL_BCC = " szervezo@example.com, ,masik@example.com ";
    process.env.JELENTKEZES_NYITVA = "true";
    state.db = fakeDb([family()]);
    await submitRegistration({});
    await flush();
    await markPaid(form("GYBB-0042"));
    await cancelRegistration(form("GYBB-0042"));
    await flush();
    expect(state.sent.map((m) => [m.subject.split(" — ")[0], m.bcc])).toEqual([
      [expect.any(String), ["szervezo@example.com", "masik@example.com"]],
      ["Megérkezett az utalása", undefined],
      ["Belépőjegy", undefined],
      ["Belépőjegy", undefined],
      ["Jelentkezés törölve", undefined],
    ]);
  });

  it("üres / hiányzó MAIL_BCC → nincs másolat", async () => {
    process.env.JELENTKEZES_NYITVA = "true";
    state.db = fakeDb([family()]);
    await submitRegistration({});
    await flush();
    expect(state.sent[0].bcc).toEqual([]);
  });
});

describe("Kézi vendég felvétele", () => {
  const payload = (extra) => ({ contact: { name: "Vendég", email: "vendeg@example.com" }, companions: [], qty: { tisztelet_disz: 1 }, ...extra });

  it("email nélkül → hibaüzenet", async () => {
    state.db = fakeDb([]);
    expect(await createGuest(payload({ contact: { name: "Vendég", email: "" } }))).toEqual({ error: "Kérjük, adja meg a kapcsolattartó e-mail-címét." });
  });

  it("rögtön fizetettként → kimennek az emailek, email nélküli kísérő jegye a kapcsolattartónál", async () => {
    state.db = fakeDb([
      reg([ticket(1, "Vendég", "vendeg@example.com"), ticket(2, "Kísérő", null), ticket(3, "Barát", "barat@example.com")], {
        ref: "GYBB-0099",
        contact_name: "Vendég",
        contact_email: "vendeg@example.com",
        status: "paid",
      }),
    ]);
    const res = await createGuest(payload({ markPaid: true }));
    await flush();
    expect(res).toEqual({ ref: "GYBB-0099" });
    expect(mails()).toEqual([
      { to: "vendeg@example.com", subject: "Megérkezett az utalása", pdf: ["PDF:Vendég,Kísérő"] },
      { to: "barat@example.com", subject: "Belépőjegy", pdf: ["PDF:Barát"] },
    ]);
  });

  it("nem fizetettként → nem megy ki email", async () => {
    state.db = fakeDb([]);
    await createGuest(payload({ markPaid: false }));
    await flush();
    expect(state.sent).toHaveLength(0);
  });
});

describe("Név javítása", () => {
  const two = () => reg([ticket(1, "Anna Kovács", "anna@example.com", { is_contact: true }), ticket(2, "józsef kiss", null, { is_contact: false })], { contact_name: "Anna Kovács" });
  const t = (seq) => state.db.byRef.get("GYBB-0042").tickets.find((x) => x.seq === seq);

  it("résztvevő: név átírva, eredeti megőrizve, kapcsolattartó érintetlen, email nem megy", async () => {
    state.db = fakeDb([two()]);
    expect(await renameMember("GYBB-0042", 2, "  Kiss   József ")).toEqual({ ok: true });
    await flush();
    expect(t(2)).toMatchObject({ holder_name: "Kiss József", original_name: "józsef kiss" });
    expect(state.db.byRef.get("GYBB-0042").contact_name).toBe("Anna Kovács");
    expect(state.sent).toEqual([]);
  });

  it("kapcsolattartó: a jelentkezés kapcsolattartó-neve is változik", async () => {
    state.db = fakeDb([two()]);
    await renameMember("GYBB-0042", 1, "Kovács Anna");
    expect(state.db.byRef.get("GYBB-0042").contact_name).toBe("Kovács Anna");
    expect(t(1).original_name).toBe("Anna Kovács");
  });

  it("többszöri javítás után is a regisztrációkori név marad az eredeti", async () => {
    state.db = fakeDb([two()]);
    await renameMember("GYBB-0042", 2, "Kis József");
    await renameMember("GYBB-0042", 2, "Kiss József");
    expect(t(2)).toMatchObject({ holder_name: "Kiss József", original_name: "józsef kiss" });
  });

  it("visszaállítás: eredeti név vissza, jelzés törölve, kapcsolattartó-név is", async () => {
    state.db = fakeDb([two()]);
    await renameMember("GYBB-0042", 1, "Kovács Anna");
    expect(await restoreMemberName("GYBB-0042", 1)).toEqual({ ok: true });
    expect(t(1)).toMatchObject({ holder_name: "Anna Kovács", original_name: null });
    expect(state.db.byRef.get("GYBB-0042").contact_name).toBe("Anna Kovács");
  });

  it("visszaírás kézzel az eredetire → nem marad 'módosítva' jelzés", async () => {
    state.db = fakeDb([two()]);
    await renameMember("GYBB-0042", 2, "Kiss József");
    await renameMember("GYBB-0042", 2, "józsef kiss");
    expect(t(2).original_name).toBeNull();
  });

  it("üres vagy túl hosszú név → hiba, nincs mentés", async () => {
    state.db = fakeDb([two()]);
    expect(await renameMember("GYBB-0042", 2, "   ")).toEqual({ error: "Kérjük, adja meg a nevet." });
    expect((await renameMember("GYBB-0042", 2, "x".repeat(101))).error).toBeTruthy();
    expect(state.db.calls.updates).toEqual([]);
  });

  it("változatlan név vagy nem módosított név visszaállítása → nincs írás", async () => {
    state.db = fakeDb([two()]);
    expect(await renameMember("GYBB-0042", 2, "józsef kiss")).toEqual({ ok: true });
    expect(await restoreMemberName("GYBB-0042", 2)).toEqual({ ok: true });
    expect(state.db.calls.updates).toEqual([]);
  });
});

describe("Belépés nélkül", () => {
  it("egyik admin művelet sem fut le, adatbázis és email érintetlen", async () => {
    state.admin = false;
    state.db = null; // any DB access would crash with a different error
    const calls = [
      markPaid(form("GYBB-0001")),
      cancelRegistration(form("GYBB-0001")),
      createGuest({ markPaid: true }),
      setPrinted(["GYBB-0001"], true),
      setCapacity(null, new FormData()),
      renameMember("GYBB-0001", 1, "Kiss József"),
      restoreMemberName("GYBB-0001", 1),
    ];
    for (const c of calls) await expect(c).rejects.toThrow("NEXT_REDIRECT");
    await flush();
    expect(state.sent).toEqual([]);
  });
});
