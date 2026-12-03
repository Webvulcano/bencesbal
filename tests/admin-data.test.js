import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/admin-auth", () => ({ requireAdmin: async () => {} }));
vi.mock("@/lib/supabase-admin", () => ({ getSupabaseAdmin: () => null }));
const { seatingRequestText, relationText, graduation } = await import("@/lib/admin-data");

describe("Ültetési kérés szöveg (export)", () => {
  it("barátkód + megjegyzés együtt", () => {
    const r = { linked: [{ ref: "GYBB-0001", name: "Kovács Anna" }], seatingNote: "ne a színpad mellé" };
    expect(seatingRequestText(r)).toBe("Együtt: GYBB-0001 (Kovács Anna) · Megjegyzés: ne a színpad mellé");
  });

  it("csak megjegyzés", () => {
    expect(seatingRequestText({ linked: [], seatingNote: "a Kovácsékkal" })).toBe("Megjegyzés: a Kovácsékkal");
  });

  it("semmi → üres", () => {
    expect(seatingRequestText({ linked: [], seatingNote: null })).toBe("");
  });
});

describe("Bencés kapcsolódás szöveg (admin + export)", () => {
  it("öregdiák iskolával és évvel", () => {
    expect(relationText({ type: "oregdiak", school: "Győr", year: "1998" })).toBe("Bencés öregdiák — Győr, 1998");
  });

  it("munkatárs: a dolgozói kód nem kerül bele", () => {
    const t = relationText({ type: "munkatars", empCode: "TITKOS123" });
    expect(t).toMatch(/^Munkatárs/);
    expect(t).not.toContain("TITKOS123");
  });

  it("szülő / támogató a címkével", () => {
    expect(relationText({ type: "szulo" })).toMatch(/^Szülő/);
    expect(relationText({ type: "tamogato", school: "", year: "" })).toMatch(/támogatója$/);
  });

  it("hiányzó vagy ismeretlen → üres", () => {
    expect(relationText(null)).toBe("");
    expect(relationText({})).toBe("");
    expect(relationText({ type: "valami" })).toBe("");
  });
});

describe("Végzés helye / éve (export oszlopok)", () => {
  it("öregdiák: iskola + év számként", () => {
    expect(graduation({ type: "oregdiak", school: "Győr", year: "1998" })).toEqual({ school: "Győr", year: 1998 });
  });

  it("nem öregdiák → üres, akkor is ha van benne iskola", () => {
    expect(graduation({ type: "szulo", school: "Győr", year: "1998" })).toEqual({ school: "", year: "" });
    expect(graduation(null)).toEqual({ school: "", year: "" });
  });

  it("öregdiák hiányos adattal → üres mező", () => {
    expect(graduation({ type: "oregdiak" })).toEqual({ school: "", year: "" });
  });
});
