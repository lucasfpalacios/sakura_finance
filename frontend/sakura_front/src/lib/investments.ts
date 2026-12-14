// Cálculos de inversiones compartidos por Inversiones y Dashboard.
// Dólar y euro se compran y venden en pesos; cripto, acciones y CEDEARs llevan su precio en USD.

export interface Sale {
  id: string;
  date: string;
  quantity: number;
  price: number; // por unidad, en la misma moneda que la compra
}

export interface Investment {
  id: string;
  ticker: string;
  name: string;
  type: string;
  quantity: number; // lo comprado (no baja al vender)
  purchase_price: number;
  date: string;
  sales?: Sale[];
}

type Rates = Partial<Record<"ARS" | "USD" | "EUR", number>>;

export const priceCurrency = (type: string): "ARS" | "USD" => (type === "dolar" || type === "euro" ? "ARS" : "USD");

/** Pasa a pesos un monto expresado en la moneda de precio del activo. */
export const toARS = (amount: number, type: string, rates: Rates) =>
  priceCurrency(type) === "ARS" ? amount : amount * (rates.USD || 1);

export const soldQuantity = (inv: Investment) => (inv.sales || []).reduce((s, x) => s + x.quantity, 0);

export const remainingQuantity = (inv: Investment) =>
  Math.max(0, Math.round((inv.quantity - soldQuantity(inv)) * 1e8) / 1e8);

/** Ganancia de una venta contra el precio de SU compra, en la moneda de precio del activo. */
export const saleGain = (inv: Pick<Investment, "purchase_price">, sale: Pick<Sale, "quantity" | "price">) =>
  (sale.price - inv.purchase_price) * sale.quantity;

export const formatQuantity = (q: number) => q.toLocaleString("es-AR", { maximumFractionDigits: 8 });

export const formatPrice = (value: number, cur: "ARS" | "USD") =>
  new Intl.NumberFormat(cur === "ARS" ? "es-AR" : "en-US", {
    style: "currency", currency: cur, minimumFractionDigits: cur === "ARS" ? 0 : 2, maximumFractionDigits: 2,
  }).format(value);

export const formatDate = (iso: string) =>
  new Date(iso + "T12:00:00").toLocaleDateString("es-AR", { day: "numeric", month: "short", year: "numeric" });
