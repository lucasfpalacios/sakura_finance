"use client";

// Botón "+" flotante en todas las secciones: abre un modal para cargar un gasto o ingreso sin ir al Dashboard.

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { FiPlus, FiX } from "react-icons/fi";
import { useAuth } from "../../app/context/AuthContext";
import { useNotifications } from "../../app/context/NotificationContext";
import { API_URL, apiFetch } from "../lib/api";
import { TRANSACTION_SAVED_EVENT, suggestCategory } from "../lib/autocategory";

type Kind = "expense" | "income";
interface Cat { name: string; type: Kind }

const todayISO = () => new Date().toLocaleDateString("en-CA"); // AAAA-MM-DD en hora local

export default function QuickAdd() {
  const { user } = useAuth();
  const pathname = usePathname();
  const { refreshNotifications } = useNotifications();

  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("expense");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState(todayISO());
  const [category, setCategory] = useState("");
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [categories, setCategories] = useState<Cat[]>([]);
  const [newCat, setNewCat] = useState<string | null>(null); // null = no se está creando una categoría
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const amountRef = useRef<HTMLInputElement>(null);

  const loadCategories = async () => {
    const res = await apiFetch(`${API_URL}/api/report`);
    if (!res.ok) return;
    const data = await res.json();
    setCategories((data.subcategories || []).map((c: Cat) => ({ name: c.name, type: c.type === "income" ? "income" : "expense" })));
  };

  const openModal = () => {
    setKind("expense");
    setAmount("");
    setDescription("");
    setDate(todayISO());
    setCategory("");
    setCategoryTouched(false);
    setNewCat(null);
    setError("");
    setOpen(true);
    loadCategories().catch(() => setError("No se pudieron cargar las categorías."));
  };

  // Escape cierra; el foco va al monto al abrir
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => amountRef.current?.focus(), 50);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => { clearTimeout(t); window.removeEventListener("keydown", onKey); };
  }, [open]);

  if (!user || pathname?.startsWith("/login")) return null;

  const options = categories.filter(c => c.type === kind).map(c => c.name);

  const onDescription = (value: string) => {
    setDescription(value);
    // Sugiere categoría mientras no se haya elegido una a mano
    if (!categoryTouched) {
      const s = suggestCategory(value, options);
      if (s) setCategory(s);
    }
  };

  const switchKind = (k: Kind) => {
    setKind(k);
    setCategory("");
    setCategoryTouched(false);
    setNewCat(null);
  };

  const createCategory = async () => {
    const name = (newCat || "").trim();
    if (!name) return;
    setError("");
    const res = await apiFetch(`${API_URL}/api/category`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, type: kind }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      setError(typeof err.detail === "string" ? err.detail : "No se pudo crear la categoría.");
      return;
    }
    setCategories(cs => [...cs, { name, type: kind }]);
    setCategory(name);
    setCategoryTouched(true);
    setNewCat(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = parseFloat(amount);
    if (!(value > 0)) { setError("Pon un monto mayor a 0."); return; }
    if (!category) { setError("Elige una categoría."); return; }
    setSaving(true);
    setError("");
    try {
      const res = await apiFetch(`${API_URL}/api/transaction`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: value, description: description.trim() || category, category_name: category, date }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(typeof err.detail === "string" ? err.detail : "No se pudo guardar.");
        return;
      }
      setOpen(false);
      window.dispatchEvent(new CustomEvent(TRANSACTION_SAVED_EVENT));
      refreshNotifications();
      setToast(kind === "expense" ? "Gasto guardado" : "Ingreso guardado");
      setTimeout(() => setToast(""), 2500);
    } catch {
      setError("No se pudo guardar. Revisa la conexión.");
    } finally {
      setSaving(false);
    }
  };

  const input = "w-full px-4 py-3 bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-[#222] rounded-2xl text-sm font-semibold outline-none focus:border-pink-400 dark:focus:border-[#FFB7C5] transition-colors";
  const label = "text-xs font-bold text-slate-400 uppercase tracking-wider";

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        aria-label="Cargar gasto o ingreso"
        title="Cargar gasto o ingreso"
        className="fixed right-5 lg:right-8 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] lg:bottom-8 z-40 w-14 h-14 rounded-full bg-gradient-to-br from-pink-500 to-rose-500 dark:from-[#FFB7C5] dark:to-[#ffa0b3] text-white dark:text-black shadow-xl shadow-pink-500/30 flex items-center justify-center hover:scale-105 active:scale-95 transition-transform cursor-pointer"
      >
        <FiPlus className="text-3xl" />
      </button>

      {toast && (
        <div role="status" className="fixed left-1/2 -translate-x-1/2 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-50 px-4 py-2.5 rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-black text-sm font-bold shadow-xl">
          ✓ {toast}
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/80 backdrop-blur-sm flex justify-center items-end sm:items-center p-0 sm:p-4"
          onMouseDown={e => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="quickadd-title"
            className="bg-white dark:bg-[#111] rounded-t-[2rem] sm:rounded-[2.5rem] border border-slate-200 dark:border-[#222] w-full sm:max-w-md p-6 sm:p-8 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-2xl flex flex-col gap-5 max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-center">
              <h2 id="quickadd-title" className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                {kind === "expense" ? "Nuevo gasto" : "Nuevo ingreso"}
              </h2>
              <button onClick={() => setOpen(false)} aria-label="Cerrar" className="text-slate-400 hover:text-slate-600 p-1.5 rounded-xl cursor-pointer"><FiX className="text-xl" /></button>
            </div>

            <div className="flex bg-slate-100 dark:bg-[#161616] p-1 rounded-xl border border-slate-200 dark:border-[#222]">
              {(["expense", "income"] as Kind[]).map(k => (
                <button key={k} type="button" onClick={() => switchKind(k)}
                  className={`flex-1 py-2 text-sm font-bold rounded-lg transition-all cursor-pointer ${kind === k ? "bg-white dark:bg-[#222] shadow-sm " + (k === "expense" ? "text-pink-500 dark:text-[#FFB7C5]" : "text-emerald-600 dark:text-emerald-400") : "text-slate-500"}`}>
                  {k === "expense" ? "Gasto" : "Ingreso"}
                </button>
              ))}
            </div>

            <form onSubmit={submit} className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-2">
                  <label htmlFor="qa-amount" className={label}>Monto ($)</label>
                  <input id="qa-amount" ref={amountRef} type="number" step="any" min="0" inputMode="decimal" required
                    value={amount} onChange={e => setAmount(e.target.value)} placeholder="Ej: 2500" className={`${input} text-right`} />
                </div>
                <div className="flex flex-col gap-2">
                  <label htmlFor="qa-date" className={label}>Fecha</label>
                  <input id="qa-date" type="date" required value={date} onChange={e => setDate(e.target.value)} className={`${input} cursor-pointer`} />
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <label htmlFor="qa-desc" className={label}>Descripción</label>
                <input id="qa-desc" value={description} onChange={e => onDescription(e.target.value)} maxLength={80}
                  placeholder={kind === "expense" ? "Ej: Super Coto" : "Ej: Sueldo"} className={input} />
              </div>

              <div className="flex flex-col gap-2">
                <label htmlFor="qa-cat" className={label}>Categoría</label>
                {newCat === null ? (
                  <div className="flex gap-2">
                    <select id="qa-cat" value={category} onChange={e => { setCategory(e.target.value); setCategoryTouched(true); }} className={`${input} cursor-pointer`}>
                      <option value="">Seleccionar categoría</option>
                      {options.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <button type="button" onClick={() => setNewCat("")}
                      className="shrink-0 px-3 rounded-2xl border border-slate-200 dark:border-[#222] text-xs font-bold text-slate-600 dark:text-slate-300 hover:border-pink-300 dark:hover:border-[#FFB7C5]/50 cursor-pointer">
                      + Nueva
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <input value={newCat} onChange={e => setNewCat(e.target.value)} autoFocus maxLength={40}
                      onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); createCategory(); } }}
                      placeholder={`Nueva categoría de ${kind === "expense" ? "gasto" : "ingreso"}`} className={input} />
                    <button type="button" onClick={createCategory} className="shrink-0 px-3 rounded-2xl bg-emerald-500 text-white text-xs font-bold hover:opacity-90 cursor-pointer">Crear</button>
                    <button type="button" onClick={() => setNewCat(null)} aria-label="Cancelar" className="shrink-0 px-2 text-slate-400 hover:text-slate-600 cursor-pointer"><FiX /></button>
                  </div>
                )}
              </div>

              {error && <p className="text-xs font-semibold text-red-500 bg-red-50 dark:bg-red-500/10 rounded-xl px-3 py-2">{error}</p>}

              <button type="submit" disabled={saving}
                className="w-full mt-1 bg-gradient-to-r from-pink-500 to-rose-500 dark:from-[#FFB7C5] dark:to-[#ffa0b3] text-white dark:text-black font-extrabold py-3.5 rounded-2xl hover:opacity-90 transition-all disabled:opacity-50 cursor-pointer text-sm">
                {saving ? "Guardando…" : kind === "expense" ? "Guardar gasto" : "Guardar ingreso"}
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
