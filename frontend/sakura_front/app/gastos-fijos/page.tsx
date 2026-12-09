"use client";

// Gastos fijos: misma fuente de datos que "Gastos fijos" en Planificación (plan.fixed).
// Acá se gestionan con más detalle: vencimiento, categoría, estado del mes e historial de pagos.

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { FiPlus, FiEdit2, FiTrash2, FiX, FiCheck, FiChevronLeft, FiChevronRight, FiClock } from "react-icons/fi";
import { useCurrency } from "../context/CurrencyContext";
import { apiFetch } from "../../src/lib/api";
import { PageSkeleton } from "../../src/components/Skeleton";

type Cur = "ARS" | "USD" | "EUR";

interface FixedItem {
  id: string;
  name: string;
  amount: number;              // estimado mensual
  currency: Cur;
  payments?: Record<string, number>; // lo pagado de verdad cada mes ("YYYY-MM")
  due_day?: number | null;     // día del mes en que vence
  category?: string;
}

const API = `${process.env.NEXT_PUBLIC_API_URL}/api/planning`;
const CURRENCIES: Cur[] = ["ARS", "USD", "EUR"];
const CATEGORIES = ["Vivienda", "Servicios", "Suscripciones", "Transporte", "Salud", "Educación", "Seguros", "Otros"];
const CATEGORY_EMOJI: Record<string, string> = {
  Vivienda: "🏠", Servicios: "💡", Suscripciones: "📺", Transporte: "🚗", Salud: "🩺", Educación: "📚", Seguros: "🛡️", Otros: "📌",
};

const currentMonth = () => new Date().toISOString().slice(0, 7);

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(month: string, short = false): string {
  const [y, m] = month.split("-").map(Number);
  const s = new Date(y, m - 1, 1).toLocaleDateString("es-AR", short ? { month: "short", year: "2-digit" } : { month: "long", year: "numeric" });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function formatOriginal(amount: number, currency: string) {
  return new Intl.NumberFormat(currency === "ARS" ? "es-AR" : "en-US", {
    style: "currency", currency, minimumFractionDigits: currency === "ARS" ? 0 : 2, maximumFractionDigits: 2,
  }).format(amount);
}

export default function GastosFijosPage() {
  const { currency, rates, formatCurrency } = useCurrency();
  const [items, setItems] = useState<FixedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [viewMonth, setViewMonth] = useState(currentMonth());

  // Pago del mes visto
  const [payingId, setPayingId] = useState<string | null>(null);
  const [payInput, setPayInput] = useState("");
  const [historyId, setHistoryId] = useState<string | null>(null);

  // Modal alta/edición
  const [form, setForm] = useState<null | { editing: FixedItem | null }>(null);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [itemCurrency, setItemCurrency] = useState<Cur>("ARS");
  const [dueDay, setDueDay] = useState("");
  const [category, setCategory] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const fetchItems = useCallback(async () => {
    try {
      const res = await apiFetch(API);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setItems((await res.json()).fixed || []);
      setError("");
    } catch (err) {
      console.error("Error al cargar gastos fijos:", err);
      setError("No se pudieron cargar los gastos fijos. Revisa que el backend esté funcionando.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchItems(); }, [fetchItems]);

  const toARS = useCallback((value: number, cur: string) => value * (rates[cur as Cur] || 1), [rates]);
  const isCurrent = viewMonth === currentMonth();
  const isPastMonth = viewMonth < currentMonth();
  const today = new Date().getDate();

  // Estado de cada gasto en el mes visto
  const rows = useMemo(() => items.map(item => {
    const paid = item.payments?.[viewMonth];
    const isPaid = paid !== undefined;
    const overdue = !isPaid && ((isCurrent && !!item.due_day && item.due_day < today) || isPastMonth);
    const dueSoon = !isPaid && isCurrent && !!item.due_day && item.due_day >= today && item.due_day - today <= 3;
    return { ...item, paid, isPaid, overdue, dueSoon };
  }).sort((a, b) => {
    // Pendientes primero (por día de vencimiento), después los pagados
    if (a.isPaid !== b.isPaid) return a.isPaid ? 1 : -1;
    return (a.due_day ?? 99) - (b.due_day ?? 99) || a.name.localeCompare(b.name);
  }), [items, viewMonth, isCurrent, isPastMonth, today]);

  const summary = useMemo(() => {
    const estimated = rows.reduce((s, r) => s + toARS(r.amount, r.currency), 0);
    const paid = rows.filter(r => r.isPaid).reduce((s, r) => s + toARS(r.paid!, r.currency), 0);
    const pendingEstimate = rows.filter(r => !r.isPaid).reduce((s, r) => s + toARS(r.amount, r.currency), 0);
    const paidEstimate = rows.filter(r => r.isPaid).reduce((s, r) => s + toARS(r.amount, r.currency), 0);
    return {
      estimated, paid, pendingEstimate, diff: paid - paidEstimate,
      paidCount: rows.filter(r => r.isPaid).length, overdueCount: rows.filter(r => r.overdue).length,
    };
  }, [rows, toARS]);

  // ---- Pagos ----
  const startPayment = (item: FixedItem) => {
    setPayingId(item.id);
    setPayInput(String(item.payments?.[viewMonth] ?? item.amount));
  };

  const savePayment = async (item: FixedItem, value: number | null) => {
    const res = await apiFetch(`${API}/fixed/${item.id}/payments/${viewMonth}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: value }),
    });
    if (res.ok) {
      setPayingId(null);
      fetchItems();
    }
  };

  // ---- Alta / edición ----
  const openForm = (item: FixedItem | null = null) => {
    setForm({ editing: item });
    setName(item?.name ?? "");
    setAmount(item ? String(item.amount) : "");
    setItemCurrency(item?.currency ?? (currency as Cur));
    setDueDay(item?.due_day ? String(item.due_day) : "");
    setCategory(item?.category ?? "");
    setFormError("");
  };

  const submitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const value = parseFloat(amount);
    const day = dueDay ? parseInt(dueDay) : null;
    if (!name.trim() || isNaN(value) || value <= 0) return;
    if (day !== null && (day < 1 || day > 31)) { setFormError("El día de vencimiento va de 1 a 31."); return; }
    setSaving(true);
    setFormError("");
    try {
      const body = { name: name.trim(), amount: value, currency: itemCurrency, due_day: day, category, date: null };
      const res = await apiFetch(form.editing ? `${API}/fixed/${form.editing.id}` : `${API}/fixed`, {
        method: form.editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error();
      setForm(null);
      fetchItems();
    } catch {
      setFormError("No se pudo guardar el gasto. Revisa los datos.");
    } finally {
      setSaving(false);
    }
  };

  const deleteItem = async (item: FixedItem) => {
    if (!confirm(`¿Eliminar "${item.name}"? También se borra su historial de pagos.`)) return;
    const res = await apiFetch(`${API}/fixed/${item.id}`, { method: "DELETE" });
    if (res.ok) fetchItems();
  };

  // ---- UI ----
  const card = "bg-white dark:bg-[#111] rounded-3xl border border-slate-200 dark:border-[#222] shadow-[0_4px_20px_rgba(0,0,0,0.02)]";
  const input = "w-full px-4 py-3 bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-[#222] rounded-2xl text-sm font-semibold outline-none focus:border-pink-400 dark:focus:border-[#FFB7C5] transition-colors";
  const label = "text-xs font-bold text-slate-400 uppercase tracking-wider";
  const primaryBtn = "bg-gradient-to-r from-pink-500 to-rose-500 dark:from-[#FFB7C5] dark:to-[#ffa0b3] text-white dark:text-black font-extrabold rounded-2xl hover:opacity-90 transition-all disabled:opacity-50 cursor-pointer";

  if (loading) return <PageSkeleton stats={3} blocks={2} />;
  if (error) return <p className="text-center text-red-500 py-32 font-semibold">{error}</p>;

  const pct = summary.estimated > 0 ? Math.min(100, (summary.paid / summary.estimated) * 100) : 0;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0a0a0a] text-slate-800 dark:text-slate-200 py-8 px-4 sm:px-8">
      <div className="max-w-6xl mx-auto flex flex-col gap-8">

        {/* Header */}
        <header className="border-b border-slate-200 dark:border-[#222] pb-6 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div>
            <span className="text-pink-500 dark:text-[#FFB7C5] font-semibold text-sm tracking-wide uppercase">Sakura Fijos</span>
            <h1 className="text-4xl font-extrabold text-slate-900 dark:text-white mt-1 tracking-tight">Gastos fijos</h1>
            <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">
              Lo que pagas todos los meses. Registra cuánto pagaste de verdad: se usa en{" "}
              <Link href="/planificacion" className="font-semibold text-pink-500 dark:text-[#FFB7C5] hover:underline">Planificación</Link>.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 bg-white dark:bg-[#111] border border-slate-200 dark:border-[#222] rounded-full px-2 py-1">
              <button onClick={() => setViewMonth(m => shiftMonth(m, -1))} className="p-1.5 text-slate-500 hover:text-pink-500 cursor-pointer" aria-label="Mes anterior"><FiChevronLeft /></button>
              <span className="text-sm font-bold min-w-[130px] text-center">{monthLabel(viewMonth)}</span>
              <button onClick={() => setViewMonth(m => shiftMonth(m, 1))} className="p-1.5 text-slate-500 hover:text-pink-500 cursor-pointer" aria-label="Mes siguiente"><FiChevronRight /></button>
            </div>
            <button onClick={() => openForm()} className={`flex items-center gap-2 px-4 py-2.5 text-sm ${primaryBtn}`}>
              <FiPlus /> Gasto
            </button>
          </div>
        </header>

        {items.length === 0 ? (
          <div className={`${card} p-10 flex flex-col items-center text-center gap-4`}>
            <p className="text-5xl">🏠</p>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">Agrega tu primer gasto fijo</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md">Alquiler, servicios, suscripciones… Pon cuánto estimas pagar y el día que vence; cada mes registras lo que pagaste.</p>
            <button onClick={() => openForm()} className={`px-6 py-3 text-sm ${primaryBtn}`}>Agregar gasto fijo</button>
          </div>
        ) : (
          <>
            {/* Resumen del mes */}
            <div className={`${card} p-6 flex flex-col gap-4`}>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div><span className={label}>Estimado</span><p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">{formatCurrency(summary.estimated)}</p></div>
                <div><span className={label}>Pagado</span><p className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1">{formatCurrency(summary.paid)}</p></div>
                <div><span className={label}>Falta pagar</span><p className={`text-2xl font-extrabold mt-1 ${summary.pendingEstimate > 0 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`}>{summary.pendingEstimate > 0 ? formatCurrency(summary.pendingEstimate) : "Nada 🎉"}</p></div>
                <div>
                  <span className={label}>Pagados</span>
                  <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">{summary.paidCount} <span className="text-base text-slate-400">de {rows.length}</span></p>
                </div>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-[#222] overflow-hidden">
                <div className="h-full rounded-full bg-emerald-400 transition-all duration-500" style={{ width: `${pct}%` }} />
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs font-semibold">
                {summary.paidCount > 0 && summary.diff !== 0 && (
                  <span className={summary.diff > 0 ? "text-red-500" : "text-emerald-500"}>
                    En lo ya pagado: {summary.diff > 0 ? "+" : "−"}{formatCurrency(Math.abs(summary.diff))} {summary.diff > 0 ? "más" : "menos"} de lo estimado
                  </span>
                )}
                {summary.overdueCount > 0 && (
                  <span className="text-red-500">⚠️ {summary.overdueCount} {summary.overdueCount === 1 ? "gasto vencido" : "gastos vencidos"} sin registrar</span>
                )}
              </div>
            </div>

            {/* Lista */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {rows.map(item => {
                const diff = item.isPaid ? item.paid! - item.amount : 0;
                const editing = payingId === item.id;
                const history = Object.entries(item.payments || {}).sort((a, b) => b[0].localeCompare(a[0]));
                const last3 = history.slice(0, 3).map(([, v]) => v);
                const avg = last3.length ? last3.reduce((s, v) => s + v, 0) / last3.length : null;
                return (
                  <div key={item.id} className={`${card} p-5 flex flex-col gap-3 ${item.overdue ? "border-red-200 dark:border-red-500/30" : ""}`}>
                    <div className="flex justify-between items-start gap-3">
                      <div className="min-w-0">
                        <p className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                          {CATEGORY_EMOJI[item.category || ""] ?? "📌"} {item.name}
                        </p>
                        <div className="flex flex-wrap gap-2 mt-1 text-[10px] font-bold uppercase">
                          {item.category && <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#1c1c1c] text-slate-500">{item.category}</span>}
                          {item.due_day && (
                            <span className={`flex items-center gap-1 px-2 py-0.5 rounded-full ${item.overdue ? "bg-red-50 dark:bg-red-500/10 text-red-500" : item.dueSoon ? "bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400" : "bg-slate-100 dark:bg-[#1c1c1c] text-slate-500"}`}>
                              <FiClock size={10} /> Vence el {item.due_day}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-extrabold text-slate-950 dark:text-white">{formatOriginal(item.amount, item.currency)}</p>
                        <p className="text-[10px] font-bold uppercase text-slate-400">Estimado</p>
                      </div>
                    </div>

                    {/* Estado del mes */}
                    {editing ? (
                      <div className="flex items-center gap-2">
                        <input type="number" min={0} step="any" inputMode="decimal" autoFocus value={payInput}
                          onChange={e => setPayInput(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === "Enter" && payInput !== "" && Number(payInput) >= 0) savePayment(item, Number(payInput));
                            if (e.key === "Escape") setPayingId(null);
                          }}
                          placeholder="Monto pagado"
                          className="flex-1 min-w-0 px-3 py-2 bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-[#222] rounded-xl text-sm font-bold text-right outline-none focus:border-pink-400 dark:focus:border-[#FFB7C5]" />
                        <span className="text-[11px] font-bold text-slate-400">{item.currency}</span>
                        <button onClick={() => payInput !== "" && Number(payInput) >= 0 && savePayment(item, Number(payInput))} title="Guardar pago"
                          className="p-2 rounded-xl bg-emerald-500 text-white hover:opacity-90 cursor-pointer"><FiCheck /></button>
                        <button onClick={() => setPayingId(null)} title="Cancelar"
                          className="p-2 rounded-xl bg-slate-100 dark:bg-[#222] text-slate-500 cursor-pointer"><FiX /></button>
                      </div>
                    ) : item.isPaid ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-500/5">
                        <span className="text-emerald-600 dark:text-emerald-400">
                          ✓ Pagaste {formatOriginal(item.paid!, item.currency)}
                          {diff !== 0 && (
                            <span className={diff > 0 ? "text-red-500 ml-1" : "text-emerald-500 ml-1"}>
                              ({diff > 0 ? "+" : "−"}{formatOriginal(Math.abs(diff), item.currency)})
                            </span>
                          )}
                        </span>
                        <span className="flex gap-3">
                          <button onClick={() => startPayment(item)} className="text-slate-400 hover:text-pink-500 dark:hover:text-[#FFB7C5] cursor-pointer">Editar</button>
                          <button onClick={() => savePayment(item, null)} className="text-slate-400 hover:text-red-500 cursor-pointer">Quitar</button>
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-xs font-bold ${item.overdue ? "text-red-500" : item.dueSoon ? "text-amber-600 dark:text-amber-400" : "text-slate-400"}`}>
                          {item.overdue ? (isPastMonth ? "No registrado" : "Vencido") : item.dueSoon ? (item.due_day === today ? "Vence hoy" : `Vence en ${item.due_day! - today} ${item.due_day! - today === 1 ? "día" : "días"}`) : "Pendiente"}
                        </span>
                        <button onClick={() => startPayment(item)} className={`px-3 py-1.5 text-xs ${primaryBtn}`}>Registrar pago</button>
                      </div>
                    )}

                    {/* Historial y acciones */}
                    <div className="flex items-center justify-between gap-2 border-t border-slate-100 dark:border-[#222] pt-2">
                      <button onClick={() => setHistoryId(id => (id === item.id ? null : item.id))}
                        className="text-[11px] font-bold text-slate-400 hover:text-pink-500 dark:hover:text-[#FFB7C5] cursor-pointer">
                        {historyId === item.id ? "Ocultar historial" : `Historial (${history.length})`}
                      </button>
                      <div className="flex gap-1">
                        <button onClick={() => openForm(item)} title="Editar" className="p-1.5 rounded-lg text-slate-400 hover:text-pink-500 dark:hover:text-[#FFB7C5] cursor-pointer"><FiEdit2 size={14} /></button>
                        <button onClick={() => deleteItem(item)} title="Eliminar" className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 cursor-pointer"><FiTrash2 size={14} /></button>
                      </div>
                    </div>
                    {historyId === item.id && (
                      history.length === 0 ? (
                        <p className="text-[11px] text-slate-400 italic">Todavía no registraste pagos.</p>
                      ) : (
                        <div className="flex flex-col gap-1">
                          {avg !== null && (
                            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                              Promedio de los últimos {last3.length} pagos: {formatOriginal(avg, item.currency)}
                            </p>
                          )}
                          {history.map(([month, value]) => (
                            <div key={month} className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                              <span>{monthLabel(month)}</span>
                              <span className="font-bold text-slate-700 dark:text-slate-200">{formatOriginal(value, item.currency)}</span>
                            </div>
                          ))}
                        </div>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Modal alta/edición */}
      {form && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/80 backdrop-blur-sm flex justify-center items-center p-4" onMouseDown={e => { if (e.target === e.currentTarget) setForm(null); }}>
          <div className="bg-white dark:bg-[#111] rounded-[2.5rem] border border-slate-200 dark:border-[#222] max-w-md w-full p-8 shadow-2xl flex flex-col gap-6 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center">
              <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">{form.editing ? "Editar gasto fijo" : "Nuevo gasto fijo"}</h2>
              <button onClick={() => setForm(null)} className="text-slate-400 hover:text-slate-600 p-1.5 rounded-xl cursor-pointer"><FiX className="text-xl" /></button>
            </div>
            <form onSubmit={submitForm} className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <label className={label}>Nombre</label>
                <input required value={name} onChange={e => setName(e.target.value)} placeholder="Ej: Alquiler, Luz, Netflix" className={input} />
              </div>
              <div className="flex flex-col gap-2">
                <label className={label}>Monto estimado por mes</label>
                <input required type="number" step="any" min="0.01" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0" className={`${input} text-right`} />
                <div className="flex bg-slate-100 dark:bg-[#161616] rounded-xl p-1 border border-slate-200 dark:border-[#222]">
                  {CURRENCIES.map(c => (
                    <button key={c} type="button" onClick={() => setItemCurrency(c)}
                      className={`flex-1 px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${itemCurrency === c ? "bg-white dark:bg-[#222] text-pink-500 dark:text-[#FFB7C5] shadow-sm" : "text-slate-500"}`}>{c}</button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-2">
                  <label className={label}>Vence el día</label>
                  <input type="number" min={1} max={31} inputMode="numeric" value={dueDay} onChange={e => setDueDay(e.target.value)} placeholder="Opcional" className={`${input} text-right`} />
                </div>
                <div className="flex flex-col gap-2">
                  <label className={label}>Categoría</label>
                  <select value={category} onChange={e => setCategory(e.target.value)} className={`${input} cursor-pointer`}>
                    <option value="">Sin categoría</option>
                    {CATEGORIES.map(c => <option key={c} value={c}>{CATEGORY_EMOJI[c]} {c}</option>)}
                  </select>
                </div>
              </div>
              {formError && <p className="text-xs font-semibold text-red-500 bg-red-50 dark:bg-red-500/10 rounded-xl px-3 py-2">{formError}</p>}
              <button type="submit" disabled={saving} className={`w-full mt-2 py-3.5 text-sm ${primaryBtn}`}>{saving ? "Guardando…" : form.editing ? "Guardar cambios" : "Agregar gasto"}</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
