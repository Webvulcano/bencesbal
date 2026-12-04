import { requireAdmin } from "@/lib/admin-auth";
import Link from "next/link";
import ActionButton from "@/components/admin/ActionButton";
import MemberRow from "@/components/admin/MemberRow";
import { loadAdminData, STATUS } from "@/lib/admin-data";
import { cancelRegistration, markPaid } from "../actions";

export const dynamic = "force-dynamic";

const huf = (n) => new Intl.NumberFormat("hu-HU").format(n) + " Ft";
const dt = (s) => (s ? new Date(s).toLocaleString("hu-HU", { dateStyle: "short", timeStyle: "short" }) : "");

const STATUS_FILTERS = [
  ["", "Mind"],
  ["pending", "Fizetésre vár"],
  ["paid", "Fizetve"],
  ["cancelled", "Lemondva"],
];

export default async function Jelentkezok({ searchParams }) {
  await requireAdmin();
  const { status = "", hall = "", source = "", q = "" } = await searchParams;
  const { registrations, hallStats } = await loadAdminData();
  const needle = q.trim().toLowerCase();

  const list = registrations.filter(
    (r) =>
      (!status || r.status === status) &&
      (!hall || r.members.some((m) => m.hallId === hall)) &&
      (!source || r.source === source) &&
      (!needle ||
        r.ref.toLowerCase().includes(needle) ||
        (r.note ?? "").toLowerCase().includes(needle) ||
        r.contact.phone.toLowerCase().includes(needle) ||
        r.members.some((m) => m.name.toLowerCase().includes(needle) || (m.originalName ?? "").toLowerCase().includes(needle) || m.email.toLowerCase().includes(needle))),
  );

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="font-serif text-gold text-3xl">Jelentkezők</h1>
          <Link href="/admin/jelentkezok/uj" className="btn-primary text-sm px-4 py-2.5">
            + Vendég felvétele
          </Link>
        </div>
        <p className="text-sm text-muted">
          {list.length} társaság · {list.reduce((a, r) => a + r.members.length, 0)} fő
        </p>
      </div>

      <form className="bg-white border border-line/70 rounded-lg p-3 mb-5 flex flex-wrap gap-2 items-end">
        <label className="flex-1 min-w-[200px]">
          <span className="filter-label">Keresés</span>
          <input name="q" defaultValue={q} placeholder="Név, e-mail, telefon, GYBB-kód" className="field py-2" />
        </label>
        <label>
          <span className="filter-label">Státusz</span>
          <select name="status" defaultValue={status} className="field py-2">
            {STATUS_FILTERS.map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </label>
        <label>
          <span className="filter-label">Terem</span>
          <select name="hall" defaultValue={hall} className="field py-2">
            <option value="">Mind</option>
            {hallStats.map((h) => (
              <option key={h.id} value={h.id}>{h.label}</option>
            ))}
          </select>
        </label>
        <label>
          <span className="filter-label">Forrás</span>
          <select name="source" defaultValue={source} className="field py-2">
            <option value="">Mind</option>
            <option value="web">Weboldal</option>
            <option value="admin">Egyénileg felvett</option>
          </select>
        </label>
        <button className="btn-primary text-sm px-5 py-2.5">Szűrés</button>
      </form>

      {list.length === 0 && <p className="text-muted text-center py-16">Nincs találat.</p>}

      <div className="space-y-3">
        {list.map((r) => (
          <article key={r.ref} className={`bg-white border rounded-lg overflow-hidden ${r.status === "cancelled" ? "border-line/70 opacity-60" : "border-line/70"}`}>
            <header className="flex flex-wrap items-start gap-x-6 gap-y-2 px-4 py-3 border-b border-line/60">
              <div className="min-w-[110px]">
                <p className="font-mono font-bold text-navy-2 tracking-wider">{r.ref}</p>
                {r.groupNo && <p className="text-xs text-muted mt-0.5">Ültetési csoport #{r.groupNo}</p>}
              </div>
              <div className="flex-1 min-w-[200px] leading-snug">
                <p className="font-bold">
                  {r.contact.name}
                  {r.source === "admin" && (
                    <span className="ml-2 align-middle text-[11px] font-bold text-navy-2 border border-navy-2/40 bg-[#eef1f8] rounded-full px-2 py-0.5">
                      Meghívott{r.guestCategory ? ` · ${r.guestCategory}` : ""}
                    </span>
                  )}
                </p>
                <p className="text-sm text-muted break-all">{[r.contact.email, r.contact.phone].filter(Boolean).join(" · ") || "nincs elérhetőség"}</p>
                <p className="text-sm mt-1">
                  <span className="text-gold font-bold">Kapcsolódás:</span> {r.relation || "—"}
                </p>
                {r.note && <p className="text-sm mt-1 italic text-navy-2">„{r.note}”</p>}
                {r.linked.length > 0 && (
                  <p className="text-sm mt-1">
                    <span className="text-gold font-bold">Együtt:</span> {r.linked.map((l) => `${l.ref} (${l.name})`).join(", ")}
                  </p>
                )}
                {r.seatingNote && (
                  <p className="text-sm mt-1 whitespace-pre-line break-words">
                    <span className="text-gold font-bold">Ültetés:</span> {r.seatingNote}
                  </p>
                )}
              </div>
              <div className="text-right">
                <p className="font-bold tabular-nums">{huf(r.total)}</p>
                <p className="text-xs text-muted">{r.members.length} fő · {r.hallLabels.join(", ")}</p>
                {r.discount > 0 && <p className="text-xs font-bold text-free">Munkatársi kedvezmény −{huf(r.discount)}</p>}
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <span className={`text-xs font-bold border rounded-full px-2.5 py-0.5 ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
                <span className="text-[11px] text-muted">{r.status === "paid" ? `fizetve ${dt(r.paidAt)}` : `jelentkezett ${dt(r.createdAt)}`}</span>
                {r.confirmationSentAt && <span className="text-[11px] text-free" title={`Visszaigazoló elküldve: ${dt(r.confirmationSentAt)}`}>✉ visszaigazolva</span>}
                {!r.confirmationSentAt && r.confirmationError && (
                  <span className="text-[11px] font-bold text-sold" title={r.confirmationError}>⚠ e-mail hiba</span>
                )}
                {r.paymentEmailSentAt && <span className="text-[11px] text-free" title={`Fizetés-visszaigazoló elküldve: ${dt(r.paymentEmailSentAt)}`}>✉ fizetés visszaigazolva</span>}
                {!r.paymentEmailSentAt && r.paymentEmailError && (
                  <span className="text-[11px] font-bold text-sold" title={r.paymentEmailError}>⚠ fizetési e-mail hiba</span>
                )}
                {r.cancellationEmailSentAt && <span className="text-[11px] text-muted" title={`Törlés-értesítő elküldve: ${dt(r.cancellationEmailSentAt)}`}>✉ törlés jelezve</span>}
                {!r.cancellationEmailSentAt && r.cancellationEmailError && (
                  <span className="text-[11px] font-bold text-sold" title={r.cancellationEmailError}>⚠ törlési e-mail hiba</span>
                )}
              </div>
            </header>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted uppercase tracking-wide">
                  <tr>
                    <th className="px-4 py-2 font-semibold w-20">Jegyszám</th>
                    <th className="px-4 py-2 font-semibold">Név</th>
                    <th className="px-4 py-2 font-semibold">E-mail</th>
                    <th className="px-4 py-2 font-semibold">Jegy</th>
                    <th className="px-4 py-2 font-semibold">Terem</th>
                  </tr>
                </thead>
                <tbody>
                  {r.members.map((m) => (
                    <MemberRow key={m.seq} ref_={r.ref} member={m}>
                      <td className="px-4 py-2 font-mono font-bold tabular-nums">{m.ticketNo ?? <span className="text-muted font-normal">—</span>}</td>
                      <td className="px-4 py-2">
                        <span className={m.isContact ? "font-bold" : ""}>{m.name}</span>
                        {m.originalName && (
                          <span className="ml-1.5 text-[11px] font-bold text-gold border border-gold/60 rounded-full px-2 py-0.5" title={`Regisztrációkor: ${m.originalName}`}>
                            módosítva
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-muted break-all">
                        {m.email || "—"}
                        {m.ticketEmailSentAt && <span className="ml-1.5 text-[11px] text-free" title={`E-jegy elküldve: ${dt(m.ticketEmailSentAt)}`}>✉ jegy</span>}
                        {!m.ticketEmailSentAt && m.ticketEmailError && <span className="ml-1.5 text-[11px] font-bold text-sold" title={m.ticketEmailError}>⚠ jegy e-mail hiba</span>}
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap">
                        {m.typeLabel}
                        {m.discountPct && <span className="ml-1.5 text-[11px] font-bold text-free">−{m.discountPct}%</span>}
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap">{m.hallLabel}</td>
                    </MemberRow>
                  ))}
                </tbody>
              </table>
            </div>

            {r.status !== "cancelled" && (
              <footer className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#fafaf7] border-t border-line/60">
                <p className="text-xs text-muted">
                  {r.address.city ? `${r.address.zip} ${r.address.city}, ${r.address.street} ${r.address.no}${r.address.floor ? `, ${r.address.floor}` : ""}` : "nincs cím"}
                </p>
                <div className="flex gap-2">
                  {r.status === "pending" && (
                    <ActionButton
                      action={markPaid}
                      ref_={r.ref}
                      confirm={{ title: "Biztosan fizetettnek jelöli?", body: `${r.ref} · ${r.contact.name} · ${huf(r.total)}\n\nEzt már nem lehet visszavonni.`, label: "Igen, fizetve" }}
                      className="rounded-md bg-free text-white font-bold text-sm px-3.5 py-1.5 hover:brightness-110">
                      ✓ Fizetve
                    </ActionButton>
                  )}
                  <ActionButton
                    action={cancelRegistration}
                    ref_={r.ref}
                    confirm={
                      r.status === "paid"
                        ? { title: "Fizetett jelentkezés lemondása", body: `${r.ref} · ${r.contact.name} · ${r.members.length} fő · ${huf(r.total)}\n\nEz a jelentkezés már KI VAN FIZETVE. A helyek felszabadulnak, a visszautalást külön kell intézni.`, label: "Lemondom", tone: "danger", requireText: "Kifizette és most lemondom" }
                        : { title: "Biztosan lemondja?", body: `${r.ref} · ${r.contact.name} · ${r.members.length} fő\n\nA helyek felszabadulnak.`, label: "Igen, lemondom", tone: "danger" }
                    }
                    className="rounded-md border border-sold text-sold font-bold text-sm px-3.5 py-1.5 hover:bg-sold-soft"
                  >
                    Lemondás
                  </ActionButton>
                </div>
              </footer>
            )}
          </article>
        ))}
      </div>
    </>
  );
}
