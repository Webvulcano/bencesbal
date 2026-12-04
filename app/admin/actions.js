"use server";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { sendParticipantTickets, sendRegistrationEmail } from "@/lib/email/send";
import { renderCancellation } from "@/lib/email/cancellation";
import { renderPayment } from "@/lib/email/payment";
import { renderTicket } from "@/lib/email/ticket";

async function run(fn, ref) {
  const { error } = await getSupabaseAdmin().rpc(fn, { p_ref: ref });
  if (error) throw new Error(error.message);
  revalidatePath("/admin", "layout");
}

export async function markPaid(formData) {
  await requireAdmin();
  const ref = formData.get("ref");
  const { data: before } = await getSupabaseAdmin().from("registrations").select("status").eq("ref", ref).single();
  await run("mark_paid", ref);
  // Only on the pending → paid transition, so a double click does not email twice.
  if (before?.status === "pending") after(() => sendPaidEmails(ref));
}

async function sendPaidEmails(ref) {
  await sendRegistrationEmail(ref, renderPayment, "payment_email");
  await sendParticipantTickets(ref, renderTicket);
}

export async function cancelRegistration(formData) {
  await requireAdmin();
  const ref = formData.get("ref");
  const { data: before } = await getSupabaseAdmin().from("registrations").select("status").eq("ref", ref).single();
  await run("cancel_registration", ref);
  // Pending and paid alike get the notice; skipping already-cancelled ones keeps a double click from emailing twice.
  if (before && before.status !== "cancelled") after(() => sendRegistrationEmail(ref, renderCancellation, "cancellation_email"));
}

const GUEST_ERRORS = {
  INVALID_CONTACT: "Kérjük, adja meg a kapcsolattartó nevét.",
  EMAIL_REQUIRED: "Kérjük, adja meg a kapcsolattartó e-mail-címét.",
  INVALID_EMAIL: "Kérjük, adjon meg egy érvényes e-mail-címet.",
  ADDRESS_REQUIRED: "Papírjegyhez kérjük, adja meg a teljes postai címet.",
  INVALID_QTY: "Kérjük, válasszon legalább egy jegyet.",
  INVALID_COMPANION: "Kérjük, adja meg minden résztvevő nevét.",
};

export async function createGuest(payload) {
  await requireAdmin();
  const { data, error } = await getSupabaseAdmin().rpc("admin_create_registration", { payload });
  if (error) {
    const [code, arg] = error.message.split(":");
    if (code === "SOLD_OUT") return { error: `Sajnos nincs elég szabad hely a(z) ${arg === "disz" ? "Díszteremben" : "Különteremben"}.` };
    if (code === "BAD_FRIEND_CODE") return { error: `A(z) ${arg} barátkódot nem találjuk. Kérjük, ellenőrizze.` };
    return { error: GUEST_ERRORS[code] ?? "Sajnos nem sikerült menteni. Kérjük, próbálja újra." };
  }
  revalidatePath("/admin", "layout");
  if (payload.markPaid) after(() => sendPaidEmails(data));
  return { ref: data };
}

export async function setPrinted(refs, printed) {
  await requireAdmin();
  const { error } = await getSupabaseAdmin().rpc("set_printed", { p_refs: refs, p_printed: printed });
  if (error) throw new Error(error.message);
  revalidatePath("/admin/postazas");
}

export async function setCapacity(_prev, formData) {
  await requireAdmin();
  const hallId = formData.get("hall");
  const capacity = Number(formData.get("capacity"));
  if (!Number.isInteger(capacity) || capacity < 0 || capacity > 2000) return { error: "Kérjük, adjon meg egy egész számot (0–2000)." };

  const db = getSupabaseAdmin();
  const { count, error: countError } = await db
    .from("tickets")
    .select("id, registrations!inner(status)", { count: "exact", head: true })
    .eq("hall_id", hallId)
    .neq("registrations.status", "cancelled");
  if (countError) return { error: "Sajnos nem sikerült menteni. Kérjük, próbálja újra." };
  if (capacity < count) return { error: `Kérjük, legalább ${count} főt adjon meg, ennyi hely már foglalt.` };

  const { error } = await db.from("halls").update({ capacity }).eq("id", hallId);
  if (error) return { error: "Sajnos nem sikerült menteni. Kérjük, próbálja újra." };
  revalidatePath("/admin", "layout");
  return { ok: true };
}

// Participant name fixes (order, typos, accents). The registered name is kept in original_name on the
// first edit so it can be restored. Already sent emails/tickets are not resent.
const SAVE_ERROR = "Sajnos nem sikerült menteni. Kérjük, próbálja újra.";
const cleanName = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

async function setMemberName(ref, seq, nextName) {
  const db = getSupabaseAdmin();
  const { data: r, error } = await db.from("registrations").select("id, tickets(id, seq, is_contact, holder_name, original_name)").eq("ref", ref).single();
  const t = r?.tickets.find((x) => x.seq === Number(seq));
  if (error || !t) return { error: SAVE_ERROR };

  const name = nextName(t);
  if (name === null) return { ok: true };
  const original = t.original_name ?? t.holder_name;
  const patch = { holder_name: name, original_name: name === original ? null : original };
  const { error: tErr } = await db.from("tickets").update(patch).eq("id", t.id);
  if (tErr) return { error: SAVE_ERROR };
  if (t.is_contact) {
    const { error: rErr } = await db.from("registrations").update({ contact_name: name }).eq("ref", ref);
    if (rErr) return { error: SAVE_ERROR };
  }
  revalidatePath("/admin", "layout");
  return { ok: true };
}

export async function renameMember(ref, seq, rawName) {
  await requireAdmin();
  const name = cleanName(rawName);
  if (!name) return { error: "Kérjük, adja meg a nevet." };
  if (name.length > 100) return { error: "A név legfeljebb 100 karakter lehet." };
  return setMemberName(ref, seq, (t) => (name === t.holder_name ? null : name));
}

export async function restoreMemberName(ref, seq) {
  await requireAdmin();
  return setMemberName(ref, seq, (t) => t.original_name ?? null);
}
