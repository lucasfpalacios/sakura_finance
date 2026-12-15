"use client";

import React, { useState, useEffect, useRef } from "react";
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid } from "recharts";
import { useCurrency } from "./context/CurrencyContext";
import { useNotifications } from "./context/NotificationContext";
import { useTheme } from "next-themes";
import { FiEdit2, FiTrash2, FiX } from "react-icons/fi";
import { apiFetch } from "../src/lib/api";
import { Statement, monthCardsARS, statementARS, formatMoney } from "../src/lib/cards";
import { toARS as investmentToARS } from "../src/lib/investments";
import Link from "next/link";
import { Skeleton, CardSkeleton } from "../src/components/Skeleton";

const getEmoji = (text: string) => {
  const lower = text.toLowerCase();
  if (lower.includes("comida") || lower.includes("cena") || lower.includes("super") || lower.includes("mc") || lower.includes("arroz")) return "🍔";
  if (lower.includes("transporte") || lower.includes("bus") || lower.includes("taxi") || lower.includes("colectivo")) return "🚌";
  if (lower.includes("servicios") || lower.includes("luz") || lower.includes("internet")) return "⚡";
  if (lower.includes("salida") || lower.includes("cine") || lower.includes("joda")) return "🍿";
  if (lower.includes("ropa") || lower.includes("zapatillas") || lower.includes("buzo")) return "👟";
  if (lower.includes("farmacia") || lower.includes("medicamento")) return "💊";
  return "💸";
};

// Paleta categórica de 8 colores (validada para daltonismo en ambos temas, en este orden).
// Cada categoría toma un color fijo según su lugar, así no se repiten ni cambian de mes a mes.
const SERIES_LIGHT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const SERIES_DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
const OTHER_LIGHT = "#94a3b8";
const OTHER_DARK = "#64748b";
const CARDS_SLICE = "💳 Tarjetas";

const DEFAULT_KEYWORDS = [
  "cafe", "café", "kiosco", "uber", "cabify", "didi", "caramelo", "snack", 
  "netflix", "spotify", "starbucks", "helado", "gaseosa", "coca", "pepsi", 
  "alfajor", "panaderia", "factura", "burger", "mc", "fast food", "vending"
];

export default function Home() {
  const { formatCurrency, rates } = useCurrency();
  const { refreshNotifications } = useNotifications();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const [wallet, setWallet] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  
  // Year navigation and comparative view state for Balance History
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [chartView, setChartView] = useState<"balance" | "details" | "investments" | "debts" | "hormiga" | "cards">("balance");
  const [investments, setInvestments] = useState<any[]>([]);
  const [debts, setDebts] = useState<any[]>([]);
  const [cardStatements, setCardStatements] = useState<Statement[]>([]);
  const [cardNames, setCardNames] = useState<Record<string, string>>({});

  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  
  const [currentMonth, setCurrentMonth] = useState(new Date().toISOString().slice(0, 7));
  const [transactionDate, setTransactionDate] = useState(new Date().toISOString().slice(0, 10));

  // Tabs and Global Data
  const [activeTab, setActiveTab] = useState<"expense" | "income">("expense");

  // Al cambiar de pestaña, limpiar la categoría para que el usuario elija una del tipo correcto
  // (si no, un ingreso podía guardarse en una categoría de gasto)
  const switchTab = (tab: "expense" | "income") => {
    setActiveTab(tab);
    setCategoryName("");
  };
  const [globalWallet, setGlobalWallet] = useState<any>(null);

  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [newCatType, setNewCatType] = useState<"expense" | "income">("expense");

  // Custom Dropdown States
  const [isCatDropdownOpen, setIsCatDropdownOpen] = useState(false);
  const [isTypeDropdownOpen, setIsTypeDropdownOpen] = useState(false);
  const catDropdownRef = useRef<HTMLDivElement>(null);
  const typeDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (catDropdownRef.current && !catDropdownRef.current.contains(event.target as Node)) {
        setIsCatDropdownOpen(false);
      }
      if (typeDropdownRef.current && !typeDropdownRef.current.contains(event.target as Node)) {
        setIsTypeDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Edit Modal State
  const [editingTransaction, setEditingTransaction] = useState<any>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editCatType, setEditCatType] = useState<"expense" | "income">("expense");
  
  // Success and Delete Modal State
  const [successMessage, setSuccessMessage] = useState("");
  const [transactionToDelete, setTransactionToDelete] = useState<string | null>(null);

  const API_BASE = process.env.NEXT_PUBLIC_API_URL;

  // Reporte del mes elegido
  const fetchMonth = async (month: string) => {
    const res = await apiFetch(`${API_BASE}/api/report?month=${month}`);
    if (res.ok) setWallet(await res.json());
  };

  // Reportes (mes + histórico): lo único que cambia al cargar/editar/borrar movimientos
  const fetchWallet = async () => {
    const [res, globalRes] = await Promise.all([
      apiFetch(`${API_BASE}/api/report?month=${currentMonth}`),
      apiFetch(`${API_BASE}/api/report`),
    ]);
    if (res.ok) setWallet(await res.json());
    if (globalRes.ok) setGlobalWallet(await globalRes.json());
  };

  // Inversiones, deudas y tarjetas: se cargan una vez al entrar
  const fetchExtras = async () => {
    const [invRes, debtsRes, cardsRes] = await Promise.all([
      apiFetch(`${API_BASE}/api/investments`),
      apiFetch(`${API_BASE}/api/debts`),
      apiFetch(`${API_BASE}/api/cards`),
    ]);
    if (invRes.ok) setInvestments((await invRes.json()).investments || []);
    if (debtsRes.ok) setDebts(await debtsRes.json());
    // Tarjetas: la cuota de cada resumen suma como gasto del mes en que cierra
    if (cardsRes.ok) {
      const cardsData = await cardsRes.json();
      setCardStatements(cardsData.statements || []);
      setCardNames(Object.fromEntries((cardsData.cards || []).map((c: any) => [c.id, c.name])));
    }
  };

  // Carga inicial: todo en paralelo (antes eran 5 pedidos uno detrás de otro)
  const fetchData = async () => {
    try {
      await Promise.all([fetchWallet(), fetchExtras()]);
    } catch (err) {
      console.error("Error al cargar datos:", err);
    } finally {
      setLoading(false);
    }
  };

  // Después de cargar/editar/borrar un movimiento
  const refreshWallet = async () => {
    try {
      await fetchWallet();
      refreshNotifications();
    } catch (err) {
      console.error("Error al actualizar:", err);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch(`${process.env.NEXT_PUBLIC_API_URL}/api/category`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newCatName, type: newCatType }),
      });
      if (res.ok) {
        setIsCategoryModalOpen(false);
        setNewCatName("");
        setCategoryName(newCatName);
        await refreshWallet();
      } else {
        const errData = await res.json();
        alert(errData.detail);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Al entrar se carga todo; al cambiar de mes, solo el reporte de ese mes
  const firstLoad = useRef(true);
  useEffect(() => {
    if (firstLoad.current) {
      firstLoad.current = false;
      fetchData();
    } else {
      fetchMonth(currentMonth).catch(err => console.error("Error al cargar el mes:", err));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMonth]);

  const handlePrevMonth = () => {
    const date = new Date(currentMonth + "-01T12:00:00");
    date.setMonth(date.getMonth() - 1);
    setCurrentMonth(date.toISOString().slice(0, 7));
    setSelectedYear(date.getFullYear()); // el gráfico anual sigue al mes elegido
  };

  const handleNextMonth = () => {
    const date = new Date(currentMonth + "-01T12:00:00");
    date.setMonth(date.getMonth() + 1);
    setCurrentMonth(date.toISOString().slice(0, 7));
    setSelectedYear(date.getFullYear()); // el gráfico anual sigue al mes elegido
  };

  const formatMonthYear = (yyyyMM: string) => {
    const [year, month] = yyyyMM.split('-');
    const date = new Date(parseInt(year), parseInt(month) - 1, 15);
    return new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' }).format(date);
  };

  // Smart Auto-categorization
  useEffect(() => {
    if (!description) return;
    const lowerDesc = description.toLowerCase();
    // Solo categorías del tipo de la pestaña activa (un ingreso no debe caer en una categoría de gasto)
    const existingCategories = wallet?.subcategories
      ?.filter((c: any) => c.type === activeTab)
      .map((c: any) => c.name) || [];
    
    const keywordMap: Record<string, string[]> = {
      'Comida': ['mcdonalds', 'pizza', 'burger', 'comida', 'cena', 'almuerzo', 'super', 'mc', 'arroz', 'carne', 'kiosco'],
      'Transporte': ['uber', 'taxi', 'bus', 'colectivo', 'tren', 'subte', 'transporte', 'nafta', 'estacionamiento'],
      'Servicios': ['luz', 'agua', 'internet', 'gas', 'telefono', 'servicios', 'expensas', 'alquiler'],
      'Salidas': ['cine', 'joda', 'bar', 'salida', 'boliche', 'cerveza', 'tragos', 'teatro'],
      'Ropa': ['ropa', 'zapatillas', 'buzo', 'remera', 'pantalon', 'zapatos', 'campera'],
      'Salud': ['farmacia', 'medicamento', 'medico', 'salud', 'pastillas', 'obra social']
    };

    let matchedCategory = "";
    for (const [cat, keywords] of Object.entries(keywordMap)) {
      if (keywords.some(kw => lowerDesc.includes(kw))) {
        matchedCategory = cat;
        break;
      }
    }

    if (matchedCategory) {
      const exists = existingCategories.find((c: string) => c.toLowerCase() === matchedCategory.toLowerCase());
      if (exists) {
         setCategoryName(exists);
      }
    }
  }, [description, wallet, activeTab]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || !description || !categoryName) return;

    setIsSubmitting(true);
    try {
      const res = await apiFetch(`${process.env.NEXT_PUBLIC_API_URL}/api/transaction`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: parseFloat(amount),
          description: description,
          category_name: categoryName,
          date: transactionDate
        }),
      });

      if (res.ok) {
        setAmount("");
        setDescription("");
        setCategoryName("");
        await refreshWallet();
        setSuccessMessage(`¡${activeTab === 'expense' ? 'Gasto' : 'Ingreso'} creado con éxito!`);
      } else {
        const errorData = await res.json();
        alert(`Error: ${errorData.detail}`);
      }
    } catch (err) {
      console.error("Error enviando transacción:", err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!transactionToDelete) return;
    try {
      const res = await apiFetch(`${process.env.NEXT_PUBLIC_API_URL}/api/transaction/${transactionToDelete}`, { method: "DELETE" });
      if (res.ok) {
        setTransactionToDelete(null);
        await refreshWallet();
        setSuccessMessage("Registro eliminado con éxito.");
      }
    } catch (err) {
      console.error(err);
    }
  };

  const openEditModal = (t: any, cat: any) => {
    setEditingTransaction(t);
    setEditAmount(t.amount.toString());
    setEditDesc(t.description);
    setEditDate(t.date);
    setEditCategory(cat.name);
    setEditCatType(cat.type === "income" ? "income" : "expense");
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTransaction) return;
    
    try {
      const res = await apiFetch(`${process.env.NEXT_PUBLIC_API_URL}/api/transaction/${editingTransaction.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: parseFloat(editAmount),
          description: editDesc,
          date: editDate,
          category_name: editCategory,
        }),
      });

      if (res.ok) {
        setEditingTransaction(null);
        await refreshWallet();
        setSuccessMessage("Registro actualizado correctamente.");
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Cuotas de tarjeta del mes seleccionado (USD convertido a ARS)
  const cardsMonthTotal = monthCardsARS(cardStatements, currentMonth, rates);
  const cardsMonthStatements = cardStatements.filter(st => st.month === currentMonth);

  // Orden fijo de categorías (Tarjetas primero, después en el orden en que se crearon, tengan o no gastos
  // este mes): define el color de cada una, que así no cambia al cambiar de mes.
  const expenseNames: string[] = (globalWallet?.subcategories || wallet?.subcategories || [])
    .filter((c: any) => c.type === "expense").map((c: any) => c.name);
  const colorOrder = [CARDS_SLICE, ...expenseNames];
  const palette = isDark ? SERIES_DARK : SERIES_LIGHT;
  const otherColor = isDark ? OTHER_DARK : OTHER_LIGHT;
  const getCategoryColor = (name: string) => {
    const slot = colorOrder.indexOf(name);
    return slot >= 0 && slot < palette.length ? palette[slot] : otherColor;
  };

  const rawSlices: { name: string; value: number }[] = [
    ...(cardsMonthTotal > 0 ? [{ name: CARDS_SLICE, value: cardsMonthTotal }] : []),
    ...(wallet?.subcategories || []).filter((c: any) => c.type === "expense").map((cat: any) => ({
      name: cat.name,
      value: cat.transactions?.reduce((sum: number, t: any) => sum + t.amount, 0) || 0,
    })),
  ].filter(s => s.value > 0);
  const totalGlobal = rawSlices.reduce((sum, s) => sum + s.value, 0);

  // Más de 8 categorías: las que no tienen color propio se agrupan en "Otras" (los colores no se repiten)
  const withColor = rawSlices.filter(s => getCategoryColor(s.name) !== otherColor);
  const withoutColor = rawSlices.filter(s => getCategoryColor(s.name) === otherColor);
  // El aro va en el orden fijo (colores vecinos validados); la leyenda, de mayor a menor
  const chartData = [
    ...withColor.sort((a, b) => colorOrder.indexOf(a.name) - colorOrder.indexOf(b.name)),
    ...(withoutColor.length ? [{ name: withoutColor.length === 1 ? withoutColor[0].name : "Otras", value: withoutColor.reduce((s, x) => s + x.value, 0) }] : []),
  ].map(s => ({ ...s, color: getCategoryColor(s.name), pct: totalGlobal > 0 ? (s.value / totalGlobal) * 100 : 0 }));
  const chartLegend = [...chartData].sort((a, b) => b.value - a.value);

  // Ingresos del mes seleccionado (mismo criterio que totalGlobal para gastos)
  const totalIncomeMonth = wallet?.subcategories?.filter((c: any) => c.type === "income")
    .reduce((sum: number, cat: any) => sum + (cat.transactions?.reduce((s: number, t: any) => s + t.amount, 0) || 0), 0) || 0;
  const balanceMonth = totalIncomeMonth - totalGlobal;

  // Area Chart Data Computation
  const getMonthlyData = () => {
    const monthsMap: Record<string, { income: number; expense: number; investments: number; debts: number; hormiga: number; cards: number }> = {};
    
    // Initialize all 12 months of selectedYear with 0
    for (let m = 1; m <= 12; m++) {
      const monthStr = `${selectedYear}-${String(m).padStart(2, '0')}`;
      monthsMap[monthStr] = { income: 0, expense: 0, investments: 0, debts: 0, hormiga: 0, cards: 0 };
    }
    
    // Read Gastos Hormiga configuration from localStorage
    const savedMax = typeof window !== "undefined" ? localStorage.getItem("hormiga_max_amount_ars") : null;
    const savedKeywords = typeof window !== "undefined" ? localStorage.getItem("hormiga_keywords") : null;
    const savedExcludes = typeof window !== "undefined" ? localStorage.getItem("hormiga_excluded_ids") : null;
    const savedIncludes = typeof window !== "undefined" ? localStorage.getItem("hormiga_included_ids") : null;

    const maxAmountARS = savedMax ? Number(savedMax) : 8000;
    const keywords: string[] = savedKeywords ? JSON.parse(savedKeywords) : DEFAULT_KEYWORDS;
    const excludedIds: string[] = savedExcludes ? JSON.parse(savedExcludes) : [];
    const includedIds: string[] = savedIncludes ? JSON.parse(savedIncludes) : [];
    
    if (globalWallet) {
      const traverse = (cat: any) => {
        cat.transactions?.forEach((t: any) => {
          const month = t.date.slice(0, 7); // YYYY-MM
          const yr = t.date.slice(0, 4);
          if (yr === String(selectedYear)) {
            if (!monthsMap[month]) {
              monthsMap[month] = { income: 0, expense: 0, investments: 0, debts: 0, hormiga: 0, cards: 0 };
            }
            if (cat.type === "income") {
              monthsMap[month].income += t.amount;
            } else {
              monthsMap[month].expense += t.amount;
              
              // Classify as Gasto Hormiga
              let isHormiga = false;
              if (includedIds.includes(t.id)) {
                isHormiga = true;
              } else if (!excludedIds.includes(t.id)) {
                const desc = (t.description || "").toLowerCase();
                const matchesKeyword = keywords.some((kw) => desc.includes(kw.toLowerCase()));
                const isBelowThreshold = t.amount <= maxAmountARS;
                const catNameLower = (cat.name || "").toLowerCase();
                const isMicroExpenseCategory =
                  catNameLower.includes("comida") ||
                  catNameLower.includes("salidas") ||
                  catNameLower.includes("transporte") ||
                  catNameLower.includes("servicios");

                isHormiga = matchesKeyword || (isBelowThreshold && isMicroExpenseCategory);
              }
              
              if (isHormiga) {
                monthsMap[month].hormiga += t.amount;
              }
            }
          }
        });
        cat.subcategories?.forEach(traverse);
      };
      traverse(globalWallet);
    }

    // Add investments data
    if (Array.isArray(investments)) {
      investments.forEach((inv) => {
        if (inv.date) {
          const month = inv.date.slice(0, 7); // YYYY-MM
          const yr = inv.date.slice(0, 4);
          if (yr === String(selectedYear)) {
            if (!monthsMap[month]) {
              monthsMap[month] = { income: 0, expense: 0, investments: 0, debts: 0, hormiga: 0, cards: 0 };
            }
            monthsMap[month].investments += inv.quantity * investmentToARS(inv.purchase_price, inv.type, rates);
          }
        }
      });
    }

    // Add debts data
    if (Array.isArray(debts)) {
      debts.forEach((debt) => {
        const dateStr = debt.due_date || debt.date || new Date().toISOString().substring(0, 10);
        const month = dateStr.slice(0, 7); // YYYY-MM
        const yr = dateStr.slice(0, 4);
        if (yr === String(selectedYear)) {
          if (!monthsMap[month]) {
            monthsMap[month] = { income: 0, expense: 0, investments: 0, debts: 0, hormiga: 0, cards: 0 };
          }
          // Convert debt to ARS base for chart
          const rate = rates[debt.currency as "ARS" | "USD" | "EUR"] || 1;
          monthsMap[month].debts += debt.amount * rate;
        }
      });
    }
    
    // Tarjetas: cada resumen suma al gasto del mes en que cierra
    cardStatements.forEach(st => {
      if (st.month.startsWith(String(selectedYear)) && monthsMap[st.month]) {
        const value = statementARS(st, rates);
        monthsMap[st.month].expense += value;
        monthsMap[st.month].cards += value;
      }
    });

    return Object.keys(monthsMap).sort().map(month => {
      const date = new Date(month + "-15");
      return {
        name: new Intl.DateTimeFormat('es-AR', { month: 'short' }).format(date).toUpperCase().replace('.', ''),
        Income: monthsMap[month].income,
        Expenses: monthsMap[month].expense,
        Balance: monthsMap[month].income - monthsMap[month].expense,
        Investments: monthsMap[month].investments,
        Debts: monthsMap[month].debts,
        Hormiga: monthsMap[month].hormiga,
        Cards: monthsMap[month].cards
      };
    });
  };

  const chartDataArea = getMonthlyData();
  const currentTotalBalance = chartDataArea.reduce((sum, d) => sum + d.Balance, 0);
  const currentTotalIncome = chartDataArea.reduce((sum, d) => sum + d.Income, 0);
  const currentTotalExpenses = chartDataArea.reduce((sum, d) => sum + d.Expenses, 0);
  const currentTotalInvested = chartDataArea.reduce((sum, d) => sum + d.Investments, 0);
  const currentTotalDebts = chartDataArea.reduce((sum, d) => sum + d.Debts, 0);
  const currentTotalHormiga = chartDataArea.reduce((sum, d) => sum + d.Hormiga, 0);
  const currentTotalCards = chartDataArea.reduce((sum, d) => sum + d.Cards, 0);

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-white/95 dark:bg-[#151515]/95 backdrop-blur-md p-4 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-[0_10px_30px_rgba(0,0,0,0.15)] min-w-[200px] transition-all">
          <p className="text-[10px] font-extrabold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2.5">{label}</p>
          <div className="flex flex-col gap-2">
            {payload.map((item: any, idx: number) => {
              let name = item.name;
              let colorClass = "text-slate-800 dark:text-slate-100";
              let dotColor = "bg-slate-400";
              
              if (item.dataKey === "Balance") {
                name = "Ahorro Neto";
                colorClass = "text-[#066A85] dark:text-[#87CEEB]";
                dotColor = "bg-[#066A85] dark:bg-[#87CEEB]";
              } else if (item.dataKey === "Income") {
                name = "Ingresos";
                colorClass = "text-emerald-600 dark:text-emerald-400";
                dotColor = "bg-emerald-500";
              } else if (item.dataKey === "Expenses") {
                name = "Gastos";
                colorClass = "text-rose-600 dark:text-rose-400";
                dotColor = "bg-rose-500";
              } else if (item.dataKey === "Investments") {
                name = "Inversiones";
                colorClass = "text-purple-600 dark:text-[#A78BFA]";
                dotColor = "bg-[#A78BFA]";
              } else if (item.dataKey === "Debts") {
                name = "Deudas";
                colorClass = "text-amber-600 dark:text-amber-400";
                dotColor = "bg-amber-500";
              } else if (item.dataKey === "Hormiga") {
                name = "Gastos Hormiga";
                colorClass = "text-[#8B4513] dark:text-[#A0522D]";
                dotColor = "bg-[#8B4513]";
              } else if (item.dataKey === "Cards") {
                name = "Tarjetas";
                colorClass = "text-fuchsia-600 dark:text-fuchsia-400";
                dotColor = "bg-fuchsia-500";
              }
              
              return (
                <div key={idx} className="flex items-center justify-between gap-4 text-xs font-semibold">
                  <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                    <span className={`w-2 h-2 rounded-full ${dotColor}`} />
                    <span>{name}:</span>
                  </div>
                  <span className={`font-bold ${colorClass}`}>
                    {formatCurrency(item.value)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      );
    }
    return null;
  };

  const CustomPieTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      return (
        <div className="bg-white/95 dark:bg-[#151515]/95 backdrop-blur-md px-4 py-3 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-[0_10px_30px_rgba(0,0,0,0.15)] min-w-[170px]">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: data.color }} />
            {data.name}
          </div>
          <p className="text-sm font-extrabold text-slate-900 dark:text-white mt-1">{formatCurrency(data.value)}</p>
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{data.pct.toFixed(1)}% del mes</p>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="min-h-screen font-sans overflow-x-hidden">
      <div className="w-full px-4 sm:px-8 lg:px-12 py-4 sm:py-8 max-w-[100vw]">
        <header className="mb-8 sm:mb-12 flex flex-col lg:flex-row lg:justify-between lg:items-end gap-6 border-b border-slate-200 dark:border-[#222] pb-6">
          <div>
            <p className="text-blue-600 dark:text-[#87CEEB] text-lg font-medium">Bienvenido a tu ecosistema financiero</p>
            <div className="mt-4 flex items-center gap-4 bg-white/40 dark:bg-black/20 w-max px-4 py-2 rounded-full border border-slate-200 dark:border-white/5">
              <button onClick={handlePrevMonth} className="text-slate-500 dark:text-slate-400 hover:text-pink-500 dark:hover:text-[#FFB7C5] transition-colors p-1 text-xl">◀</button>
              <span className="font-semibold text-slate-800 dark:text-white capitalize min-w-[140px] text-center tracking-wide">{formatMonthYear(currentMonth)}</span>
              <button onClick={handleNextMonth} className="text-slate-500 dark:text-slate-400 hover:text-pink-500 dark:hover:text-[#FFB7C5] transition-colors p-1 text-xl">▶</button>
            </div>
          </div>
          
          {/* Totales del mes seleccionado */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 w-full lg:w-auto">
            {[
              { label: "Ingresos", value: totalIncomeMonth, emoji: "💵", iconBg: "bg-emerald-100 dark:bg-emerald-500/20", valueCls: "text-emerald-600 dark:text-emerald-400" },
              { label: "Gastado", value: totalGlobal, emoji: "💰", iconBg: "bg-pink-100 dark:bg-pink-500/20", valueCls: "text-slate-900 dark:text-white" },
              {
                label: "Balance", value: balanceMonth, emoji: balanceMonth >= 0 ? "📈" : "📉",
                iconBg: balanceMonth >= 0 ? "bg-sky-100 dark:bg-sky-500/20" : "bg-red-100 dark:bg-red-500/20",
                valueCls: balanceMonth >= 0 ? "text-sky-600 dark:text-[#87CEEB]" : "text-red-500",
              },
            ].map(card => (
              <div key={card.label} className="bg-white/50 dark:bg-white/5 backdrop-blur-xl px-5 py-4 rounded-3xl border border-slate-200/50 dark:border-white/10 shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(255,183,197,0.05)] flex items-center gap-4 transition-all hover:scale-[1.02] duration-300">
                <div className={`${card.iconBg} p-2.5 rounded-2xl shrink-0`}>
                  <span className="text-2xl block">{card.emoji}</span>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-1">{card.label}</p>
                  <p className={`text-2xl font-extrabold whitespace-nowrap ${card.valueCls}`}>
                    {loading ? <Skeleton className="h-7 w-28 mt-1" /> : <>{card.label === "Balance" && card.value > 0 ? "+" : ""}{formatCurrency(card.value)}</>}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </header>

        {loading ? (
          <div className="flex flex-col gap-8 pb-10" aria-busy="true">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              <div className="lg:col-span-2 bg-white dark:bg-[#111] rounded-3xl border border-slate-200 dark:border-[#222] p-6 flex flex-col gap-4">
                <Skeleton className="h-6 w-48" />
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-64 w-full mt-2" />
              </div>
              <div className="bg-white dark:bg-[#111] rounded-3xl border border-slate-200 dark:border-[#222] p-6 flex flex-col items-center gap-4">
                <Skeleton className="h-6 w-32 self-start" />
                <Skeleton className="h-48 w-48 rounded-full mt-4" />
              </div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              <div className="lg:col-span-2 flex flex-col gap-6">
                <CardSkeleton rows={3} />
                <CardSkeleton rows={2} />
              </div>
              <CardSkeleton rows={4} />
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-8 pb-10">

            {/* Top Charts Row */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              <div className="lg:col-span-2 bg-white dark:bg-[#111] p-8 rounded-[2rem] border border-slate-200 dark:border-[#222] shadow-[0_4px_20px_rgb(0,0,0,0.03)] dark:shadow-none flex flex-col justify-between min-h-[450px]">
                <div className="flex flex-col gap-6 mb-8 w-full">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 w-full">
                    <div>
                      <h3 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight animate-fade-in">
                        {chartView === "balance" && "Historial Consolidado"}
                        {chartView === "details" && "Comparativa Anual"}
                        {chartView === "investments" && "Inversión Anual"}
                        {chartView === "debts" && "Historial de Deudas"}
                        {chartView === "hormiga" && "Fugas Hormiga"}
                        {chartView === "cards" && "Tarjetas de Crédito"}
                      </h3>
                      <p className="text-slate-400 dark:text-slate-500 text-xs font-semibold uppercase tracking-wider">
                        {chartView === "balance" && "Ahorro Neto + Activos/Pasivos"}
                        {chartView === "details" && "Ingresos vs Gastos"}
                        {chartView === "investments" && "Fondo de Inversión"}
                        {chartView === "debts" && "Historial de Pasivos"}
                        {chartView === "hormiga" && "Consumo Hormiga"}
                        {chartView === "cards" && "Resúmenes por mes"}
                      </p>
                    </div>

                    {/* Summary Metric Display */}
                    <div className="text-left sm:text-right whitespace-nowrap min-w-max">
                      {chartView === "balance" && (
                        <div>
                          <p className="text-3xl font-extrabold text-[#066A85] dark:text-[#87CEEB] tracking-tight whitespace-nowrap">{formatCurrency(currentTotalBalance)}</p>
                          <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mt-0.5">Ahorro Neto Anual</p>
                        </div>
                      )}
                      {chartView === "details" && (
                        <div className="flex gap-6 justify-start sm:justify-end">
                          <div className="text-left sm:text-right">
                            <p className="text-xl font-bold text-green-500 tracking-tight whitespace-nowrap">{formatCurrency(currentTotalIncome)}</p>
                            <p className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mt-0.5">Total Ingresos</p>
                          </div>
                          <div className="text-left sm:text-right">
                            <p className="text-xl font-bold text-red-500 tracking-tight whitespace-nowrap">{formatCurrency(currentTotalExpenses)}</p>
                            <p className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mt-0.5">Total Gastos</p>
                          </div>
                        </div>
                      )}
                      {chartView === "investments" && (
                        <div>
                          <p className="text-3xl font-extrabold text-purple-500 dark:text-[#A78BFA] tracking-tight whitespace-nowrap">{formatCurrency(currentTotalInvested)}</p>
                          <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mt-0.5">Total Invertido</p>
                        </div>
                      )}
                      {chartView === "debts" && (
                        <div>
                          <p className="text-3xl font-extrabold text-amber-500 dark:text-amber-400 tracking-tight whitespace-nowrap">{formatCurrency(currentTotalDebts)}</p>
                          <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mt-0.5">Deuda Anual</p>
                        </div>
                      )}
                      {chartView === "hormiga" && (
                        <div>
                          <p className="text-3xl font-extrabold text-rose-500 tracking-tight whitespace-nowrap">{formatCurrency(currentTotalHormiga)}</p>
                          <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mt-0.5">Gastos Hormiga Anual</p>
                        </div>
                      )}
                      {chartView === "cards" && (
                        <div>
                          <p className="text-3xl font-extrabold text-fuchsia-500 tracking-tight whitespace-nowrap">{formatCurrency(currentTotalCards)}</p>
                          <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mt-0.5">Tarjetas Anual</p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Switcher & Year Selector Controls Row */}
                  <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 dark:border-white/5 pt-4">
                    {/* View selector tabs */}
                    <div className="flex bg-slate-100 dark:bg-[#1a1a1a] p-1 rounded-xl border border-slate-200 dark:border-[#333] flex-wrap gap-0.5">
                      <button 
                        onClick={() => setChartView("balance")}
                        className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${chartView === "balance" ? 'bg-white dark:bg-[#2a2a2a] text-[#066A85] dark:text-[#87CEEB] shadow-sm' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'}`}
                      >
                        Balance
                      </button>
                      <button 
                        onClick={() => setChartView("details")}
                        className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${chartView === "details" ? 'bg-white dark:bg-[#2a2a2a] text-pink-500 dark:text-[#FFB7C5] shadow-sm' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'}`}
                      >
                        Métricas
                      </button>
                      <button 
                        onClick={() => setChartView("investments")}
                        className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${chartView === "investments" ? 'bg-white dark:bg-[#2a2a2a] text-purple-500 dark:text-[#FFB7C5] shadow-sm' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'}`}
                      >
                        Inversiones
                      </button>
                      <button 
                        onClick={() => setChartView("debts")}
                        className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${chartView === "debts" ? 'bg-white dark:bg-[#2a2a2a] text-amber-500 dark:text-amber-400 shadow-sm' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'}`}
                      >
                        Deudas
                      </button>
                      <button 
                        onClick={() => setChartView("hormiga")}
                        className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${chartView === "hormiga" ? 'bg-white dark:bg-[#2a2a2a] text-rose-500 dark:text-rose-400 shadow-sm' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'}`}
                      >
                        Gastos Hormiga
                      </button>
                      <button 
                        onClick={() => setChartView("cards")}
                        className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${chartView === "cards" ? 'bg-white dark:bg-[#2a2a2a] text-fuchsia-500 dark:text-fuchsia-400 shadow-sm' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'}`}
                      >
                        Tarjetas
                      </button>
                    </div>

                    {/* Year Selector */}
                    <div className="flex items-center gap-2.5 bg-slate-100 dark:bg-[#1a1a1a] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#333]">
                      <button 
                        type="button"
                        onClick={() => setSelectedYear(prev => prev - 1)}
                        className="text-slate-500 hover:text-pink-500 dark:hover:text-[#FFB7C5] transition-colors font-bold text-xs cursor-pointer p-0.5"
                      >
                        ◀
                      </button>
                      <span className="font-extrabold text-xs text-slate-800 dark:text-white min-w-[32px] text-center">
                        {selectedYear}
                      </span>
                      <button 
                        type="button"
                        onClick={() => setSelectedYear(prev => prev + 1)}
                        className="text-slate-500 hover:text-pink-500 dark:hover:text-[#FFB7C5] transition-colors font-bold text-xs cursor-pointer p-0.5"
                      >
                        ▶
                      </button>
                    </div>
                  </div>
                </div>

                <div className="h-[250px] w-full mt-auto">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartDataArea} margin={{ top: 10, right: 0, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="colorBalance" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#066A85" stopOpacity={0.3}/>
                          <stop offset="95%" stopColor="#066A85" stopOpacity={0}/>
                        </linearGradient>
                        <linearGradient id="colorIncome" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#34D399" stopOpacity={0.3}/>
                          <stop offset="95%" stopColor="#34D399" stopOpacity={0}/>
                        </linearGradient>
                        <linearGradient id="colorExpenses" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#F43F5E" stopOpacity={0.3}/>
                          <stop offset="95%" stopColor="#F43F5E" stopOpacity={0}/>
                        </linearGradient>
                        <linearGradient id="colorInvestments" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#A78BFA" stopOpacity={0.3}/>
                          <stop offset="95%" stopColor="#A78BFA" stopOpacity={0}/>
                        </linearGradient>
                        <linearGradient id="colorDebts" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.3}/>
                          <stop offset="95%" stopColor="#F59E0B" stopOpacity={0}/>
                        </linearGradient>
                        <linearGradient id="colorHormiga" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#8B4513" stopOpacity={0.3}/>
                          <stop offset="95%" stopColor="#8B4513" stopOpacity={0}/>
                        </linearGradient>
                        <linearGradient id="colorCards" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#D946EF" stopOpacity={0.3}/>
                          <stop offset="95%" stopColor="#D946EF" stopOpacity={0}/>
                        </linearGradient>
                      </defs>
                      <XAxis dataKey="name" stroke="#64748b" tick={{fill: '#94a3b8', fontSize: 11}} tickLine={false} axisLine={false} dy={10} />
                      <YAxis hide />
                      <Tooltip content={<CustomTooltip />} />
                      {chartView === "balance" && (
                        <>
                          <Area type="monotone" dataKey="Balance" name="Balance" stroke="#066A85" strokeWidth={3} fillOpacity={1} fill="url(#colorBalance)" />
                          <Area type="monotone" dataKey="Income" name="Ingresos" stroke="#34D399" strokeWidth={2} fillOpacity={0.15} fill="url(#colorIncome)" />
                          <Area type="monotone" dataKey="Expenses" name="Gastos" stroke="#F43F5E" strokeWidth={2} fillOpacity={0.15} fill="url(#colorExpenses)" />
                          <Area type="monotone" dataKey="Investments" name="Inversiones" stroke="#A78BFA" strokeWidth={2} fillOpacity={0.15} fill="url(#colorInvestments)" />
                          <Area type="monotone" dataKey="Debts" name="Deudas" stroke="#F59E0B" strokeWidth={2} fillOpacity={0.15} fill="url(#colorDebts)" />
                          <Area type="monotone" dataKey="Hormiga" name="Gastos Hormiga" stroke="#8B4513" strokeWidth={2} fillOpacity={0.15} fill="url(#colorHormiga)" />
                          <Area type="monotone" dataKey="Cards" name="Tarjetas" stroke="#D946EF" strokeWidth={2} fillOpacity={0.15} fill="url(#colorCards)" />
                        </>
                      )}
                      {chartView === "details" && (
                        <>
                          <Area type="monotone" dataKey="Income" name="Ingresos" stroke="#34D399" strokeWidth={2.5} fillOpacity={1} fill="url(#colorIncome)" />
                          <Area type="monotone" dataKey="Expenses" name="Gastos" stroke="#F43F5E" strokeWidth={2.5} fillOpacity={1} fill="url(#colorExpenses)" />
                        </>
                      )}
                      {chartView === "investments" && (
                        <Area type="monotone" dataKey="Investments" name="Inversiones" stroke="#A78BFA" strokeWidth={3} fillOpacity={1} fill="url(#colorInvestments)" />
                      )}
                      {chartView === "debts" && (
                        <Area type="monotone" dataKey="Debts" name="Deudas" stroke="#F59E0B" strokeWidth={3} fillOpacity={1} fill="url(#colorDebts)" />
                      )}
                      {chartView === "hormiga" && (
                        <Area type="monotone" dataKey="Hormiga" name="Gastos Hormiga" stroke="#8B4513" strokeWidth={3} fillOpacity={1} fill="url(#colorHormiga)" />
                      )}
                      {chartView === "cards" && (
                        <Area type="monotone" dataKey="Cards" name="Tarjetas" stroke="#D946EF" strokeWidth={3} fillOpacity={1} fill="url(#colorCards)" />
                      )}
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Expense Breakdown Pie Chart */}
              <div className="bg-white dark:bg-[#111] p-8 rounded-[2rem] border border-slate-200 dark:border-[#222] shadow-[0_4px_20px_rgb(0,0,0,0.03)] dark:shadow-none flex flex-col min-h-[450px]">
                <div className="mb-10 text-center sm:text-left">
                  <h2 className="text-3xl font-extrabold text-slate-900 dark:text-white mb-1 tracking-tight">Gastos</h2>
                  <p className="text-slate-500 dark:text-slate-400 font-medium">Desglose de Gastos</p>
                </div>
                {chartData.length === 0 ? (
                  <div className="flex-1 w-full flex justify-center items-center bg-slate-50 dark:bg-[#161616] rounded-2xl border border-dashed border-slate-200 dark:border-[#333]">
                    <p className="text-slate-400 dark:text-gray-500 text-sm font-medium">Agregá gastos para ver el gráfico</p>
                  </div>
                ) : (
                  <div className="flex-1 w-full flex flex-col">
                    <div className="relative h-[220px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          {/* Aro de fondo */}
                          <Pie
                            data={[{ value: 1 }]}
                            cx="50%" cy="50%"
                            innerRadius={80} outerRadius={98}
                            dataKey="value" stroke="none" fill={isDark ? "#1a1a1a" : "#f1f5f9"}
                            isAnimationActive={false}
                          />
                          {/* Porciones: separadas por un borde del color del fondo, sin redondeos que deformen las chicas */}
                          <Pie
                            data={chartData} cx="50%" cy="50%"
                            innerRadius={80} outerRadius={98}
                            startAngle={90} endAngle={-270}
                            dataKey="value" nameKey="name"
                            stroke={isDark ? "#111111" : "#ffffff"} strokeWidth={2}
                            cornerRadius={2}
                          >
                            {chartData.map((entry) => (
                              <Cell key={entry.name} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip content={<CustomPieTooltip />} />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                        <span className="text-xl font-bold text-slate-900 dark:text-white">{formatCurrency(totalGlobal)}</span>
                        <span className="text-xs text-slate-500 font-medium mt-1">Total del mes</span>
                      </div>
                    </div>

                    {/* Leyenda de mayor a menor, con monto y porcentaje */}
                    <ul className="mt-8 flex flex-col gap-3">
                      {chartLegend.map((entry) => (
                        <li key={entry.name} className="flex items-center gap-3 text-sm">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: entry.color }} />
                          <span className="flex-1 min-w-0 truncate font-medium text-slate-700 dark:text-slate-300">{entry.name}</span>
                          <span className="font-bold text-slate-900 dark:text-white tabular-nums">{formatCurrency(entry.value)}</span>
                          <span className="w-12 text-right text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">{entry.pct < 1 ? "<1" : entry.pct.toFixed(0)}%</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Row: List and Form */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            
            <div className="lg:col-span-2 space-y-8">
              <h2 className="text-2xl font-semibold text-slate-800 dark:text-white">Transacciones Recientes</h2>
              
              {/* Solo categorías con movimientos en el mes seleccionado */}
              {!wallet?.subcategories?.some((c: any) => c.transactions?.length > 0) && cardsMonthStatements.length === 0 && (
                 <p className="text-slate-500 dark:text-gray-500 italic">No hay movimientos cargados en este mes.</p>
              )}

              {/* Cuotas de tarjeta que cierran este mes */}
              {cardsMonthStatements.length > 0 && (
                <div className="bg-white dark:bg-[#111] p-6 rounded-3xl border border-slate-200 dark:border-[#222] shadow-[0_4px_20px_rgb(0,0,0,0.03)] dark:shadow-none">
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-6 pb-4 border-b border-slate-100 dark:border-[#222]">
                    <h3 className="text-xl font-bold text-slate-800 dark:text-white tracking-wide flex items-center gap-2">
                      💳 Tarjetas
                      <Link href="/tarjetas" className="text-xs font-bold text-pink-500 dark:text-[#FFB7C5] hover:underline">Ver detalle →</Link>
                    </h3>
                    <div className="bg-slate-50 dark:bg-[#1a1a1a] px-4 py-1.5 rounded-full border border-slate-100 dark:border-[#333] w-max">
                      <span className="text-slate-600 dark:text-slate-300 text-sm font-medium font-mono whitespace-nowrap">Total: {formatCurrency(cardsMonthTotal)}</span>
                    </div>
                  </div>
                  <ul className="space-y-3">
                    {cardsMonthStatements.flatMap(st => st.items.map(item => (
                      <li key={`${st.card_id}-${item.purchase_id}-${item.installment}`} className="flex justify-between items-center bg-slate-50/50 dark:bg-[#161616] border border-slate-100 dark:border-[#1f1f1f] p-3 sm:p-4 rounded-2xl gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">{item.description}</p>
                          <p className="text-xs text-slate-400">
                            {cardNames[st.card_id] ?? "Tarjeta"}{item.installments > 1 && ` · cuota ${item.installment}/${item.installments}`}
                          </p>
                        </div>
                        <span className="font-bold text-slate-900 dark:text-white whitespace-nowrap">{formatMoney(item.amount, item.currency)}</span>
                      </li>
                    )))}
                  </ul>
                </div>
              )}

              {wallet?.subcategories?.filter((cat: any) => cat.transactions?.length > 0).map((cat: any) => {
                const catTotal = cat.transactions?.reduce((sum: number, t: any) => sum + t.amount, 0) || 0;
                
                return (
                  <div key={cat.name} className="group bg-white dark:bg-[#111] p-6 rounded-3xl border border-slate-200 dark:border-[#222] shadow-[0_4px_20px_rgb(0,0,0,0.03)] dark:shadow-none hover:border-pink-200 dark:hover:border-[#FFB7C5]/50 transition-all duration-300">
                    <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 sm:gap-0 mb-6 pb-4 border-b border-slate-100 dark:border-[#222]">
                      <h3 className="text-xl font-bold text-slate-800 dark:text-white capitalize tracking-wide flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: getCategoryColor(cat.name) }}></span>
                        {cat.name}
                      </h3>
                      <div className="bg-slate-50 dark:bg-[#1a1a1a] px-4 py-1.5 rounded-full border border-slate-100 dark:border-[#333] w-max">
                        <span className="text-slate-600 dark:text-slate-300 text-sm font-medium font-mono whitespace-nowrap">Total: {formatCurrency(catTotal)}</span>
                      </div>
                    </div>
                    
                    {cat.transactions?.length === 0 ? (
                      <p className="text-slate-500 dark:text-gray-600 italic text-sm">Sin gastos en esta categoría.</p>
                    ) : (
                      <ul className="space-y-3">
                        {cat.transactions?.map((t: any, i: number) => (
                          <li key={i} className="flex justify-between items-center bg-slate-50/50 dark:bg-[#161616] border border-slate-100 dark:border-[#1f1f1f] p-3 sm:p-4 rounded-2xl hover:bg-white dark:hover:bg-[#1c1c1c] hover:shadow-sm transition-all duration-300 group/item gap-2 sm:gap-4">
                            <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                              <div className="bg-white dark:bg-[#222] shadow-[0_2px_10px_rgb(0,0,0,0.02)] dark:shadow-none p-2 sm:p-3 rounded-xl text-xl sm:text-2xl group-hover/item:scale-110 transition-transform duration-300 shrink-0">
                                {getEmoji(t.description + " " + cat.name)}
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">{t.description}</p>
                                <p className="text-xs text-slate-400 dark:text-slate-500 font-medium">{t.date}</p>
                              </div>
                            </div>
                            <div className="flex items-center relative group-hover/item:pr-[90px] transition-all duration-300 shrink-0">
                              <span className="text-pink-500 dark:text-[#FFB7C5] font-bold text-base sm:text-lg tracking-wide bg-pink-50 dark:bg-[#FFB7C5]/10 px-2 sm:px-3 py-1 rounded-lg relative z-0 whitespace-nowrap">
                                {formatCurrency(t.amount)}
                              </span>
                              <div className="absolute right-0 flex gap-2 opacity-0 group-hover/item:opacity-100 transition-opacity translate-x-4 group-hover/item:translate-x-0 z-10 pointer-events-none group-hover/item:pointer-events-auto">
                                <button type="button" onClick={() => openEditModal(t, cat)} className="p-2 text-slate-400 hover:text-blue-500 bg-white dark:bg-[#222] rounded-lg shadow-md border border-slate-200 dark:border-[#333] transition-colors cursor-pointer"><FiEdit2 /></button>
                                <button type="button" onClick={() => setTransactionToDelete(t.id)} className="p-2 text-slate-400 hover:text-red-500 bg-white dark:bg-[#222] rounded-lg shadow-md border border-slate-200 dark:border-[#333] transition-colors cursor-pointer"><FiTrash2 /></button>
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="space-y-8 w-full max-w-full">
              {/* Celular: botón flotante para ir directo a cargar un movimiento */}
              <button
                type="button"
                aria-label="Cargar movimiento"
                onClick={() => {
                  document.getElementById("nuevo-movimiento")?.scrollIntoView({ behavior: "smooth", block: "start" });
                  setTimeout(() => document.getElementById("monto-nuevo")?.focus(), 400);
                }}
                className="lg:hidden fixed right-5 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-40 w-14 h-14 rounded-full bg-gradient-to-br from-pink-500 to-rose-500 dark:from-[#FFB7C5] dark:to-[#ffa0b3] text-white dark:text-black text-3xl font-light shadow-xl shadow-pink-500/30 flex items-center justify-center active:scale-95 transition-transform"
              >
                +
              </button>
              <div id="nuevo-movimiento" className="scroll-mt-24 bg-white dark:bg-[#111] p-4 sm:p-6 rounded-3xl border border-slate-200 dark:border-[#222] shadow-[0_4px_20px_rgb(0,0,0,0.03)] dark:shadow-none flex flex-col gap-5 w-full">
                <div className="flex bg-slate-100 dark:bg-[#1a1a1a] p-1 rounded-xl mb-4">
                  <button 
                    onClick={() => switchTab('expense')}
                    className={`flex-1 py-2 text-sm font-bold rounded-lg transition-all ${activeTab === 'expense' ? 'bg-white dark:bg-[#222] text-pink-500 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                  >
                    🔴 Gastos
                  </button>
                  <button 
                    onClick={() => switchTab('income')}
                    className={`flex-1 py-2 text-sm font-bold rounded-lg transition-all ${activeTab === 'income' ? 'bg-white dark:bg-[#222] text-[#87CEEB] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                  >
                    🟢 Ingresos
                  </button>
                </div>
                
                <h2 className="text-xl font-semibold text-slate-800 dark:text-white mb-2">
                  Añadir Nuevo {activeTab === 'expense' ? 'Gasto' : 'Ingreso'}
                </h2>
                
                <form onSubmit={handleSubmit} className="flex flex-col gap-5">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs text-slate-500 dark:text-gray-400 uppercase tracking-wider mb-1 block">Monto ($)</label>
                      <input 
                        type="number" 
                        step="0.01"
                        required
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        className="w-full bg-slate-50 dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#333] rounded-xl p-3 text-slate-900 dark:text-white focus:outline-none focus:border-pink-400 dark:focus:border-[#FFB7C5] focus:ring-1 focus:ring-pink-400 dark:focus:ring-[#FFB7C5] transition-all font-bold"
                        placeholder="Ej: 2500"
                        id="monto-nuevo"
                        inputMode="decimal"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 dark:text-gray-400 uppercase tracking-wider mb-1 block">Fecha</label>
                      <input 
                        type="date" 
                        required
                        value={transactionDate}
                        onChange={(e) => setTransactionDate(e.target.value)}
                        className="w-full bg-slate-50 dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#333] rounded-xl p-3 text-slate-900 dark:text-white focus:outline-none focus:border-pink-400 dark:focus:border-[#FFB7C5] focus:ring-1 focus:ring-pink-400 dark:focus:ring-[#FFB7C5] transition-all"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs text-slate-500 dark:text-gray-400 uppercase tracking-wider mb-1 block">Descripción</label>
                    <input 
                      type="text" 
                      required
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#333] rounded-xl p-3 text-slate-900 dark:text-white focus:outline-none focus:border-pink-400 dark:focus:border-[#FFB7C5] focus:ring-1 focus:ring-pink-400 dark:focus:ring-[#FFB7C5] transition-all"
                      placeholder={activeTab === 'expense' ? "Ej: Cena con amigos" : "Ej: Salario de Mayo"}
                    />
                  </div>

                  <div>
                    <label className="text-xs text-slate-500 dark:text-gray-400 uppercase tracking-wider mb-1 block">Categoría</label>
                    <div className="flex gap-2">
                      <div className="relative flex-1" ref={catDropdownRef}>
                        <div 
                          onClick={() => setIsCatDropdownOpen(!isCatDropdownOpen)}
                          className={`w-full bg-slate-50 dark:bg-[#1a1a1a] border ${isCatDropdownOpen ? 'border-pink-400 dark:border-[#FFB7C5] ring-1 ring-pink-400 dark:ring-[#FFB7C5]' : 'border-slate-200 dark:border-[#333]'} rounded-xl p-3 text-slate-900 dark:text-white transition-all font-medium cursor-pointer flex justify-between items-center`}
                        >
                          <span className={categoryName ? 'text-slate-900 dark:text-white' : 'text-slate-400'}>
                            {categoryName || "Seleccionar categoría"}
                          </span>
                          <svg className={`fill-current h-4 w-4 text-slate-500 transition-transform duration-300 ${isCatDropdownOpen ? 'rotate-180' : ''}`} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/></svg>
                        </div>
                        
                        {isCatDropdownOpen && (
                          <div className="absolute z-50 w-full mt-2 bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#333] rounded-xl shadow-xl overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">
                            <div className="max-h-60 overflow-y-auto p-1">
                              {wallet?.subcategories?.filter((c: any) => c.type === activeTab).map((cat: any) => (
                                <div 
                                  key={cat.name} 
                                  onClick={() => {
                                    setCategoryName(cat.name);
                                    setIsCatDropdownOpen(false);
                                  }}
                                  className={`px-4 py-3 cursor-pointer rounded-lg font-medium transition-colors ${categoryName === cat.name ? (activeTab === 'expense' ? 'bg-pink-50 dark:bg-[#FFB7C5]/10 text-pink-600 dark:text-[#FFB7C5]' : 'bg-blue-50 dark:bg-[#87CEEB]/10 text-blue-600 dark:text-[#87CEEB]') : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#222]'}`}
                                >
                                  {cat.name}
                                </div>
                              ))}
                              {wallet?.subcategories?.filter((c: any) => c.type === activeTab).length === 0 && (
                                <div className="px-4 py-3 text-slate-500 text-sm text-center">No hay categorías. Crea una nueva.</div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                      <button 
                        type="button" 
                        onClick={() => { setNewCatType(activeTab); setIsCategoryModalOpen(true); }}
                        className="bg-slate-200 dark:bg-[#222] text-slate-700 dark:text-white px-4 sm:px-5 rounded-xl font-bold hover:bg-slate-300 dark:hover:bg-[#333] transition-colors whitespace-nowrap shadow-sm cursor-pointer shrink-0"
                      >
                        + Nueva
                      </button>
                    </div>
                  </div>

                  <button 
                    type="submit" 
                    disabled={isSubmitting}
                    className={`mt-4 w-full text-white dark:text-black font-bold py-3 sm:py-4 rounded-2xl transition-all duration-300 hover:-translate-y-1 disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-none ${activeTab === 'expense' ? 'bg-pink-500 dark:bg-[#FFB7C5] hover:bg-pink-600 dark:hover:bg-[#ffa0b4] hover:shadow-[0_8px_20px_rgb(236,72,153,0.3)] dark:hover:shadow-[0_8px_20px_rgb(255,183,197,0.3)]' : 'bg-[#87CEEB] hover:bg-[#6cbce0] hover:shadow-[0_8px_20px_rgb(135,206,235,0.3)]'}`}
                  >
                    {isSubmitting ? "Guardando..." : `+ Crear ${activeTab === 'expense' ? 'Gasto' : 'Ingreso'}`}
                  </button>
                </form>
              </div>
            </div>
          </div>
          </div>
        )}
      </div>

      {/* Edit Modal */}
      {editingTransaction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={() => setEditingTransaction(null)}>
          <div className="bg-white dark:bg-[#111] p-8 rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 dark:border-[#222]" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold text-slate-900 dark:text-white">Editar Gasto</h3>
              <button onClick={() => setEditingTransaction(null)} className="text-slate-400 hover:text-slate-600 dark:hover:text-white text-2xl"><FiX /></button>
            </div>
            
            <form onSubmit={handleEditSubmit} className="flex flex-col gap-4">
              <div>
                <label className="text-xs text-slate-500 dark:text-gray-400 uppercase tracking-wider mb-1 block">Monto</label>
                <input type="number" step="0.01" required value={editAmount} onChange={(e) => setEditAmount(e.target.value)} className="w-full bg-slate-50 dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#333] rounded-xl p-3 text-slate-900 dark:text-white" />
              </div>
              <div>
                <label className="text-xs text-slate-500 dark:text-gray-400 uppercase tracking-wider mb-1 block">Descripción</label>
                <input type="text" required value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className="w-full bg-slate-50 dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#333] rounded-xl p-3 text-slate-900 dark:text-white" />
              </div>
              <div>
                <label className="text-xs text-slate-500 dark:text-gray-400 uppercase tracking-wider mb-1 block">Fecha</label>
                <input type="date" required value={editDate} onChange={(e) => setEditDate(e.target.value)} className="w-full bg-slate-50 dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#333] rounded-xl p-3 text-slate-900 dark:text-white" />
              </div>
              <div>
                <label className="text-xs text-slate-500 dark:text-gray-400 uppercase tracking-wider mb-1 block">Categoría</label>
                {/* Solo categorías del mismo tipo: un gasto no pasa a ser ingreso */}
                <select value={editCategory} onChange={(e) => setEditCategory(e.target.value)} className="w-full bg-slate-50 dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#333] rounded-xl p-3 text-slate-900 dark:text-white cursor-pointer">
                  {(wallet?.subcategories || []).filter((c: any) => c.type === editCatType).map((c: any) => (
                    <option key={c.name} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
              <button type="submit" className="mt-4 w-full bg-pink-500 dark:bg-[#FFB7C5] text-white dark:text-black font-bold py-4 rounded-2xl hover:bg-pink-600 dark:hover:bg-[#ffa0b4] transition-all">Guardar Cambios</button>
            </form>
          </div>
        </div>
      )}

      {/* Category Modal */}
      {isCategoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={() => setIsCategoryModalOpen(false)}>
          <div className="bg-white dark:bg-[#111] p-8 rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 dark:border-[#222]" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold text-slate-900 dark:text-white">Nueva Categoría</h3>
              <button onClick={() => setIsCategoryModalOpen(false)} className="text-slate-400 hover:text-slate-600 dark:hover:text-white text-2xl"><FiX /></button>
            </div>
            
            <form onSubmit={handleCreateCategory} className="flex flex-col gap-4">
              <div>
                <label className="text-xs text-slate-500 dark:text-gray-400 uppercase tracking-wider mb-1 block">Nombre</label>
                <input type="text" required value={newCatName} onChange={(e) => setNewCatName(e.target.value)} className="w-full bg-slate-50 dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#333] rounded-xl p-3 text-slate-900 dark:text-white focus:outline-none focus:border-blue-400 dark:focus:border-[#87CEEB]" placeholder="Ej: Supermercado" />
              </div>
              <div>
                <label className="text-xs text-slate-500 dark:text-gray-400 uppercase tracking-wider mb-1 block">Tipo</label>
                <div className="relative" ref={typeDropdownRef}>
                  <div 
                    onClick={() => setIsTypeDropdownOpen(!isTypeDropdownOpen)}
                    className={`w-full bg-slate-50 dark:bg-[#1a1a1a] border ${isTypeDropdownOpen ? 'border-blue-400 dark:border-[#87CEEB] ring-1 ring-blue-400 dark:ring-[#87CEEB]' : 'border-slate-200 dark:border-[#333]'} rounded-xl p-3 text-slate-900 dark:text-white transition-all font-medium cursor-pointer flex justify-between items-center`}
                  >
                    <span>{newCatType === 'expense' ? '🔴 Gasto' : '🟢 Ingreso'}</span>
                    <svg className={`fill-current h-4 w-4 text-slate-500 transition-transform duration-300 ${isTypeDropdownOpen ? 'rotate-180' : ''}`} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/></svg>
                  </div>
                  
                  {isTypeDropdownOpen && (
                    <div className="absolute z-50 w-full mt-2 bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#333] rounded-xl shadow-xl overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">
                      <div className="p-1">
                        <div 
                          onClick={() => { setNewCatType('expense'); setIsTypeDropdownOpen(false); }}
                          className={`px-4 py-3 cursor-pointer rounded-lg font-medium transition-colors ${newCatType === 'expense' ? 'bg-pink-50 dark:bg-[#FFB7C5]/10 text-pink-600 dark:text-[#FFB7C5]' : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#222]'}`}
                        >
                          🔴 Gasto
                        </div>
                        <div 
                          onClick={() => { setNewCatType('income'); setIsTypeDropdownOpen(false); }}
                          className={`px-4 py-3 cursor-pointer rounded-lg font-medium transition-colors ${newCatType === 'income' ? 'bg-blue-50 dark:bg-[#87CEEB]/10 text-blue-600 dark:text-[#87CEEB]' : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#222]'}`}
                        >
                          🟢 Ingreso
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
              
              <button type="submit" className="mt-4 w-full bg-blue-500 dark:bg-[#87CEEB] text-white dark:text-black font-bold py-4 rounded-2xl hover:bg-blue-600 dark:hover:bg-[#6cbce0] transition-all">Crear Categoría</button>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {transactionToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={() => setTransactionToDelete(null)}>
          <div className="bg-white dark:bg-[#111] p-8 rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 dark:border-[#222] flex flex-col items-center text-center animate-in fade-in zoom-in duration-300" onClick={(e) => e.stopPropagation()}>
            <div className="w-20 h-20 bg-red-100 dark:bg-red-500/20 text-red-500 dark:text-red-400 rounded-full flex items-center justify-center text-4xl mb-6 shadow-sm">
              🗑️
            </div>
            <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-2">Eliminar Registro</h3>
            <p className="text-slate-500 dark:text-slate-400 mb-8 font-medium">¿Estás seguro que deseas eliminar este registro? Esta acción no se puede deshacer.</p>
            <div className="flex gap-4 w-full">
              <button 
                onClick={() => setTransactionToDelete(null)} 
                className="flex-1 bg-slate-100 dark:bg-[#222] text-slate-700 dark:text-slate-300 font-bold py-3.5 rounded-xl hover:bg-slate-200 dark:hover:bg-[#333] transition-colors"
              >
                Cancelar
              </button>
              <button 
                onClick={confirmDelete} 
                className="flex-1 bg-red-500 dark:bg-red-500 text-white font-bold py-3.5 rounded-xl hover:bg-red-600 dark:hover:bg-red-600 transition-colors shadow-lg shadow-red-500/20"
              >
                Sí, eliminar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Success Modal */}
      {successMessage && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-md" onClick={() => setSuccessMessage("")}>
          <div className="bg-white dark:bg-[#111] p-8 rounded-[2rem] w-full max-w-sm shadow-2xl border border-slate-200 dark:border-[#222] flex flex-col items-center text-center animate-in fade-in zoom-in duration-300" onClick={(e) => e.stopPropagation()}>
            <div className="w-20 h-20 bg-green-100 dark:bg-green-500/20 text-green-500 dark:text-green-400 rounded-full flex items-center justify-center text-4xl mb-6 shadow-sm">
              ✨
            </div>
            <h3 className="text-2xl font-extrabold text-slate-900 dark:text-white mb-2">¡Excelente!</h3>
            <p className="text-slate-500 dark:text-slate-400 mb-8 font-medium">{successMessage}</p>
            <button 
              onClick={() => setSuccessMessage("")} 
              className="w-full bg-slate-900 dark:bg-white text-white dark:text-black font-bold py-3.5 rounded-xl hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors shadow-lg shadow-slate-900/20 dark:shadow-white/10"
            >
              Continuar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}