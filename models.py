import uuid
from typing import List, Optional

class Transaction:
    def __init__(self, amount: float, description: str, date: str, id: Optional[str] = None) -> None:
      self.id = id if id else uuid.uuid4().hex
      self.amount = amount
      self.description = description
      self.date = date
    def to_dict(self) -> dict:
      return {
          "id": self.id,
          "amount": self.amount,
          "description": self.description,
          "date": self.date
      }
    @classmethod
    def from_dict(cls, data: dict) -> 'Transaction':
      return cls(data["amount"], data["description"], data["date"], data.get("id"))

class Category:
  def __init__(self, name: str, cat_type: str = "expense")-> None:
    self.name = name
    self.type = cat_type
    self.transactions: list['Transaction'] = []
    self.subcategories: list['Category'] = []
  
  def add_transaction(self, transaction: 'Transaction') -> None:
    self.transactions.append(transaction)
    
  def add_subcategory(self, subcategory: 'Category') -> None:
    self.subcategories.append(subcategory)
    
  def edit_transaction(self, t_id: str, new_data: dict) -> bool:
    for t in self.transactions:
      if t.id == t_id:
        if "amount" in new_data: t.amount = new_data["amount"]
        if "description" in new_data: t.description = new_data["description"]
        if "date" in new_data: t.date = new_data["date"]
        return True
    
    for subcat in self.subcategories:
      if subcat.edit_transaction(t_id, new_data):
        return True
    return False

  def pop_transaction(self, t_id: str) -> Optional['Transaction']:
    """Saca la transacción (donde esté) y la devuelve; sirve para moverla de categoría."""
    for i, t in enumerate(self.transactions):
      if t.id == t_id:
        return self.transactions.pop(i)
    for subcat in self.subcategories:
      found = subcat.pop_transaction(t_id)
      if found:
        return found
    return None

  def delete_transaction(self, t_id: str) -> bool:
    for i, t in enumerate(self.transactions):
      if t.id == t_id:
        del self.transactions[i]
        return True
    
    for subcat in self.subcategories:
      if subcat.delete_transaction(t_id):
        return True
    return False
    
  def get_total(self) -> float:
    total = 0.0

    for t in self.transactions:
      total += t.amount

    for subcat in self.subcategories:
      total += subcat.get_total()
    return total

  def get_total_expenses(self) -> float:
    total = 0.0
    if self.type == "expense":
      for t in self.transactions:
        total += t.amount
    for subcat in self.subcategories:
      total += subcat.get_total_expenses()
    return total

  def get_total_incomes(self) -> float:
    total = 0.0
    if self.type == "income":
      for t in self.transactions:
        total += t.amount
    for subcat in self.subcategories:
      total += subcat.get_total_incomes()
    return total
  
  def display_report(self, level: int = 0) -> None:
    indent = "    " * level
    print(f"{indent}📂 {self.name}: ${self.get_total()}")
    
    for t in self.transactions:
      print(f"{indent}  💸 {t.date} | {t.description}: {t.amount}")
      
    for subcat in self.subcategories:
      subcat.display_report(level + 1)
      
  def find_transactions(self, keyword: str) -> list['Transaction']:
    results: list['Transaction'] = []
    keyword_lower = keyword.lower()
    
    for t in self.transactions:
      if keyword_lower in t.description.lower():
        results.append(t)
        
    for subcat in self.subcategories:
      result_son = subcat.find_transactions(keyword)
      results.extend(result_son)
      
    return results

  def filter_by_month(self, month: str) -> 'Category':
    filtered_cat = Category(self.name, self.type)
    
    for t in self.transactions:
      if t.date.startswith(month):
        filtered_cat.add_transaction(t)
        
    for subcat in self.subcategories:
      filtered_subcat = subcat.filter_by_month(month)
      filtered_cat.add_subcategory(filtered_subcat)
      
    return filtered_cat
  
  def to_dict(self) -> dict:
    trans_dicts = []
    subcat_dicts = []

    for t in self.transactions: 
      trans_dicts.append(t.to_dict())

    for subcat in self.subcategories:
      subcat_dicts.append(subcat.to_dict())
        
    return {
        "name": self.name,
        "type": self.type,
        "transactions": trans_dicts,
        "subcategories": subcat_dicts
    }
  @classmethod
  def from_dict(cls, data: dict) -> 'Category':
    category = cls(data["name"], data.get("type", "expense"))
    
    for t_data in data["transactions"]:
        transaction_obj = Transaction.from_dict(t_data)
        category.add_transaction(transaction_obj)
        
    for subcat_data in data["subcategories"]:
        subcat_obj = Category.from_dict(subcat_data)
        category.add_subcategory(subcat_obj)
        
    return category

class Investment:
    """Una compra de un activo.
    - quantity: lo que se compró (no baja al vender; lo que queda es `remaining`).
    - purchase_price: precio por unidad, en ARS para dólar/euro y en USD para el resto.
    - sales: ventas de ESTA compra: [{"id", "date", "quantity", "price"}], price en la misma moneda que la compra.
    """
    def __init__(self, ticker: str, name: str, inv_type: str, quantity: float, purchase_price: float, date: str, id: Optional[str] = None, sales: Optional[list] = None) -> None:
        self.id = id if id else uuid.uuid4().hex
        self.ticker = ticker
        self.name = name
        self.type = inv_type
        self.quantity = quantity
        self.purchase_price = purchase_price
        self.date = date
        self.sales: list[dict] = list(sales or [])

    @property
    def sold(self) -> float:
        return sum(s["quantity"] for s in self.sales)

    @property
    def remaining(self) -> float:
        return round(self.quantity - self.sold, 8)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "ticker": self.ticker,
            "name": self.name,
            "type": self.type,
            "quantity": self.quantity,
            "purchase_price": self.purchase_price,
            "date": self.date,
            "sales": self.sales
        }

    @classmethod
    def from_dict(cls, data: dict) -> 'Investment':
        return cls(
            data["ticker"], data["name"], data["type"], 
            data["quantity"], data["purchase_price"], data["date"], data.get("id"), data.get("sales")
        )

class Debt:
    # due_date: fecha en que se tomó la deuda (nombre histórico). deadline: vencimiento opcional (None = sin plazo).
    # installments: en cuántas cuotas se paga (None = pago único); installments_paid: cuántas ya se pagaron.
    # notes: comentario libre para aclaraciones.
    def __init__(self, creditor: str, amount: float, currency: str, description: str = "", due_date: Optional[str] = None, status: str = "pending", id: Optional[str] = None, deadline: Optional[str] = None, installments: Optional[int] = None, installments_paid: int = 0, notes: str = "", payments: Optional[list] = None) -> None:
        self.id = id if id else uuid.uuid4().hex
        self.creditor = creditor
        self.amount = amount
        self.currency = currency
        self.description = description
        self.due_date = due_date
        self.status = status
        self.deadline = deadline
        self.installments = installments
        self.installments_paid = installments_paid
        self.notes = notes
        # Pagos registrados a mano: [{"id", "date": "YYYY-MM-DD", "amount"}]; se descuentan de lo que falta
        self.payments: list[dict] = list(payments or [])

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "creditor": self.creditor,
            "amount": self.amount,
            "currency": self.currency,
            "description": self.description,
            "due_date": self.due_date,
            "status": self.status,
            "deadline": self.deadline,
            "installments": self.installments,
            "installments_paid": self.installments_paid,
            "notes": self.notes,
            "payments": self.payments,
        }

    @classmethod
    def from_dict(cls, data: dict) -> 'Debt':
        return cls(
            data["creditor"], data["amount"], data.get("currency", "ARS"),
            data.get("description", ""), data.get("due_date"), data.get("status", "pending"), data.get("id"),
            data.get("deadline"), data.get("installments"), data.get("installments_paid", 0),
            data.get("notes", ""), data.get("payments")
        )


class Portfolio:
    def __init__(self):
        self.investments: list['Investment'] = []

    def add_investment(self, inv: 'Investment'):
        self.investments.append(inv)
        
    def find_investment(self, inv_id: str) -> Optional['Investment']:
        return next((inv for inv in self.investments if inv.id == inv_id), None)

    def edit_investment(self, inv_id: str, new_data: dict) -> bool:
        for inv in self.investments:
            if inv.id == inv_id:
                if "ticker" in new_data: inv.ticker = new_data["ticker"]
                if "name" in new_data: inv.name = new_data["name"]
                if "type" in new_data: inv.type = new_data["type"]
                if "quantity" in new_data: inv.quantity = new_data["quantity"]
                if "purchase_price" in new_data: inv.purchase_price = new_data["purchase_price"]
                if "date" in new_data: inv.date = new_data["date"]
                return True
        return False
        
    def delete_investment(self, inv_id: str) -> bool:
        for i, inv in enumerate(self.investments):
            if inv.id == inv_id:
                del self.investments[i]
                return True
        return False

    def to_dict(self) -> dict:
        return {
            "investments": [inv.to_dict() for inv in self.investments]
        }
        
    @classmethod
    def from_dict(cls, data: dict) -> 'Portfolio':
        portfolio = cls()
        for inv_data in data.get("investments", []):
            portfolio.add_investment(Investment.from_dict(inv_data))
        return portfolio


class PlanItem:
    """Un ítem de planificación: gasto fijo mensual, gasto puntual proyectado o meta de ahorro.
    - amount: monto mensual (fijo), monto del gasto (puntual) o monto objetivo (meta).
    - date: fecha del gasto puntual o fecha límite de la meta (no aplica a fijos).
    - saved: cuánto llevas ahorrado (solo metas).
    """
    # installments: cantidad de cuotas (solo gastos proyectados; None = pago único)
    # payments: lo que realmente se pagó cada mes (solo gastos fijos): {"YYYY-MM": monto}
    def __init__(self, name: str, amount: float, currency: str = "ARS", date: Optional[str] = None, saved: float = 0.0, id: Optional[str] = None, installments: Optional[int] = None, payments: Optional[dict] = None, due_day: Optional[int] = None, category: str = "") -> None:
        self.id = id if id else uuid.uuid4().hex
        self.name = name
        self.amount = amount
        self.currency = currency
        self.date = date
        self.saved = saved
        self.installments = installments
        self.payments: dict[str, float] = dict(payments or {})
        # Solo gastos fijos: día del mes en que vence y categoría (Servicios, Vivienda...)
        self.due_day = due_day
        self.category = category

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "amount": self.amount,
            "currency": self.currency,
            "date": self.date,
            "saved": self.saved,
            "installments": self.installments,
            "payments": self.payments,
            "due_day": self.due_day,
            "category": self.category,
        }

    @classmethod
    def from_dict(cls, data: dict) -> 'PlanItem':
        return cls(
            data["name"], data["amount"], data.get("currency", "ARS"),
            data.get("date"), data.get("saved", 0.0), data.get("id"), data.get("installments"),
            data.get("payments"), data.get("due_day"), data.get("category", "")
        )


class BudgetPlan:
    """Plan de presupuesto: ingreso mensual declarado + gastos fijos, gastos puntuales y metas de ahorro."""
    KINDS = ("fixed", "planned", "goals")

    def __init__(self, monthly_income: float = 0.0, income_currency: str = "ARS") -> None:
        self.monthly_income = monthly_income
        self.income_currency = income_currency
        self.items: dict[str, list[PlanItem]] = {kind: [] for kind in self.KINDS}
        # Plazo elegido (en meses) para pagar cada deuda de la sección Deudas: {debt_id: meses}
        self.debt_months: dict[str, int] = {}

    def set_debt_months(self, debt_id: str, months: Optional[int]) -> None:
        if months:
            self.debt_months[debt_id] = months
        else:
            self.debt_months.pop(debt_id, None)

    def add_item(self, kind: str, item: PlanItem) -> None:
        self.items[kind].append(item)

    def edit_item(self, kind: str, item_id: str, new_data: dict) -> bool:
        for item in self.items[kind]:
            if item.id == item_id:
                for field in ("name", "amount", "currency", "date", "saved", "installments", "due_day", "category"):
                    if field in new_data:
                        setattr(item, field, new_data[field])
                return True
        return False

    def set_payment(self, kind: str, item_id: str, month: str, amount: Optional[float]) -> bool:
        """Registra (o borra con None) lo que se pagó realmente de un ítem en un mes."""
        for item in self.items[kind]:
            if item.id == item_id:
                if amount is None:
                    item.payments.pop(month, None)
                else:
                    item.payments[month] = round(amount, 2)
                return True
        return False

    def delete_item(self, kind: str, item_id: str) -> bool:
        for i, item in enumerate(self.items[kind]):
            if item.id == item_id:
                del self.items[kind][i]
                return True
        return False

    def to_dict(self) -> dict:
        data: dict = {
            "monthly_income": self.monthly_income,
            "income_currency": self.income_currency,
            "debt_months": self.debt_months,
        }
        for kind in self.KINDS:
            data[kind] = [item.to_dict() for item in self.items[kind]]
        return data

    @classmethod
    def from_dict(cls, data: dict) -> 'BudgetPlan':
        plan = cls(data.get("monthly_income", 0.0), data.get("income_currency", "ARS"))
        for kind in cls.KINDS:
            for item_data in data.get(kind, []):
                plan.add_item(kind, PlanItem.from_dict(item_data))
        plan.debt_months = dict(data.get("debt_months", {}))
        return plan
