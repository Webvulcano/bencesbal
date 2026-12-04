"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { renameMember, restoreMemberName } from "@/app/admin/actions";

// A participant row in the admin list. Clicking it opens a dialog with the ticket details,
// where the name can be corrected or restored to the one given at registration.
export default function MemberRow({ ref_, member: m, children }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(m.name);
  const [error, setError] = useState(null);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [editing, setEditing] = useState(false);
  const nameRef = useRef(null);

  // Entering edit mode keeps focus in the name field; the caret stays where it was clicked (no select-all).
  useEffect(() => {
    if (editing) nameRef.current?.focus();
  }, [editing]);
  const [pending, startTransition] = useTransition();

  const close = () => !pending && setOpen(false);
  const cancelEdit = () => {
    setValue(m.name);
    setError(null);
    setEditing(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e) =>
      e.key === "Escape" && (editing ? cancelEdit() : close());
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const run = (fn) =>
    startTransition(async () => {
      const res = await fn();
      if (res?.error) return setError(res.error);
      setOpen(false);
    });

  const changed = value.replace(/\s+/g, " ").trim() !== m.name;
  const save = () =>
    changed && value.trim() && run(() => renameMember(ref_, m.seq, value));

  const fields = [
    ...(m.originalName
      ? [["Regisztrációkor megadott név", m.originalName]]
      : []),
    ["Jegyszám", m.ticketNo ? String(m.ticketNo).padStart(4, "0") : "—"],
    ["E-mail", m.email || "—"],
    ["Jegy", m.typeLabel + (m.discountPct ? ` (−${m.discountPct}%)` : "")],
    ["Terem", m.hallLabel],
    ["Szerep", m.isContact ? "Kapcsolattartó" : "Résztvevő"],
  ];

  return (
    <>
      <tr
        onClick={() => {
          setValue(m.name);
          setError(null);
          setConfirmRestore(false);
          setEditing(false);
          setOpen(true);
        }}
        title="Részletek, név javítása"
        className="border-t border-line/40 cursor-pointer hover:bg-gold-soft/40"
      >
        {children}
      </tr>

      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-50 grid place-items-center p-4 bg-navy/50 backdrop-blur-[2px]"
            onClick={close}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={`mr-${ref_}-${m.seq}`}
              className="w-full max-w-md bg-white rounded-lg shadow-xl border-t-4 border-gold p-6"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="font-mono text-xs font-bold text-navy-2 tracking-wider">
                {ref_}
              </p>
              <h2
                id={`mr-${ref_}-${m.seq}`}
                className="font-serif text-2xl text-navy mt-1 break-words"
              >
                {m.name}
              </h2>

              <div className="mt-4 space-y-3 text-sm">
                <div>
                  <label
                    htmlFor={`mr-name-${ref_}-${m.seq}`}
                    className="flex items-center justify-between text-muted"
                  >
                    Név
                    {!editing && (
                      <span className="text-xs font-bold text-navy-2">
                        ✎ kattintson a javításhoz
                      </span>
                    )}
                  </label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      id={`mr-name-${ref_}-${m.seq}`}
                      readOnly={!editing}
                      value={value}
                      maxLength={100}
                      onClick={() => {
                        if (editing) return;
                        setConfirmRestore(false);
                        setEditing(true);
                      }}
                      onChange={(e) => {
                        setValue(e.target.value);
                        setError(null);
                      }}
                      onKeyDown={(e) => editing && e.key === "Enter" && save()}
                      ref={nameRef}
                      title={
                        editing ? undefined : "Kattintson a név javításához"
                      }
                      className={`field flex-1 min-w-0 ${editing ? "" : "cursor-pointer bg-[#f5f5f2] text-black/80 hover:border-navy-2"}`}
                    />
                    {m.originalName && !editing && (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => setConfirmRestore(true)}
                        title={`Visszaállítás erre: ${m.originalName}`}
                        className="shrink-0 rounded-md border border-navy-2 text-navy-2 px-3 py-2 text-sm font-bold hover:bg-navy-2 hover:text-white cursor-pointer disabled:opacity-50"
                      >
                        ↺ Visszaállítás
                      </button>
                    )}
                  </div>
                  {confirmRestore && (
                    <div className="mt-2 rounded-md border border-gold bg-gold-soft/50 p-3 text-sm">
                      <p>
                        Visszaállítja erre: <b>{m.originalName}</b>?
                      </p>
                      <div className="mt-3 flex justify-end gap-2">
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => setConfirmRestore(false)}
                          className="rounded-md border border-line bg-white px-3 py-1.5 text-sm font-bold text-muted hover:bg-[#f5f5f2] cursor-pointer"
                        >
                          Mégse
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() =>
                            run(() => restoreMemberName(ref_, m.seq))
                          }
                          className="rounded-md bg-navy-2 text-white px-3 py-1.5 text-sm font-bold hover:brightness-110 cursor-pointer disabled:opacity-50"
                        >
                          {pending ? "…" : "Igen, visszaállítom"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                {fields.map(([k, v]) => (
                  <label key={k} className="block">
                    <span className="text-muted">{k}</span>
                    <input
                      disabled
                      value={v}
                      className="field mt-1 w-full bg-[#f5f5f2] text-black/80 cursor-not-allowed"
                    />
                  </label>
                ))}
              </div>
              {m.isContact && (
                <p className="mt-1.5 text-xs text-muted">
                  A kapcsolattartó neve is erre változik (levél, postázás).
                </p>
              )}
              <p className="mt-1.5 text-xs text-muted">
                A már kiküldött e-mailek és jegyek nem változnak, újat nem
                küldünk.
              </p>
              {error && (
                <p className="mt-2 text-sm font-semibold text-sold">{error}</p>
              )}

              {!confirmRestore && (
                <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={editing ? cancelEdit : close}
                    className="rounded-md border border-line px-4 py-2 text-sm font-bold text-muted hover:bg-[#f5f5f2] cursor-pointer"
                  >
                    {editing ? "Mégse" : "Bezárás"}
                  </button>
                  {editing && (
                    <button
                      type="button"
                      disabled={pending || !changed || !value.trim()}
                      onClick={save}
                      className="rounded-md bg-free text-white px-4 py-2 text-sm font-bold hover:brightness-110 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {pending ? "…" : "Mentés"}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
