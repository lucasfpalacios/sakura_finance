"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { useCurrency } from "../context/CurrencyContext";
import { 
  FiPlus, 
  FiTrash2, 
  FiEdit2, 
  FiCheckCircle, 
  FiClock, 
  FiUser,
  FiFileText,
  FiCalendar,
  FiX
} from "react-icons/fi";
import { apiFetch } from "../../src/lib/api";
import { CardSkeleton } from "../../src/components/Skeleton";
import { DebtPayment, comparePayment, debtProgress } from "../../src/lib/debts";

const formatDebt = (value: number, cur: string) =>
  new Intl.NumberFormat(cur === "ARS" ? "es-AR" : "en-US", {
    style: "currency", currency: cur, minimumFractionDigits: cur === "ARS" ? 0 : 2, maximumFractionDigits: 2,
  }).format(value);

// Texto y color de "pagaste más / menos / justo la cuota"
function paymentDiff(paid: number, expected: number, cur: string) {
  const { diff, kind } = comparePayment(paid, expected);
  if (kind === "same") return { text: "Justo la cuota", cls: "text-slate-500 dark:text-slate-400" };
  return kind === "more"
    ? { text: `${formatDebt(diff, cur)} más que la cuota`, cls: "text-emerald-600 dark:text-emerald-400" }
    : { text: `${formatDebt(diff, cur)} menos que la cuota`, cls: "text-amber-600 dark:text-amber-400" };
}

interface Debt {
  id: string;
  amount: number;
  currency: string;
  creditor: string;
  description: string;
  due_date: string | null;
  deadline?: string | null;
  status: "pending" | "paid";
  installments?: number | null;   // en cuántas cuotas se paga (null = pago único)
  installments_paid?: number;     // cuántas cuotas ya se pagaron
  notes?: string;                 // comentario libre
  payments?: DebtPayment[];       // pagos registrados, de una cuota o sueltos
}

export default function DeudasPage() {
  const { currency, rates, formatCurrency } = useCurrency();
  
  const [debts, setDebts] = useState<Debt[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"pending" | "paid">("pending");

  // Form States
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingDebt, setEditingDebt] = useState<Debt | null>(null);
  const [creditor, setCreditor] = useState("");
  const [amount, setAmount] = useState("");
  const [debtCurrency, setDebtCurrency] = useState("ARS");
  const [description, setDescription] = useState("");
  const [debtDate, setDebtDate] = useState("");
  const [debtDeadline, setDebtDeadline] = useState("");
  const [debtInstallments, setDebtInstallments] = useState("");
  const [debtInstPaid, setDebtInstPaid] = useState("");
  const [debtNotes, setDebtNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Currency Dropdown States
  const [isCurrencyDropdownOpen, setIsCurrencyDropdownOpen] = useState(false);
  const currencyDropdownRef = useRef<HTMLDivElement>(null);

  // Modal feedback
  const [successMessage, setSuccessMessage] = useState("");

  // Cast icons to prevent Next.js strict typings warnings
  const PlusIcon = FiPlus as any;
  const TrashIcon = FiTrash2 as any;
  const EditIcon = FiEdit2 as any;
  const CheckIcon = FiCheckCircle as any;
  const ClockIcon = FiClock as any;
  const UserIcon = FiUser as any;
  const DocIcon = FiFileText as any;
  const CalendarIcon = FiCalendar as any;
  const XIcon = FiX as any;

  useEffect(() => {
    fetchDebts();
  }, []);

  // Click outside to close currency dropdown
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (currencyDropdownRef.current && !currencyDropdownRef.current.contains(event.target as Node)) {
        setIsCurrencyDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const fetchDebts = async () => {
    try {
      const res = await apiFetch(`${process.env.NEXT_PUBLIC_API_URL}/api/debts`);
      if (res.ok) {
        setDebts(await res.json());
      }
    } catch (err) {
      console.error("Error al cargar deudas:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenAddForm = () => {
    setEditingDebt(null);
    setCreditor("");
    setAmount("");
    setDebtCurrency(currency); // Default to active global currency
    setDescription("");
    setDebtDate("");
    setDebtDeadline("");
    setDebtInstallments("");
    setDebtInstPaid("");
    setDebtNotes("");
    setIsFormOpen(true);
  };

  const handleOpenEditForm = (debt: Debt) => {
    setEditingDebt(debt);
    setCreditor(debt.creditor);
    setAmount(debt.amount.toString());
    setDebtCurrency(debt.currency);
    setDescription(debt.description);
    setDebtDate(debt.due_date || "");
    setDebtDeadline(debt.deadline || "");
    setDebtInstallments(debt.installments ? String(debt.installments) : "");
    setDebtInstPaid(debt.installments_paid ? String(debt.installments_paid) : "");
    setDebtNotes(debt.notes || "");
    setIsFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = parseFloat(amount);
    if (!creditor.trim() || isNaN(parsedAmount) || parsedAmount <= 0) return;

    const instN = parseInt(debtInstallments) || 0;
    const instPaid = Math.min(parseInt(debtInstPaid) || 0, instN);
    const recorded = editingDebt && instN > 1 ? debtProgress(editingDebt).recorded : 0;
    if (instPaid < recorded) {
      alert(`Hay ${recorded} ${recorded === 1 ? "cuota con pago registrado" : "cuotas con pago registrado"}. Para descontarlas, deshaz esos pagos desde la deuda.`);
      return;
    }

    setIsSubmitting(true);
    try {
      const body = {
        // Cuotas: null = pago único
        installments: instN > 1 ? instN : null,
        installments_paid: instN > 1 ? instPaid : 0,
        notes: debtNotes.trim(),
        creditor,
        amount: parsedAmount,
        currency: debtCurrency,
        description,
        due_date: debtDate || new Date().toISOString().split('T')[0],
        deadline: debtDeadline || null,
        status: editingDebt ? editingDebt.status : "pending"
      };

      const url = editingDebt 
        ? `${process.env.NEXT_PUBLIC_API_URL}/api/debts/${editingDebt.id}`
        : `${process.env.NEXT_PUBLIC_API_URL}/api/debts`;

      const method = editingDebt ? "PUT" : "POST";

      const res = await apiFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });

      if (res.ok) {
        await fetchDebts();
        setIsFormOpen(false);
        setSuccessMessage(editingDebt ? "Deuda modificada con éxito." : "Deuda agregada con éxito.");
        setTimeout(() => setSuccessMessage(""), 3000);
      }
    } catch (err) {
      console.error("Error al guardar deuda:", err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("¿Estás seguro de que deseas eliminar esta deuda?")) return;
    try {
      const res = await apiFetch(`${process.env.NEXT_PUBLIC_API_URL}/api/debts/${id}`, {
        method: "DELETE"
      });
      if (res.ok) {
        await fetchDebts();
      }
    } catch (err) {
      console.error("Error al eliminar deuda:", err);
    }
  };

  const handleToggleStatus = async (debt: Debt) => {
    try {
      const nextStatus = debt.status === "pending" ? "paid" : "pending";
      const res = await apiFetch(`${process.env.NEXT_PUBLIC_API_URL}/api/debts/${debt.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus })
      });
      if (res.ok) {
        await fetchDebts();
        setSuccessMessage(nextStatus === "paid" ? "¡Deuda saldada!" : "Deuda marcada como pendiente.");
        setTimeout(() => setSuccessMessage(""), 2500);
      }
    } catch (err) {
      console.error("Error al actualizar estado:", err);
    }
  };

  // ---- Pagos: de la próxima cuota si la deuda tiene cuotas pendientes, o sueltos ----
  const [payingDebt, setPayingDebt] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [savingPayment, setSavingPayment] = useState(false);

  const flash = (text: string) => {
    setSuccessMessage(text);
    setTimeout(() => setSuccessMessage(""), 3500);
  };

  const startPayment = (debt: Debt) => {
    const { n, paidCount, installmentAmount, remaining } = debtProgress(debt);
    // Cuota precargada; en la última, lo que falte para saldar
    const suggested = paidCount < n ? (paidCount === n - 1 ? remaining : installmentAmount) : 0;
    setPayAmount(suggested > 0 ? String(Math.round(suggested * 100) / 100) : "");
    setPayingDebt(debt.id);
  };

  const handleAddPayment = async (debt: Debt) => {
    const value = parseFloat(payAmount);
    if (isNaN(value) || value <= 0 || savingPayment) return;
    const { n, paidCount, installmentAmount } = debtProgress(debt);
    const isInstallment = paidCount < n;
    setSavingPayment(true);
    try {
      const res = await apiFetch(`${process.env.NEXT_PUBLIC_API_URL}/api/debts/${debt.id}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: value, is_installment: isInstallment }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(typeof data.detail === "string" ? data.detail : "No se pudo registrar el pago.");
        return;
      }
      setPayingDebt(null);
      setPayAmount("");
      await fetchDebts();
      const detail = isInstallment ? `Cuota ${paidCount + 1} registrada: ${paymentDiff(value, installmentAmount, debt.currency).text.toLowerCase()}.` : "Pago registrado.";
      flash(data.status === "paid" ? `${detail} ¡Deuda saldada!` : detail);
    } catch (err) {
      console.error("Error al registrar el pago:", err);
      alert("No se pudo registrar el pago. Revisa la conexión.");
    } finally {
      setSavingPayment(false);
    }
  };

  const undoRequest = async (path: string, method: "DELETE" | "POST", done: string) => {
    try {
      const res = await apiFetch(`${process.env.NEXT_PUBLIC_API_URL}/api/debts/${path}`, { method });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(typeof data.detail === "string" ? data.detail : "No se pudo deshacer.");
        return;
      }
      await fetchDebts();
      flash(done);
    } catch (err) {
      console.error("Error al deshacer:", err);
      alert("No se pudo deshacer. Revisa la conexión.");
    }
  };

  const handleDeletePayment = (debt: Debt, p: DebtPayment) => {
    if (!confirm(`¿Borrar el pago de ${formatDebt(p.amount, debt.currency)}?${p.installment ? ` La cuota ${p.installment} vuelve a estar pendiente.` : ""}`)) return;
    undoRequest(`${debt.id}/payments/${p.id}`, "DELETE", "Pago borrado.");
  };

  const handleUndoInstallment = (debt: Debt) => {
    const { paidCount } = debtProgress(debt);
    if (!confirm(`¿Deshacer la cuota ${paidCount}? Vuelve a estar pendiente.`)) return;
    undoRequest(`${debt.id}/installments/undo`, "POST", `Cuota ${paidCount} deshecha.`);
  };

  // Conversions & Calculations in ARS base
  const debtsComputed = useMemo(() => {
    return debts.map(d => {
      // Calculate ARS value
      const rate = rates[d.currency as "ARS" | "USD" | "EUR"] || 1;
      const amountARS = d.amount * rate;
      const progress = debtProgress(d);
      return {
        ...d,
        ...progress,
        amountARS,
        remainingARS: progress.remaining * rate,
      };
    });
  }, [debts, rates]);

  // Totals in ARS
  const totalPendingARS = useMemo(() => {
    return debtsComputed
      .filter(d => d.status === "pending")
      .reduce((sum, d) => sum + d.remainingARS, 0);
  }, [debtsComputed]);

  const totalPaidARS = useMemo(() => {
    return debtsComputed
      .filter(d => d.status === "paid")
      .reduce((sum, d) => sum + d.amountARS, 0)
      // + lo ya pagado en cuotas de deudas pendientes
      + debtsComputed.filter(d => d.status === "pending").reduce((sum, d) => sum + (d.amountARS - d.remainingARS), 0);
  }, [debtsComputed]);

  // Settlement percentage
  const settlementPercentage = useMemo(() => {
    const total = totalPendingARS + totalPaidARS;
    if (total === 0) return 0;
    return (totalPaidARS / total) * 100;
  }, [totalPendingARS, totalPaidARS]);

  // Filtered lists
  const pendingDebts = useMemo(() => {
    return debtsComputed.filter(d => d.status === "pending");
  }, [debtsComputed]);

  const paidDebts = useMemo(() => {
    return debtsComputed.filter(d => d.status === "paid");
  }, [debtsComputed]);

  // Grouped debts
  const groupedPendingDebts = useMemo(() => {
    const grouped = pendingDebts.reduce((acc, debt) => {
      const key = debt.creditor.trim().toLowerCase();
      if (!acc[key]) {
        acc[key] = { creditor: debt.creditor, totalARS: 0, debts: [] };
      }
      acc[key].totalARS += debt.amountARS;
      acc[key].debts.push(debt);
      return acc;
    }, {} as Record<string, { creditor: string; totalARS: number; debts: typeof pendingDebts }>);
    return Object.values(grouped).sort((a, b) => b.totalARS - a.totalARS);
  }, [pendingDebts]);

  const groupedPaidDebts = useMemo(() => {
    const grouped = paidDebts.reduce((acc, debt) => {
      const key = debt.creditor.trim().toLowerCase();
      if (!acc[key]) {
        acc[key] = { creditor: debt.creditor, totalARS: 0, debts: [] };
      }
      acc[key].totalARS += debt.amountARS;
      acc[key].debts.push(debt);
      return acc;
    }, {} as Record<string, { creditor: string; totalARS: number; debts: typeof paidDebts }>);
    return Object.values(grouped).sort((a, b) => b.totalARS - a.totalARS);
  }, [paidDebts]);

  return (
    <div className="min-h-screen font-sans bg-slate-50 dark:bg-[#0a0a0a] text-slate-800 dark:text-slate-200 py-8 px-4 sm:px-8 max-w-[100vw] overflow-x-hidden">
      <div className="max-w-6xl mx-auto flex flex-col gap-8">
        
        {/* Header */}
        <header className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 border-b border-slate-200 dark:border-[#222] pb-6">
          <div>
            <span className="text-pink-500 dark:text-[#FFB7C5] font-semibold text-sm tracking-wide uppercase">Sakura Liabilities</span>
            <h1 className="text-4xl font-extrabold text-slate-900 dark:text-white mt-1 tracking-tight">Registro de Deudas</h1>
            <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">Administra tus préstamos, saldos pendientes y compromisos financieros.</p>
          </div>
          <button 
            onClick={handleOpenAddForm}
            className="flex items-center justify-center gap-2 bg-gradient-to-r from-pink-500 to-rose-500 dark:from-[#FFB7C5] dark:to-[#ffa0b3] text-white dark:text-black font-extrabold px-5 py-3 rounded-2xl hover:opacity-90 transition-all shadow-[0_4px_15px_rgba(244,63,94,0.2)] hover:scale-[1.02] duration-300 cursor-pointer"
          >
            <PlusIcon className="text-xl" />
            <span>Nueva Deuda</span>
          </button>
        </header>

        {/* Success Alert popup */}
        {successMessage && (
          <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-400 px-4 py-3 rounded-2xl flex items-center gap-2.5 shadow-md animate-in fade-in slide-in-from-top-2 duration-300">
            <CheckIcon className="text-xl shrink-0" />
            <span className="text-sm font-semibold">{successMessage}</span>
          </div>
        )}

        {/* Metrics Row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          
          {/* Card 1: Pending */}
          <div className="bg-white dark:bg-[#111] p-6 rounded-3xl border border-slate-200 dark:border-[#222] shadow-[0_4px_20px_rgba(0,0,0,0.02)] flex items-center gap-5">
            <div className="bg-amber-100 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 p-4 rounded-2xl text-2xl shrink-0">
              💵
            </div>
            <div>
              <span className="text-xs text-slate-400 font-bold uppercase tracking-wider">Total Pendiente</span>
              <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-1">
                {formatCurrency(totalPendingARS)}
              </p>
            </div>
          </div>

          {/* Card 2: Settled */}
          <div className="bg-white dark:bg-[#111] p-6 rounded-3xl border border-slate-200 dark:border-[#222] shadow-[0_4px_20px_rgba(0,0,0,0.02)] flex items-center gap-5">
            <div className="bg-emerald-100 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 p-4 rounded-2xl text-2xl shrink-0">
              ✅
            </div>
            <div>
              <span className="text-xs text-slate-400 font-bold uppercase tracking-wider">Total Liquidado</span>
              <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-1">
                {formatCurrency(totalPaidARS)}
              </p>
            </div>
          </div>

          {/* Card 3: Settlement percentage */}
          <div className="bg-white dark:bg-[#111] p-6 rounded-3xl border border-slate-200 dark:border-[#222] shadow-[0_4px_20px_rgba(0,0,0,0.02)] flex flex-col justify-between gap-3">
            <div className="flex justify-between items-center">
              <span className="text-xs text-slate-400 font-bold uppercase tracking-wider">Progreso de Pago</span>
              <span className="text-sm font-extrabold text-pink-500 dark:text-[#FFB7C5]">{settlementPercentage.toFixed(0)}%</span>
            </div>
            <div className="w-full bg-slate-100 dark:bg-[#1a1a1a] h-3 rounded-full overflow-hidden border border-slate-200/50 dark:border-[#222]">
              <div 
                className="bg-gradient-to-r from-pink-500 to-emerald-400 h-full rounded-full transition-all duration-500"
                style={{ width: `${settlementPercentage}%` }}
              ></div>
            </div>
            <span className="text-[10px] text-slate-400 dark:text-slate-500 font-semibold uppercase">
              {pendingDebts.length} pendientes | {paidDebts.length} pagadas
            </span>
          </div>
        </div>

        {/* Tab switcher */}
        <div className="flex justify-between items-center border-b border-slate-200 dark:border-[#222] pb-1">
          <div className="flex gap-4">
            <button
              onClick={() => setActiveTab("pending")}
              className={`pb-3 font-extrabold text-sm relative transition-all duration-300 cursor-pointer ${
                activeTab === "pending"
                  ? "text-pink-500 dark:text-[#FFB7C5]"
                  : "text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              }`}
            >
              Pendientes
              {activeTab === "pending" && (
                <span className="absolute bottom-0 left-0 w-full h-0.5 bg-pink-500 dark:bg-[#FFB7C5] rounded-full"></span>
              )}
            </button>
            <button
              onClick={() => setActiveTab("paid")}
              className={`pb-3 font-extrabold text-sm relative transition-all duration-300 cursor-pointer ${
                activeTab === "paid"
                  ? "text-emerald-500 dark:text-emerald-400"
                  : "text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              }`}
            >
              Saldadas
              {activeTab === "paid" && (
                <span className="absolute bottom-0 left-0 w-full h-0.5 bg-emerald-500 dark:bg-emerald-400 rounded-full"></span>
              )}
            </button>
          </div>
          <span className="text-xs font-bold text-slate-400">
            {activeTab === "pending" ? pendingDebts.length : paidDebts.length} registros
          </span>
        </div>

        {/* List Section */}
        {loading ? (
          <div className="flex flex-col gap-4" aria-busy="true">
            <CardSkeleton rows={2} />
            <CardSkeleton rows={2} />
          </div>
        ) : (
          <div>
            {(activeTab === "pending" ? groupedPendingDebts : groupedPaidDebts).length === 0 ? (
              <div className="text-center py-24 bg-white dark:bg-[#111] rounded-[2rem] border border-slate-200 dark:border-[#222] border-dashed">
                <span className="text-4xl block mb-3">🌸</span>
                <p className="text-slate-400 dark:text-slate-500 text-sm font-semibold">
                  {activeTab === "pending" 
                    ? "¡Felicidades! No tienes deudas pendientes."
                    : "No hay registros de deudas saldadas."}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {(activeTab === "pending" ? groupedPendingDebts : groupedPaidDebts).map((group) => {
                  
                  return (
                    <div 
                      key={group.creditor}
                      className={`bg-white dark:bg-[#111] rounded-3xl border p-6 flex flex-col gap-6 transition-all duration-300 shadow-[0_4px_18px_rgba(0,0,0,0.01)] hover:shadow-[0_8px_25px_rgba(0,0,0,0.03)] border-slate-200 dark:border-[#222]`}
                    >
                      {/* Group Header */}
                      <div className="flex justify-between items-center pb-4 border-b border-slate-100 dark:border-[#222]/50">
                        <div className="flex gap-4 items-center">
                          <div className={`p-3 rounded-2xl shrink-0 text-xl flex items-center justify-center h-12 w-12 ${
                            activeTab === "paid" 
                              ? "bg-emerald-100 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" 
                              : "bg-pink-100 dark:bg-pink-500/10 text-pink-500 dark:text-[#FFB7C5]"
                          }`}>
                            <UserIcon />
                          </div>
                          <h3 className="font-extrabold text-xl text-slate-900 dark:text-white leading-tight">
                            {group.creditor}
                          </h3>
                        </div>
                        <div className="text-right">
                          <span className="text-xs text-slate-400 font-bold uppercase tracking-wider block mb-1">
                            Total {activeTab === "pending" ? "Pendiente" : "Liquidado"}
                          </span>
                          <p className="text-xl font-extrabold text-slate-950 dark:text-white tracking-tight">
                            {formatCurrency(group.totalARS)}
                          </p>
                        </div>
                      </div>

                      {/* Individual Debts */}
                      <div className="flex flex-col gap-4">
                        {group.debts.map(debt => {
                          return (
                            <div key={debt.id} className="flex flex-col gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-[#161616] border border-slate-100 dark:border-[#222]/50">
                              <div className="flex justify-between items-start gap-4">
                                <div>
                                  {debt.description ? (
                                    <p className="text-sm text-slate-700 dark:text-slate-300 font-semibold leading-normal">
                                      {debt.description}
                                    </p>
                                  ) : (
                                    <p className="text-sm text-slate-400 dark:text-slate-500 italic leading-normal">
                                      Sin descripción
                                    </p>
                                  )}
                                  
                                  {/* Date Indicators */}
                                  {debt.due_date && (
                                    <div className="flex items-center gap-1.5 mt-1">
                                      <CalendarIcon className="text-slate-400 text-[10px] shrink-0" />
                                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                                        Fecha: {debt.due_date}
                                      </span>
                                    </div>
                                  )}
                                  {debt.deadline && (
                                    <div className="flex items-center gap-1.5">
                                      <CalendarIcon className="text-slate-400 text-[10px] shrink-0" />
                                      <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                                        Vence: {debt.deadline}
                                      </span>
                                    </div>
                                  )}
                                </div>

                                {/* Amount */}
                                <div className="text-right shrink-0">
                                  <p className="text-sm font-extrabold text-slate-950 dark:text-white tracking-tight">
                                    {new Intl.NumberFormat(debt.currency === "ARS" ? "es-AR" : "en-US", {
                                      style: "currency",
                                      currency: debt.currency,
                                      minimumFractionDigits: debt.currency === "ARS" ? 0 : 2
                                    }).format(debt.amount)}
                                  </p>
                                  {/* Equivalent converted amount if global currency is different */}
                                  {currency !== debt.currency && (
                                    <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 mt-0.5 uppercase">
                                      ≈ {formatCurrency(debt.amountARS)}
                                    </p>
                                  )}
                                </div>
                              </div>

                              {/* Comentario */}
                              {debt.notes && (
                                <p className="text-[12px] text-slate-600 dark:text-slate-300 bg-amber-50/70 dark:bg-amber-500/5 border border-amber-100 dark:border-amber-500/10 rounded-xl px-3 py-2 whitespace-pre-line break-words">
                                  💬 {debt.notes}
                                </p>
                              )}

                              {/* Cuotas */}
                              {debt.n > 0 && (
                                <div className="flex flex-col gap-1.5">
                                  <div className="flex justify-between items-center gap-2 text-[11px] font-semibold">
                                    <span className="text-slate-500 dark:text-slate-400">
                                      {debt.paidCount} de {debt.n} cuotas pagadas · {formatDebt(debt.installmentAmount, debt.currency)} c/u
                                    </span>
                                    {debt.paidCount > 0 && (
                                      <button onClick={() => handleUndoInstallment(debt)}
                                        className="shrink-0 font-bold text-slate-400 hover:text-red-500 cursor-pointer">
                                        ↩ Deshacer cuota {debt.paidCount}
                                      </button>
                                    )}
                                  </div>
                                  <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-[#2b2b2b] overflow-hidden">
                                    <div className="h-full rounded-full bg-emerald-400 transition-all duration-500" style={{ width: `${(debt.paidCount / debt.n) * 100}%` }} />
                                  </div>
                                </div>
                              )}

                              {/* Pagos registrados */}
                              {(debt.status === "pending" || (debt.payments || []).length > 0) && (() => {
                                const payments = [...(debt.payments || [])].sort((a, b) => b.date.localeCompare(a.date) || (b.installment || 0) - (a.installment || 0));
                                const paidPct = debt.amount > 0 ? Math.min(100, (debt.paidTotal / debt.amount) * 100) : 0;
                                const nextInstallment = debt.paidCount < debt.n ? debt.paidCount + 1 : null;
                                const typed = parseFloat(payAmount);
                                const preview = nextInstallment && typed > 0 ? paymentDiff(typed, debt.installmentAmount, debt.currency) : null;
                                return (
                                  <div className="flex flex-col gap-2">
                                    {debt.paidTotal > 0 && (
                                      <div className="flex justify-between items-center text-[11px] font-semibold">
                                        <span className="text-emerald-600 dark:text-emerald-400">Pagaste {formatDebt(debt.paidTotal, debt.currency)}</span>
                                        {debt.status === "pending" && <span className="text-slate-400">Quedan {formatDebt(debt.remaining, debt.currency)}</span>}
                                      </div>
                                    )}
                                    {debt.n === 0 && debt.paidTotal > 0 && (
                                      <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-[#2b2b2b] overflow-hidden">
                                        <div className="h-full rounded-full bg-emerald-400 transition-all duration-500" style={{ width: `${paidPct}%` }} />
                                      </div>
                                    )}
                                    {payments.length > 0 && (
                                      <ul className="flex flex-col gap-1.5">
                                        {payments.map(p => {
                                          const diff = p.installment && p.expected ? paymentDiff(p.amount, p.expected, debt.currency) : null;
                                          return (
                                            <li key={p.id} className="flex justify-between items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                              <span>
                                                {p.installment ? <span className="font-bold">Cuota {p.installment} · </span> : debt.n > 0 ? "Pago suelto · " : ""}
                                                {new Date(p.date + "T12:00:00").toLocaleDateString("es-AR", { day: "numeric", month: "short", year: "numeric" })}
                                                {diff && <span className={`block font-semibold ${diff.cls}`}>{diff.text}</span>}
                                              </span>
                                              <span className="flex items-center gap-2 shrink-0">
                                                <span className="font-bold text-slate-700 dark:text-slate-200">{formatDebt(p.amount, debt.currency)}</span>
                                                <button onClick={() => handleDeletePayment(debt, p)} title="Borrar pago" aria-label="Borrar pago" className="px-1 text-slate-400 hover:text-red-500 cursor-pointer">✕</button>
                                              </span>
                                            </li>
                                          );
                                        })}
                                      </ul>
                                    )}
                                    {debt.status === "pending" && (payingDebt === debt.id ? (
                                      <div className="flex flex-col gap-1.5">
                                        <div className="flex items-center gap-2">
                                          <input type="number" min={0} step="any" inputMode="decimal" autoFocus value={payAmount}
                                            onChange={e => setPayAmount(e.target.value)}
                                            onKeyDown={e => { if (e.key === "Enter") handleAddPayment(debt); if (e.key === "Escape") setPayingDebt(null); }}
                                            placeholder={`Monto (${debt.currency})`} aria-label="Monto pagado"
                                            className="flex-1 min-w-0 px-3 py-2 bg-white dark:bg-[#111] border border-slate-200 dark:border-[#222] rounded-xl text-sm font-bold text-right outline-none focus:border-pink-400 dark:focus:border-[#FFB7C5]" />
                                          <button onClick={() => handleAddPayment(debt)} disabled={savingPayment}
                                            className="px-3 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold hover:opacity-90 disabled:opacity-50 cursor-pointer">Guardar</button>
                                          <button onClick={() => setPayingDebt(null)} title="Cancelar" aria-label="Cancelar"
                                            className="px-2 py-2 rounded-xl text-slate-400 hover:text-slate-600 text-xs cursor-pointer">✕</button>
                                        </div>
                                        {preview && <span className={`text-[11px] font-semibold ${preview.cls}`}>{preview.text}</span>}
                                      </div>
                                    ) : (
                                      <button onClick={() => startPayment(debt)}
                                        className="self-start text-[11px] font-bold text-pink-500 dark:text-[#FFB7C5] hover:underline cursor-pointer">
                                        {nextInstallment ? `+ Registrar pago de la cuota ${nextInstallment}` : "+ Registrar pago"}
                                      </button>
                                    ))}
                                  </div>
                                );
                              })()}

                              {/* Card Actions */}
                              <div className="flex justify-between items-center border-t border-slate-200 dark:border-[#2b2b2b] pt-3 mt-1">
                                <div className="flex gap-2">
                                  <button
                                    onClick={() => handleOpenEditForm(debt)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-pink-500 hover:bg-pink-50 dark:hover:bg-pink-500/10 dark:hover:text-[#FFB7C5] transition-all cursor-pointer"
                                    title="Editar Deuda"
                                  >
                                    <EditIcon size={14} />
                                  </button>
                                  <button
                                    onClick={() => handleDelete(debt.id)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 transition-all cursor-pointer"
                                    title="Eliminar Deuda"
                                  >
                                    <TrashIcon size={14} />
                                  </button>
                                </div>

                                {/* Complete / Undo payment */}
                                <button
                                  onClick={() => handleToggleStatus(debt)}
                                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold text-[10px] transition-all cursor-pointer border ${
                                    debt.status === "paid"
                                      ? "bg-slate-100 dark:bg-[#222] border-slate-200 dark:border-[#333] text-slate-500 hover:text-pink-500"
                                      : "bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/20 border-emerald-200/40 dark:border-emerald-900/40 text-emerald-600 dark:text-emerald-400"
                                  }`}
                                >
                                  {debt.status === "paid" ? (
                                    <>
                                      <ClockIcon size={12} />
                                      <span>Pendiente</span>
                                    </>
                                  ) : (
                                    <>
                                      <CheckIcon size={12} />
                                      <span>Pagada</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

      </div>

      {/* Add / Edit Debt Popup Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/80 backdrop-blur-sm flex justify-center items-center p-4" onMouseDown={e => { if (e.target === e.currentTarget) setIsFormOpen(false); }}>
          <div className="bg-white dark:bg-[#111] rounded-[2.5rem] border border-slate-200 dark:border-[#222] max-w-md w-full p-8 shadow-2xl flex flex-col gap-6 max-h-[90vh] overflow-y-auto animate-in scale-in duration-300">
            
            <div className="flex justify-between items-center">
              <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                {editingDebt ? "Editar Registro" : "Registrar Deuda"}
              </h2>
              <button 
                onClick={() => setIsFormOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300 transition-colors p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-[#1a1a1a] cursor-pointer"
              >
                <XIcon className="text-xl" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-5">
              
              {/* Creditor */}
              <div className="flex flex-col gap-2">
                <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">¿A quién le debes?</label>
                <div className="relative">
                  <UserIcon className="absolute left-4 top-3.5 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={creditor}
                    onChange={(e) => setCreditor(e.target.value)}
                    placeholder="Ej. Juan, Banco Galicia, etc."
                    className="w-full pl-11 pr-4 py-3 bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-[#222] rounded-2xl text-sm font-semibold outline-none focus:border-pink-400 dark:focus:border-[#FFB7C5] transition-colors"
                  />
                </div>
              </div>

              {/* Amount and Currency */}
              <div className="grid grid-cols-2 gap-4">
                <div className="flex flex-col gap-2">
                  <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Monto</label>
                  <input
                    type="number"
                    required
                    step="any"
                    min="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-4 py-3 bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-[#222] rounded-2xl text-sm font-bold outline-none focus:border-pink-400 dark:focus:border-[#FFB7C5] transition-colors text-right"
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Moneda</label>
                  <div className="relative" ref={currencyDropdownRef}>
                    <div 
                      onClick={() => setIsCurrencyDropdownOpen(!isCurrencyDropdownOpen)}
                      className={`w-full px-4 py-3 bg-slate-50 dark:bg-[#161616] border ${isCurrencyDropdownOpen ? 'border-pink-400 dark:border-[#FFB7C5] ring-1 ring-pink-400 dark:ring-[#FFB7C5]' : 'border-slate-200 dark:border-[#222]'} rounded-2xl text-sm font-bold outline-none cursor-pointer flex justify-between items-center transition-all`}
                    >
                      <span>
                        {debtCurrency === "ARS" ? "ARS ($)" : debtCurrency === "USD" ? "USD (U$D)" : "EUR (€)"}
                      </span>
                      <svg className={`fill-current h-4 w-4 text-slate-500 transition-transform duration-300 ${isCurrencyDropdownOpen ? 'rotate-180' : ''}`} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/></svg>
                    </div>
                    
                    {isCurrencyDropdownOpen && (
                      <div className="absolute z-50 w-full mt-2 bg-white dark:bg-[#161616] border border-slate-200 dark:border-[#222] rounded-2xl shadow-xl overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">
                        <div className="p-1">
                          {[
                            { value: "ARS", label: "ARS ($)" },
                            { value: "USD", label: "USD (U$D)" },
                            { value: "EUR", label: "EUR (€)" }
                          ].map((option) => (
                            <div 
                              key={option.value} 
                              onClick={() => {
                                setDebtCurrency(option.value);
                                setIsCurrencyDropdownOpen(false);
                              }}
                              className={`px-4 py-3 cursor-pointer rounded-xl font-bold text-sm transition-colors ${debtCurrency === option.value ? 'bg-pink-50 dark:bg-[#FFB7C5]/10 text-pink-600 dark:text-[#FFB7C5]' : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#222]/40'}`}
                            >
                              {option.label}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Description */}
              <div className="flex flex-col gap-2">
                <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Detalles / Descripción</label>
                <div className="relative">
                  <DocIcon className="absolute left-4 top-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Ej. Cuota 3 de préstamo de coche"
                    className="w-full pl-11 pr-4 py-3 bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-[#222] rounded-2xl text-sm font-semibold outline-none focus:border-pink-400 dark:focus:border-[#FFB7C5] transition-colors"
                  />
                </div>
              </div>

              {/* Due Date */}
              <div className="flex flex-col gap-2">
                <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Fecha de la Deuda (Opcional)</label>
                <div className="relative">
                  <CalendarIcon className="absolute left-4 top-3.5 text-slate-400" />
                  <input
                    type="date"
                    value={debtDate}
                    onChange={(e) => setDebtDate(e.target.value)}
                    className="w-full pl-11 pr-4 py-3 bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-[#222] rounded-2xl text-sm font-semibold outline-none focus:border-pink-400 dark:focus:border-[#FFB7C5] transition-colors cursor-pointer"
                  />
                </div>
              </div>

              {/* Cuotas */}
              <div className="flex flex-col gap-2">
                <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">¿En cuotas? (opcional)</label>
                <div className="grid grid-cols-2 gap-3">
                  <input type="number" min={1} max={120} step={1} inputMode="numeric" value={debtInstallments}
                    onChange={(e) => setDebtInstallments(e.target.value)} placeholder="Cantidad de cuotas"
                    className="w-full px-4 py-3 bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-[#222] rounded-2xl text-sm font-semibold outline-none focus:border-pink-400 dark:focus:border-[#FFB7C5] transition-colors text-right" />
                  <input type="number" min={0} max={parseInt(debtInstallments) || 0} step={1} inputMode="numeric" value={debtInstPaid}
                    onChange={(e) => setDebtInstPaid(e.target.value)} placeholder="Ya pagadas" disabled={(parseInt(debtInstallments) || 0) <= 1}
                    className="w-full px-4 py-3 bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-[#222] rounded-2xl text-sm font-semibold outline-none focus:border-pink-400 dark:focus:border-[#FFB7C5] transition-colors text-right disabled:opacity-40" />
                </div>
                {(() => {
                  const n = parseInt(debtInstallments) || 0;
                  const total = parseFloat(amount) || 0;
                  if (n <= 1 || total <= 0) return <span className="text-[11px] text-slate-400">Vacío = pago único. Ej: 12 si la pagas en 12 cuotas.</span>;
                  const paid = Math.min(parseInt(debtInstPaid) || 0, n);
                  const fmt = (v: number) => new Intl.NumberFormat(debtCurrency === "ARS" ? "es-AR" : "en-US", { style: "currency", currency: debtCurrency, minimumFractionDigits: debtCurrency === "ARS" ? 0 : 2, maximumFractionDigits: 2 }).format(v);
                  return (
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#161616] rounded-xl px-3 py-2">
                      {n} cuotas de {fmt(total / n)} por mes{paid > 0 ? ` · te quedan ${n - paid} (${fmt((total / n) * (n - paid))})` : ""}
                    </span>
                  );
                })()}
              </div>

              {/* Comentario */}
              <div className="flex flex-col gap-2">
                <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Comentario (opcional)</label>
                <textarea value={debtNotes} onChange={(e) => setDebtNotes(e.target.value)} rows={3} maxLength={1000}
                  placeholder="Ej: Se paga en la oficina de calle San Martín, pedir comprobante."
                  className="w-full px-4 py-3 bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-[#222] rounded-2xl text-sm font-medium outline-none focus:border-pink-400 dark:focus:border-[#FFB7C5] transition-colors resize-none" />
                {debtNotes.length > 800 && <span className="text-[11px] text-slate-400 text-right">{debtNotes.length}/1000</span>}
              </div>

              {/* Deadline */}
              <div className="flex flex-col gap-2">
                <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Fecha de vencimiento (Opcional)</label>
                <div className="relative">
                  <CalendarIcon className="absolute left-4 top-3.5 text-slate-400" />
                  <input
                    type="date"
                    value={debtDeadline}
                    min={debtDate || undefined}
                    onChange={(e) => setDebtDeadline(e.target.value)}
                    className="w-full pl-11 pr-4 py-3 bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-[#222] rounded-2xl text-sm font-semibold outline-none focus:border-pink-400 dark:focus:border-[#FFB7C5] transition-colors cursor-pointer"
                  />
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[11px] text-slate-400">Déjalo vacío si la deuda no tiene plazo.</span>
                  {debtDeadline && (
                    <button type="button" onClick={() => setDebtDeadline("")}
                      className="text-[11px] font-bold text-pink-500 dark:text-[#FFB7C5] hover:underline cursor-pointer">
                      Sin plazo
                    </button>
                  )}
                </div>
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full mt-2 bg-gradient-to-r from-pink-500 to-rose-500 dark:from-[#FFB7C5] dark:to-[#ffa0b3] text-white dark:text-black font-extrabold py-3.5 rounded-2xl hover:opacity-90 transition-all shadow-[0_4px_15px_rgba(244,63,94,0.2)] hover:scale-[1.01] duration-300 disabled:opacity-50 cursor-pointer text-sm"
              >
                {isSubmitting ? "Guardando..." : editingDebt ? "Guardar Cambios" : "Agregar Registro"}
              </button>

            </form>
          </div>
        </div>
      )}

    </div>
  );
}
