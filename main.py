import uuid
import re
from typing import Optional, Literal, List
from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from datetime import datetime
from models import Category, Transaction, Investment, Portfolio, Debt, PlanItem, BudgetPlan
from db import get_db
from auth import router as auth_router, get_current_user
from cards import router as cards_router

# Cada usuario tiene su documento de wallet / investments / planning con _id = user id,
# y sus deudas llevan el campo user_id.
CurrentUser = Depends(get_current_user)

app = FastAPI()
app.include_router(auth_router)
app.include_router(cards_router)


@app.get("/api/health")
def health():
    """Liviano (sin base ni sesión): para que un monitor externo mantenga despierto el servidor."""
    return {"status": "ok"}


@app.on_event("startup")
def ensure_indexes():
    """Índices para las consultas frecuentes. Si Mongo no responde, no frena el arranque."""
    try:
        db = get_db()
        db["users"].create_index("id", unique=True)
        db["users"].create_index("email", unique=True)
        db["users"].create_index("google_sub", sparse=True)
        db["debts"].create_index([("user_id", 1), ("id", 1)])
        db["invites"].create_index("token", unique=True)
        db["invites"].create_index([("created_by", 1), ("created_at", -1)])
    except Exception as e:  # noqa: BLE001
        print(f"No se pudieron crear los índices: {e}")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class CategorySchema(BaseModel):
    name: str
    type: Literal["expense", "income"] = "expense"


class TransactionSchema(BaseModel):
    amount: float
    description: str
    category_name: str
    date: Optional[str] = None


class TransactionUpdateSchema(BaseModel):
    amount: Optional[float] = None
    description: Optional[str] = None
    date: Optional[str] = None
    category_name: Optional[str] = None  # para mover el movimiento a otra categoría


class InvestmentSchema(BaseModel):
    ticker: str
    name: str
    type: str
    quantity: float
    purchase_price: float
    date: Optional[str] = None


class DebtSchema(BaseModel):
    creditor: str
    amount: float
    currency: str = "ARS"
    description: str = ""
    due_date: Optional[str] = None
    status: Literal["pending", "paid"] = "pending"
    deadline: Optional[str] = None
    installments: Optional[int] = Field(default=None, ge=1, le=120)
    installments_paid: int = Field(default=0, ge=0, le=120)
    notes: str = Field(default="", max_length=1000)


class DebtUpdateSchema(BaseModel):
    creditor: Optional[str] = None
    amount: Optional[float] = None
    currency: Optional[str] = None
    description: Optional[str] = None
    due_date: Optional[str] = None
    status: Optional[Literal["pending", "paid"]] = None
    deadline: Optional[str] = None
    installments: Optional[int] = Field(default=None, ge=1, le=120)
    installments_paid: Optional[int] = Field(default=None, ge=0, le=120)
    notes: Optional[str] = Field(default=None, max_length=1000)


def _check_installments(installments: Optional[int], paid: Optional[int]) -> None:
    if installments and paid and paid > installments:
        raise HTTPException(status_code=400, detail="Las cuotas pagadas no pueden superar el total de cuotas.")


PlanKind = Literal["fixed", "planned", "goals"]


class IncomeSchema(BaseModel):
    amount: float
    currency: str = "ARS"


class PlanItemSchema(BaseModel):
    name: str
    amount: float
    currency: str = "ARS"
    date: Optional[str] = None
    saved: float = 0.0
    installments: Optional[int] = Field(default=None, ge=1, le=120)
    due_day: Optional[int] = Field(default=None, ge=1, le=31)
    category: str = Field(default="", max_length=30)


class PaymentSchema(BaseModel):
    amount: Optional[float] = Field(default=None, ge=0)  # None = quitar el pago registrado


MONTH_PATTERN = r"^\d{4}-(0[1-9]|1[0-2])$"


class DebtMonthsSchema(BaseModel):
    months: Optional[int] = Field(default=None, ge=1, le=120)  # None = quitar del plan


class PlanItemUpdateSchema(BaseModel):
    name: Optional[str] = None
    amount: Optional[float] = None
    currency: Optional[str] = None
    date: Optional[str] = None
    saved: Optional[float] = None
    installments: Optional[int] = Field(default=None, ge=1, le=120)
    due_day: Optional[int] = Field(default=None, ge=1, le=31)  # null explícito = sin día de vencimiento
    category: Optional[str] = Field(default=None, max_length=30)


def load_wallet(uid: str) -> Category:
    data = get_db()["wallet"].find_one({"_id": uid})
    if data:
        return Category.from_dict(data)
    return Category("Mis Finanzas")


def save_wallet(uid: str, wallet: Category) -> None:
    data = wallet.to_dict()
    data["_id"] = uid
    get_db()["wallet"].replace_one({"_id": uid}, data, upsert=True)


def load_portfolio(uid: str) -> Portfolio:
    data = get_db()["investments"].find_one({"_id": uid})
    if data:
        return Portfolio.from_dict(data)
    return Portfolio()


def save_portfolio(uid: str, portfolio: Portfolio) -> None:
    data = portfolio.to_dict()
    data["_id"] = uid
    get_db()["investments"].replace_one({"_id": uid}, data, upsert=True)


@app.get("/api/report")
def get_report(month: Optional[str] = None, user: dict = CurrentUser):
    wallet = load_wallet(user["id"])
    if month:
        wallet = wallet.filter_by_month(month)
    return wallet.to_dict()


@app.post("/api/category")
def add_category(data: CategorySchema, user: dict = CurrentUser):
    wallet = load_wallet(user["id"])

    for cat in wallet.subcategories:
        if cat.name.lower() == data.name.lower():
            raise HTTPException(status_code=400, detail="La categoría ya existe")

    wallet.add_subcategory(Category(data.name, data.type))
    save_wallet(user["id"], wallet)
    return {"message": f"Categoría '{data.name}' creada con éxito"}


@app.post("/api/transaction")
def add_transaction(data: TransactionSchema, user: dict = CurrentUser):
    wallet = load_wallet(user["id"])

    target = None
    for cat in wallet.subcategories:
        if cat.name.lower() == data.category_name.lower():
            target = cat
            break

    if not target:
        raise HTTPException(
            status_code=404,
            detail=f"No existe la categoría '{data.category_name}'. Créala primero."
        )

    tx_date = data.date or datetime.now().strftime("%Y-%m-%d")
    target.add_transaction(Transaction(data.amount, data.description, tx_date))
    save_wallet(user["id"], wallet)
    return {"message": "Transacción guardada", "total_actual": wallet.get_total()}


@app.put("/api/transaction/{tx_id}")
def update_transaction(tx_id: str, data: TransactionUpdateSchema, user: dict = CurrentUser):
    wallet = load_wallet(user["id"])
    new_data = {k: v for k, v in data.dict().items() if v is not None and k != "category_name"}
    if not wallet.edit_transaction(tx_id, new_data):
        raise HTTPException(status_code=404, detail="Transacción no encontrada")
    if data.category_name:
        target = next((c for c in wallet.subcategories if c.name.lower() == data.category_name.lower()), None)
        if not target:
            raise HTTPException(status_code=404, detail=f"No existe la categoría '{data.category_name}'.")
        # Si ya está en esa categoría no se mueve (mantiene su lugar)
        if not any(t.id == tx_id for t in target.transactions):
            tx = wallet.pop_transaction(tx_id)
            target.add_transaction(tx)
    save_wallet(user["id"], wallet)
    return {"message": "Transacción actualizada"}


@app.delete("/api/transaction/{tx_id}")
def delete_transaction(tx_id: str, user: dict = CurrentUser):
    wallet = load_wallet(user["id"])
    if not wallet.delete_transaction(tx_id):
        raise HTTPException(status_code=404, detail="Transacción no encontrada")
    save_wallet(user["id"], wallet)
    return {"message": "Transacción eliminada"}


@app.get("/api/investments")
def get_investments(user: dict = CurrentUser):
    return load_portfolio(user["id"]).to_dict()


@app.post("/api/investments")
def add_investment(data: InvestmentSchema, user: dict = CurrentUser):
    portfolio = load_portfolio(user["id"])
    inv_date = data.date or datetime.now().strftime("%Y-%m-%d")
    portfolio.add_investment(Investment(
        data.ticker, data.name, data.type,
        data.quantity, data.purchase_price, inv_date
    ))
    save_portfolio(user["id"], portfolio)
    return {"message": "Inversión guardada"}


@app.put("/api/investments/{inv_id}")
def update_investment(inv_id: str, data: InvestmentSchema, user: dict = CurrentUser):
    portfolio = load_portfolio(user["id"])
    inv = portfolio.find_investment(inv_id)
    if not inv:
        raise HTTPException(status_code=404, detail="Inversión no encontrada")
    if data.quantity < inv.sold - 1e-8:
        raise HTTPException(status_code=400, detail=f"Ya vendiste {inv.sold:g} de esta compra: la cantidad no puede ser menor.")
    portfolio.edit_investment(inv_id, {k: v for k, v in data.model_dump().items() if v is not None})
    save_portfolio(user["id"], portfolio)
    return inv.to_dict()


class SaleSchema(BaseModel):
    quantity: float = Field(gt=0)
    price: float = Field(gt=0)  # por unidad, en la misma moneda que la compra
    date: Optional[str] = None  # por defecto, hoy


@app.post("/api/investments/{inv_id}/sales")
def add_sale(inv_id: str, data: SaleSchema, user: dict = CurrentUser):
    """Registra la venta de parte (o todo) de una compra puntual."""
    portfolio = load_portfolio(user["id"])
    inv = portfolio.find_investment(inv_id)
    if not inv:
        raise HTTPException(status_code=404, detail="Inversión no encontrada")
    if data.quantity > inv.remaining + 1e-8:
        raise HTTPException(status_code=400, detail=f"De esta compra te quedan {inv.remaining:g}: no puedes vender más.")
    sale_date = data.date or datetime.now().strftime("%Y-%m-%d")
    try:
        datetime.strptime(sale_date, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="Fecha inválida (formato AAAA-MM-DD).")
    sale = {"id": uuid.uuid4().hex, "date": sale_date, "quantity": data.quantity, "price": data.price}
    inv.sales.append(sale)
    save_portfolio(user["id"], portfolio)
    return sale


@app.delete("/api/investments/{inv_id}/sales/{sale_id}")
def delete_sale(inv_id: str, sale_id: str, user: dict = CurrentUser):
    portfolio = load_portfolio(user["id"])
    inv = portfolio.find_investment(inv_id)
    if not inv or not any(s["id"] == sale_id for s in inv.sales):
        raise HTTPException(status_code=404, detail="Venta no encontrada")
    inv.sales = [s for s in inv.sales if s["id"] != sale_id]
    save_portfolio(user["id"], portfolio)
    return {"message": "Venta eliminada"}


@app.delete("/api/investments/{inv_id}")
def delete_investment(inv_id: str, user: dict = CurrentUser):
    portfolio = load_portfolio(user["id"])
    if not portfolio.delete_investment(inv_id):
        raise HTTPException(status_code=404, detail="Inversión no encontrada")
    save_portfolio(user["id"], portfolio)
    return {"message": "Inversión eliminada"}


@app.get("/api/debts")
def get_debts(user: dict = CurrentUser):
    cursor = get_db()["debts"].find({"user_id": user["id"]}, {"_id": 0})
    return [Debt.from_dict(d).to_dict() for d in cursor]


@app.post("/api/debts")
def add_debt(data: DebtSchema, user: dict = CurrentUser):
    debt = Debt(
        data.creditor, data.amount, data.currency,
        data.description, data.due_date, data.status,
        deadline=data.deadline,
        installments=data.installments if (data.installments or 0) > 1 else None,
        installments_paid=data.installments_paid if (data.installments or 0) > 1 else 0,
        notes=data.notes.strip(),
    )
    _check_installments(debt.installments, debt.installments_paid)
    get_db()["debts"].insert_one({**debt.to_dict(), "user_id": user["id"]})
    return debt.to_dict()


@app.put("/api/debts/{debt_id}")
def update_debt(debt_id: str, data: DebtUpdateSchema, user: dict = CurrentUser):
    updates = {k: v for k, v in data.dict().items() if v is not None}
    if "notes" in updates:
        updates["notes"] = updates["notes"].strip()  # "" = borrar el comentario
    # deadline=null enviado explícitamente significa "sin vencimiento"
    if "deadline" in data.model_fields_set:
        updates["deadline"] = data.deadline
    # installments=null o 1 explícito = pago único (se borran las cuotas)
    if "installments" in data.model_fields_set and (data.installments or 0) <= 1:
        updates["installments"] = None
        updates["installments_paid"] = 0
    if "installments" in updates or "installments_paid" in updates:
        current = get_db()["debts"].find_one({"id": debt_id, "user_id": user["id"]}) or {}
        payments = current.get("payments") or []
        if "installments" in updates and updates["installments"] is None:
            # Sin cuotas, los pagos quedan como pagos sueltos
            updates["payments"] = [{k: v for k, v in p.items() if k not in ("installment", "expected")} for p in payments]
        elif updates.get("installments_paid", current.get("installments_paid") or 0) < recorded_installments(current):
            raise HTTPException(status_code=400, detail="Hay cuotas con un pago registrado: borra ese pago para descontarlas.")
        _check_installments(updates.get("installments", current.get("installments")),
                            updates.get("installments_paid", current.get("installments_paid", 0)))
    if not updates:
        raise HTTPException(status_code=400, detail="Sin cambios para aplicar")
    result = get_db()["debts"].update_one({"id": debt_id, "user_id": user["id"]}, {"$set": updates})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Deuda no encontrada")
    return {"message": "Deuda actualizada"}


class DebtPaymentSchema(BaseModel):
    amount: float = Field(gt=0)
    date: Optional[str] = None  # por defecto, hoy
    is_installment: bool = False  # True = es el pago de la próxima cuota


def recorded_installments(doc: dict) -> int:
    """Cuotas que tienen su pago registrado con el monto real."""
    return sum(1 for p in doc.get("payments") or [] if p.get("installment"))


def debt_paid_total(doc: dict) -> float:
    """Lo pagado de una deuda: pagos registrados + cuotas marcadas sin monto (cuentan por el valor de la cuota)."""
    n = doc.get("installments") or 0
    unrecorded = max(0, (doc.get("installments_paid") or 0) - recorded_installments(doc)) if n > 1 else 0
    from_installments = doc["amount"] / n * unrecorded if unrecorded else 0
    return from_installments + sum(p["amount"] for p in doc.get("payments") or [])


def status_after_undo(doc: dict) -> str:
    """Al deshacer un pago, una deuda saldada vuelve a pendiente si ya no cubre el total."""
    if doc.get("status") == "paid" and debt_paid_total(doc) < doc["amount"] - 0.01:
        return "pending"
    return doc.get("status", "pending")


@app.post("/api/debts/{debt_id}/payments")
def add_debt_payment(debt_id: str, data: DebtPaymentSchema, user: dict = CurrentUser):
    debts = get_db()["debts"]
    doc = debts.find_one({"id": debt_id, "user_id": user["id"]})
    if not doc:
        raise HTTPException(status_code=404, detail="Deuda no encontrada")
    pay_date = data.date or datetime.now().strftime("%Y-%m-%d")
    try:
        datetime.strptime(pay_date, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="Fecha inválida (formato AAAA-MM-DD).")
    payment = {"id": uuid.uuid4().hex, "date": pay_date, "amount": round(data.amount, 2)}
    updates = {}
    if data.is_installment:
        n, paid = doc.get("installments") or 0, doc.get("installments_paid") or 0
        if n <= 1 or paid >= n:
            raise HTTPException(status_code=400, detail="Esta deuda no tiene cuotas pendientes.")
        # expected: valor de la cuota al momento de pagar, para comparar aunque después se edite la deuda
        payment.update({"installment": paid + 1, "expected": round(doc["amount"] / n, 2)})
        doc["installments_paid"] = updates["installments_paid"] = paid + 1
    doc["payments"] = updates["payments"] = list(doc.get("payments") or []) + [payment]
    # Si con este pago se cubre el total, la deuda queda saldada
    if debt_paid_total(doc) >= doc["amount"] - 0.01:
        updates["status"] = "paid"
    debts.update_one({"id": debt_id, "user_id": user["id"]}, {"$set": updates})
    return {"payment": payment, "status": updates.get("status", doc.get("status", "pending"))}


@app.delete("/api/debts/{debt_id}/payments/{payment_id}")
def delete_debt_payment(debt_id: str, payment_id: str, user: dict = CurrentUser):
    debts = get_db()["debts"]
    doc = debts.find_one({"id": debt_id, "user_id": user["id"]})
    if not doc:
        raise HTTPException(status_code=404, detail="Deuda no encontrada")
    removed = next((p for p in doc.get("payments") or [] if p["id"] == payment_id), None)
    if not removed:
        raise HTTPException(status_code=404, detail="Pago no encontrado")
    doc["payments"] = [p for p in doc["payments"] if p["id"] != payment_id]
    if removed.get("installment"):
        # La cuota vuelve a estar pendiente y las posteriores se corren un lugar
        doc["installments_paid"] = max(0, (doc.get("installments_paid") or 0) - 1)
        for p in doc["payments"]:
            if (p.get("installment") or 0) > removed["installment"]:
                p["installment"] -= 1
    status = status_after_undo(doc)
    debts.update_one({"id": debt_id, "user_id": user["id"]}, {"$set": {
        "payments": doc["payments"], "installments_paid": doc.get("installments_paid") or 0, "status": status,
    }})
    return {"message": "Pago eliminado", "status": status}


@app.post("/api/debts/{debt_id}/installments/undo")
def undo_last_installment(debt_id: str, user: dict = CurrentUser):
    """Deshace la última cuota pagada, tenga o no un pago registrado."""
    debts = get_db()["debts"]
    doc = debts.find_one({"id": debt_id, "user_id": user["id"]})
    if not doc:
        raise HTTPException(status_code=404, detail="Deuda no encontrada")
    paid = doc.get("installments_paid") or 0
    if paid < 1:
        raise HTTPException(status_code=400, detail="No hay cuotas pagadas para deshacer.")
    doc["payments"] = [p for p in doc.get("payments") or [] if p.get("installment") != paid]
    doc["installments_paid"] = paid - 1
    status = status_after_undo(doc)
    debts.update_one({"id": debt_id, "user_id": user["id"]}, {"$set": {
        "payments": doc["payments"], "installments_paid": paid - 1, "status": status,
    }})
    return {"message": f"Cuota {paid} deshecha", "status": status}


@app.delete("/api/debts/{debt_id}")
def delete_debt(debt_id: str, user: dict = CurrentUser):
    result = get_db()["debts"].delete_one({"id": debt_id, "user_id": user["id"]})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Deuda no encontrada")
    return {"message": "Deuda eliminada"}


def load_plan(uid: str) -> BudgetPlan:
    data = get_db()["planning"].find_one({"_id": uid})
    if data:
        return BudgetPlan.from_dict(data)
    return BudgetPlan()


def save_plan(uid: str, plan: BudgetPlan) -> None:
    data = plan.to_dict()
    data["_id"] = uid
    get_db()["planning"].replace_one({"_id": uid}, data, upsert=True)


@app.get("/api/planning")
def get_planning(user: dict = CurrentUser):
    return load_plan(user["id"]).to_dict()


@app.put("/api/planning/income")
def update_income(data: IncomeSchema, user: dict = CurrentUser):
    plan = load_plan(user["id"])
    plan.monthly_income = data.amount
    plan.income_currency = data.currency
    save_plan(user["id"], plan)
    return {"message": "Ingreso actualizado"}


# Debe declararse antes de /api/planning/{kind}/{item_id} para que "debts" no caiga en esa ruta
@app.put("/api/planning/debts/{debt_id}")
def update_debt_months(debt_id: str, data: DebtMonthsSchema, user: dict = CurrentUser):
    plan = load_plan(user["id"])
    plan.set_debt_months(debt_id, data.months)
    save_plan(user["id"], plan)
    return {"message": "Plazo actualizado"}


@app.post("/api/planning/{kind}")
def add_plan_item(kind: PlanKind, data: PlanItemSchema, user: dict = CurrentUser):
    plan = load_plan(user["id"])
    item = PlanItem(data.name, data.amount, data.currency, data.date, data.saved, installments=data.installments,
                    due_day=data.due_day, category=data.category.strip())
    plan.add_item(kind, item)
    save_plan(user["id"], plan)
    return item.to_dict()


@app.put("/api/planning/{kind}/{item_id}")
def update_plan_item(kind: PlanKind, item_id: str, data: PlanItemUpdateSchema, user: dict = CurrentUser):
    plan = load_plan(user["id"])
    # exclude_unset: permite enviar date=null para borrar una fecha
    if not plan.edit_item(kind, item_id, data.dict(exclude_unset=True)):
        raise HTTPException(status_code=404, detail="Ítem no encontrado")
    save_plan(user["id"], plan)
    return {"message": "Ítem actualizado"}


@app.put("/api/planning/{kind}/{item_id}/payments/{month}")
def set_plan_payment(kind: PlanKind, item_id: str, month: str, data: PaymentSchema, user: dict = CurrentUser):
    """Cuánto se pagó realmente de un gasto en un mes (puede diferir del estimado)."""
    if not re.match(MONTH_PATTERN, month):
        raise HTTPException(status_code=400, detail="Mes inválido (formato AAAA-MM).")
    plan = load_plan(user["id"])
    if not plan.set_payment(kind, item_id, month, data.amount):
        raise HTTPException(status_code=404, detail="Ítem no encontrado")
    save_plan(user["id"], plan)
    return {"message": "Pago registrado" if data.amount is not None else "Pago quitado"}


@app.delete("/api/planning/{kind}/{item_id}")
def delete_plan_item(kind: PlanKind, item_id: str, user: dict = CurrentUser):
    plan = load_plan(user["id"])
    if not plan.delete_item(kind, item_id):
        raise HTTPException(status_code=404, detail="Ítem no encontrado")
    save_plan(user["id"], plan)
    return {"message": "Ítem eliminado"}
