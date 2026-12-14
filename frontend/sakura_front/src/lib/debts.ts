// Cálculos de deudas compartidos por Deudas y Planificación (misma regla que debt_paid_total en el backend).

export interface DebtPayment {
  id: string;
  date: string;
  amount: number;
  installment?: number; // número de cuota que paga (sin valor = pago suelto)
  expected?: number;    // valor de la cuota al momento de pagarla
}

interface DebtLike {
  amount: number;
  installments?: number | null;
  installments_paid?: number;
  payments?: DebtPayment[];
}

export function debtProgress(d: DebtLike) {
  const n = d.installments && d.installments > 1 ? d.installments : 0;
  const paidCount = n ? Math.min(d.installments_paid || 0, n) : 0;
  const installmentAmount = n ? d.amount / n : 0;
  const payments = d.payments || [];
  const recorded = payments.filter(p => p.installment).length;
  // Las cuotas marcadas sin monto cuentan por su valor; las demás, por lo que se pagó de verdad
  const paidTotal = installmentAmount * Math.max(0, paidCount - recorded) + payments.reduce((s, p) => s + p.amount, 0);
  const left = d.amount - paidTotal;
  return { n, paidCount, recorded, installmentAmount, paidTotal, remaining: left > 0.01 ? left : 0 };
}

/** Diferencia entre lo pagado y la cuota: más, menos o igual (con margen de centavos). */
export function comparePayment(paid: number, expected: number): { diff: number; kind: "more" | "less" | "same" } {
  const diff = Math.round((paid - expected) * 100) / 100;
  return { diff: Math.abs(diff), kind: Math.abs(diff) <= 0.01 ? "same" : diff > 0 ? "more" : "less" };
}
