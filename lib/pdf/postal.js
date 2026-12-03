import "server-only";
import { jsPDF } from "jspdf";
import { ENVELOPE as E, EVENT } from "@/lib/constants";
import { GOLD, INK, MUTED, ACCENT, registerFonts } from "@/lib/pdf/fonts";

// Hungarian postal order: name / settlement / street, number / ZIP
const addressLines = (a) => [a.city, `${a.street} ${a.no}${a.floor ? `, ${a.floor}` : ""}`, a.zip];

function coverPage(doc, reg) {
  doc.setDrawColor(170);
  doc.setLineWidth(0.2);
  E.foldMarks.forEach((y) => doc.line(3, y, 8, y));

  doc.setTextColor(...ACCENT);
  doc.setFont("Playfair", "bold");
  doc.setFontSize(17);
  doc.text(EVENT.name, 190, 22, { align: "right" });
  doc.setFont("Inter", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...MUTED);
  doc.text(`${EVENT.date} · ${EVENT.venue}`, 190, 28, { align: "right" });
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.6);
  doc.line(120, 31, 190, 31);

  // faint corner marks show where the envelope window is, for a quick alignment check
  const [l, t, r, b] = [E.windowLeft, E.windowTop, E.windowLeft + E.windowWidth, E.windowTop + E.windowHeight];
  doc.setDrawColor(225);
  doc.setLineWidth(0.2);
  [[l, t, 1, 1], [r, t, -1, 1], [l, b, 1, -1], [r, b, -1, -1]].forEach(([cx, cy, dx, dy]) => {
    doc.line(cx, cy, cx + 4 * dx, cy);
    doc.line(cx, cy, cx, cy + 4 * dy);
  });

  const x = l + 5;
  let y = t + 7;
  doc.setFontSize(6.5);
  doc.setTextColor(...MUTED);
  doc.text(`${EVENT.shortName} · ${EVENT.venueAddress}`, x, y);
  doc.setDrawColor(...MUTED);
  doc.line(x, y + 1.2, x + 72, y + 1.2);
  y += 10;
  doc.setTextColor(...INK);
  doc.setFont("Inter", "bold");
  doc.setFontSize(12);
  doc.text(reg.contact.name, x, y);
  doc.setFont("Inter", "normal");
  addressLines(reg.address).forEach((line, i) => doc.text(String(line), x, y + 6 * (i + 1)));

  const side = [
    ["Azonosító", reg.ref],
    ["Jegyek", `${reg.members.length} db`],
    ["Terem", reg.hallLabels.join(", ")],
  ];
  doc.setFontSize(8.5);
  side.forEach(([k, v], i) => {
    doc.setFont("Inter", "normal");
    doc.setTextColor(...MUTED);
    doc.text(k, 20, 58 + i * 7);
    doc.setFont("Inter", "bold");
    doc.setTextColor(...INK);
    doc.text(v, 85, 58 + i * 7, { align: "right" });
  });

  const first = reg.contact.name.split(" ").slice(1).join(" ") || reg.contact.name;
  doc.setFont("Playfair", "italic");
  doc.setFontSize(15);
  doc.setTextColor(...ACCENT);
  doc.text(`Kedves ${first}!`, 20, 118);
  doc.setFont("Inter", "normal");
  doc.setFontSize(10.5);
  doc.setTextColor(40);
  const body =
    `Örömmel küldjük a ${EVENT.name}ra szóló belépőjegyeiket (${reg.members.length} db). ` +
    `Belépéskor névsor alapján is azonosítunk, így a jegy elvesztése esetén sem kell aggódniuk.\n\n` +
    `Kapunyitás: ${EVENT.doors} · Helyszín: ${EVENT.venue}, ${EVENT.venueAddress}\n` +
    `Kérjük, hogy az érkezést ne 18 órára, a bál ünnepélyes megnyitójára tervezzék, hanem 17 órára, a kapunyitásra!\n\n` +
    `Szeretettel várjuk Önöket!`;
  doc.text(doc.splitTextToSize(body, 170), 20, 127, { lineHeightFactor: 1.5 });
  doc.setFont("Playfair", "italic");
  doc.setFontSize(12);
  doc.setTextColor(...ACCENT);
  doc.text("A bál szervezői.", 190, 190, { align: "right" });

  ticketList(doc, reg.members);
  footer(doc);
}

const ticketNo = (n) => (n ? `${String(n).padStart(4, "0")}.` : "—");

// Ticket number + holder for every ticket in this envelope, in ticket-number order.
// Max 20 tickets per registration: over 10 the list breaks into two columns.
function ticketList(doc, members) {
  const sorted = [...members].sort((a, b) => (a.ticketNo ?? Infinity) - (b.ticketNo ?? Infinity));
  const perCol = sorted.length > 10 ? Math.ceil(sorted.length / 2) : sorted.length;

  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.4);
  doc.line(20, 208, 190, 208);
  doc.setFont("Inter", "bold");
  doc.setFontSize(7);
  doc.setTextColor(...MUTED);
  doc.text("JEGYEK", 20, 215);

  doc.setFontSize(10);
  sorted.forEach((m, i) => {
    const x = 20 + Math.floor(i / perCol) * 85;
    const y = 222 + (i % perCol) * 5.5;
    doc.setFont("Inter", "bold");
    doc.setTextColor(...INK);
    doc.text(ticketNo(m.ticketNo), x, y);
    doc.setFont("Inter", "normal");
    doc.text(m.name, x + 12, y);
  });
}

function footer(doc) {
  doc.setFont("Inter", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text(`${EVENT.shortName} · ${EVENT.venueAddress} · ${EVENT.email}`, 105, 290, { align: "center" });
}

export function buildPostalPdf(registrations) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  registerFonts(doc);
  doc.setProperties({ title: "Postázás — Győri Bencés Bál" });

  registrations.forEach((reg, i) => {
    if (i > 0) doc.addPage();
    coverPage(doc, reg);
  });
  return doc.output("arraybuffer");
}
