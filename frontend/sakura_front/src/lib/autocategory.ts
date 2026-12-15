// Sugiere una categoría según palabras de la descripción (la usan el Dashboard y el "+" flotante).
const KEYWORDS: Record<string, string[]> = {
  Comida: ["mcdonalds", "pizza", "burger", "comida", "cena", "almuerzo", "super", "mc", "arroz", "carne", "kiosco"],
  Transporte: ["uber", "taxi", "bus", "colectivo", "tren", "subte", "transporte", "nafta", "estacionamiento"],
  Servicios: ["luz", "agua", "internet", "gas", "telefono", "servicios", "expensas", "alquiler"],
  Salidas: ["cine", "joda", "bar", "salida", "boliche", "cerveza", "tragos", "teatro"],
  Ropa: ["ropa", "zapatillas", "buzo", "remera", "pantalon", "zapatos", "campera"],
  Salud: ["farmacia", "medicamento", "medico", "salud", "pastillas", "obra social"],
};

/** Nombre de una de `categories` que coincide con la descripción, o "" si no hay. */
export function suggestCategory(description: string, categories: string[]): string {
  const text = description.toLowerCase();
  if (!text) return "";
  for (const [cat, words] of Object.entries(KEYWORDS)) {
    if (words.some(w => text.includes(w))) {
      return categories.find(c => c.toLowerCase() === cat.toLowerCase()) ?? "";
    }
  }
  return "";
}

// Aviso entre secciones: el "+" flotante guardó un movimiento (el Dashboard se recarga al recibirlo)
export const TRANSACTION_SAVED_EVENT = "sakura:transaction-saved";
