import "server-only";
import { requireAdmin } from "@/lib/admin-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { emailsSent } from "@/lib/stats";
import { RELATIONS } from "@/lib/constants";

export const STATUS = {
  pending: { label: "Fizetésre vár", cls: "bg-gold-soft text-navy-2 border-gold" },
  paid: { label: "Fizetve", cls: "bg-free-soft text-free border-free" },
  cancelled: { label: "Lemondva", cls: "bg-sold-soft text-sold border-sold" },
};

export async function loadAdminData() {
  await requireAdmin();
  const [regsRes, typesRes, hallsRes] = await Promise.all([
    getSupabaseAdmin().from("registrations").select("*, tickets(*), friend_links(friend_ref)").order("id"),
    getSupabaseAdmin().from("ticket_types").select("*"),
    getSupabaseAdmin().from("halls").select("*").order("id"),
  ]);
  for (const r of [regsRes, typesRes, hallsRes]) if (r.error) throw new Error(r.error.message);

  const halls = Object.fromEntries(hallsRes.data.map((h) => [h.id, h]));
  const types = Object.fromEntries(typesRes.data.map((t) => [t.id, t]));

  const registrations = regsRes.data.map((r) => {
    const members = [...r.tickets]
      .sort((a, b) => a.seq - b.seq)
      .map((t) => ({
        seq: t.seq,
        name: t.holder_name,
        email: t.holder_email ?? "",
        ticketNo: t.ticket_no,
        typeLabel: types[t.ticket_type_id]?.label ?? t.ticket_type_id,
        hallId: t.hall_id,
        hallLabel: halls[t.hall_id]?.label ?? t.hall_id,
        isContact: t.is_contact,
        originalName: t.original_name ?? null,
        discountPct: t.discount_pct,
        ticketEmailSentAt: t.ticket_email_sent_at,
        ticketEmailError: t.ticket_email_error,
      }));
    return {
      id: r.id,
      ref: r.ref,
      status: r.status,
      source: r.source,
      guestCategory: r.guest_category,
      note: r.note,
      seatingNote: r.seating_note,
      relation: relationText(r.relation),
      graduation: graduation(r.relation),
      contact: { name: r.contact_name, email: r.contact_email ?? "", phone: r.contact_phone ?? "" },
      address: { zip: r.zip ?? "", city: r.city ?? "", street: r.street ?? "", no: r.house_no ?? "", floor: r.floor ?? "" },
      paperTicket: r.paper_ticket,
      total: r.total,
      discount: r.discount ?? 0,
      createdAt: r.created_at,
      paidAt: r.paid_at,
      printedAt: r.printed_at,
      confirmationSentAt: r.confirmation_sent_at,
      confirmationError: r.confirmation_error,
      paymentEmailSentAt: r.payment_email_sent_at,
      paymentEmailError: r.payment_email_error,
      cancellationEmailSentAt: r.cancellation_email_sent_at,
      cancellationEmailError: r.cancellation_email_error,
      members,
      hallLabels: [...new Set(members.map((m) => m.hallLabel))],
      friendRefs: r.friend_links.map((l) => l.friend_ref),
      linked: [],
      groupNo: null,
    };
  });

  assignSeatingGroups(registrations);

  const active = registrations.filter((r) => r.status !== "cancelled");
  const hallStats = Object.values(halls).map((h) => {
    const taken = active.reduce((a, r) => a + r.members.filter((m) => m.hallId === h.id).length, 0);
    return { id: h.id, label: h.label, capacity: h.capacity, taken, free: Math.max(h.capacity - taken, 0) };
  });

  const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
  const pending = registrations.filter((r) => r.status === "pending");
  const paid = registrations.filter((r) => r.status === "paid");
  const stats = {
    registrations: active.length,
    people: sum(active, (r) => r.members.length),
    pendingCount: pending.length,
    pendingAmount: sum(pending, (r) => r.total),
    paidCount: paid.length,
    paidAmount: sum(paid, (r) => r.total),
    cancelledCount: registrations.length - active.length,
    emails: emailsSent(registrations),
  };

  return { registrations: sortForSeating(registrations), hallStats, stats };
}

// Registrations linked by friend codes (in either direction) form one seating group.
function assignSeatingGroups(registrations) {
  const active = registrations.filter((r) => r.status !== "cancelled");
  const byRef = Object.fromEntries(active.map((r) => [r.ref, r]));
  const parent = Object.fromEntries(active.map((r) => [r.ref, r.ref]));
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));

  for (const r of active) {
    for (const ref of r.friendRefs) {
      const other = byRef[ref];
      if (!other) continue;
      parent[find(r.ref)] = find(ref);
      r.linked.push(other);
      other.linked.push(r);
    }
  }

  const roots = new Map();
  for (const r of active) {
    const root = find(r.ref);
    if (!roots.has(root)) roots.set(root, roots.size + 1);
    r.groupNo = roots.get(root);
  }
  for (const r of active) r.linked = [...new Set(r.linked)].map((o) => ({ ref: o.ref, name: o.contact.name }));
}

function sortForSeating(registrations) {
  return [...registrations].sort((a, b) => (a.groupNo ?? Infinity) - (b.groupNo ?? Infinity) || a.id - b.id);
}

export const seatingRequestText = (r) =>
  [r.linked.length && "Együtt: " + r.linked.map((l) => `${l.ref} (${l.name})`).join(", "), r.seatingNote && `Megjegyzés: ${r.seatingNote}`]
    .filter(Boolean)
    .join(" · ");

// How the contact is connected to the Benedictines, for seating. The staff code itself is never shown.
export function relationText(rel) {
  const label = RELATIONS.find((x) => x.id === rel?.type)?.label;
  if (!label) return "";
  if (rel.type !== "oregdiak") return label;
  const detail = [rel.school, rel.year].filter(Boolean).join(", ");
  return detail ? `${label} — ${detail}` : label;
}

// Bencés öregdiák: school + graduation year as separate values, so the export can sort/filter by class year.
export function graduation(rel) {
  if (rel?.type !== "oregdiak") return { school: "", year: "" };
  const year = Number.parseInt(rel.year, 10);
  return { school: rel.school ?? "", year: Number.isFinite(year) ? year : "" };
}
