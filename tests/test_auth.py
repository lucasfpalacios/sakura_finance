"""Tests de login, invitaciones, aislamiento de datos y perfil con Mongo en memoria (no toca la base real).
Correr desde la raíz:  .venv/bin/python tests/test_auth.py
Requiere: .venv/bin/pip install -r requirements-dev.txt
"""
import os
import sys
from datetime import datetime, timedelta, timezone

os.environ["JWT_SECRET"] = "test-secret-test-secret-test-secret-123"
os.environ["OWNER_EMAIL"] = "Owner@Example.com"
os.environ["GOOGLE_CLIENT_ID"] = "cid"
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import mongomock  # noqa: E402
import db  # noqa: E402

db._db = mongomock.MongoClient()["test"]
d = db._db
# Datos de la etapa sin usuarios: pasan al dueño en su primer login
d["wallet"].insert_one({"_id": "main_wallet", "name": "Mis Finanzas", "type": "expense", "transactions": [],
                        "subcategories": [{"name": "Comida", "type": "expense", "transactions": [], "subcategories": []}]})
d["investments"].insert_one({"_id": "main_portfolio", "investments": []})
d["planning"].insert_one({"_id": "main_plan", "monthly_income": 1000, "income_currency": "ARS"})
d["debts"].insert_many([{"id": "d1", "creditor": "Russo", "amount": 55, "currency": "USD"},
                        {"id": "d2", "creditor": "Martín", "amount": 726, "currency": "USD"}])

import google.oauth2.id_token as gid  # noqa: E402

GOOGLE = {
    "owner": {"sub": "g-owner", "email": "owner@example.com", "email_verified": True, "name": "Owner", "picture": "p"},
    "friend": {"sub": "g-friend", "email": "friend@example.com", "email_verified": True, "name": "Friend"},
    "stranger": {"sub": "g-str", "email": "str@example.com", "email_verified": True},
}


def fake_verify(cred, req, aud):
    assert aud == "cid"
    if cred not in GOOGLE:
        raise ValueError("bad")
    return GOOGLE[cred]


gid.verify_oauth2_token = fake_verify

import auth  # noqa: E402
import main  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

c = TestClient(main.app)


def H(t):
    return {"Authorization": f"Bearer {t}"}


def check(cond, msg):
    print(("OK   " if cond else "FAIL ") + msg)
    assert cond, msg


check(c.get("/api/health").json() == {"status": "ok"}, "health sin sesión")
check(c.get("/api/report").status_code == 401, "sin token -> 401")
check(c.get("/api/report", headers=H("basura")).status_code == 401, "token inválido -> 401")
check(c.post("/api/auth/google", json={"credential": "stranger"}).status_code == 403, "desconocido sin invitación -> 403")
check(c.post("/api/auth/google", json={"credential": "nope"}).status_code == 401, "credencial de Google inválida -> 401")

r = c.post("/api/auth/google", json={"credential": "owner"}).json()
otok = r["token"]
check(r["user"]["role"] == "owner", "dueño entra sin invitación (email sin importar mayúsculas)")
check(c.get("/api/report", headers=H(otok)).json()["subcategories"][0]["name"] == "Comida", "dueño recibe wallet anterior")
check(c.get("/api/planning", headers=H(otok)).json()["monthly_income"] == 1000, "dueño recibe planificación anterior")
check(len(c.get("/api/debts", headers=H(otok)).json()) == 2, "dueño recibe deudas anteriores")
check(d["wallet"].find_one({"_id": "main_wallet"}) is None, "documento anterior movido, no duplicado")
c.post("/api/auth/google", json={"credential": "owner"})
check(len(c.get("/api/debts", headers=H(otok)).json()) == 2, "segundo login no duplica")

inv = c.post("/api/invites", headers=H(otok)).json()
check(c.get(f"/api/invites/{inv['token']}/check").json()["valid"], "invitación válida")
r = c.post("/api/auth/google", json={"credential": "friend", "invite": inv["token"]}).json()
ftok = r["token"]
check(r["user"]["role"] == "user", "invitado crea cuenta con Google")
check(not c.get(f"/api/invites/{inv['token']}/check").json()["valid"], "invitación de un solo uso")
check(c.post("/api/invites", headers=H(ftok)).status_code == 403, "usuario común no genera invitaciones")

check(c.get("/api/debts", headers=H(ftok)).json() == [], "invitado arranca sin deudas")
check(c.put("/api/debts/d1", json={"amount": 1}, headers=H(ftok)).status_code == 404, "no edita deuda ajena")
check(c.delete("/api/debts/d1", headers=H(ftok)).status_code == 404, "no borra deuda ajena")
c.post("/api/category", json={"name": "Viajes"}, headers=H(ftok))
check([x["name"] for x in c.get("/api/report", headers=H(otok)).json()["subcategories"]] == ["Comida"], "wallet aislada por usuario")

inv2 = c.post("/api/invites", headers=H(otok)).json()
check(c.post("/api/auth/register", json={"email": "a@b.com", "password": "12345678"}).status_code == 403, "registro sin invitación -> 403")
check(c.post("/api/auth/register", json={"email": "a@b.com", "password": "secreta123", "invite": inv2["token"]}).status_code == 200, "registro con invitación")
check(c.post("/api/auth/login", json={"email": "a@b.com", "password": "mala"}).status_code == 401, "contraseña incorrecta -> 401")
check(c.post("/api/auth/login", json={"email": "A@b.com", "password": "secreta123"}).status_code == 200, "login con email y contraseña")

# Seguridad: nadie registra el email del dueño con contraseña
d["users"].delete_many({"role": "owner"})
auth._user_cache.clear()
now = datetime.now(timezone.utc)
d["invites"].insert_one({"token": "tok4", "created_by": "x", "created_at": now, "expires_at": now + timedelta(days=1)})
check(c.post("/api/auth/register", json={"email": "owner@example.com", "password": "12345678", "invite": "tok4"}).status_code == 403,
      "email del dueño no se registra con contraseña")

# Misma cuenta por email: Google + contraseña
r = c.post("/api/auth/google", json={"credential": "friend"}).json()
ft, fid = r["token"], r["user"]["id"]
check(c.put("/api/auth/password", json={"new_password": "nueva12345"}, headers=H(ft)).json()["user"]["has_password"], "cuenta Google agrega contraseña")
r = c.post("/api/auth/login", json={"email": "friend@example.com", "password": "nueva12345"}).json()
check(r["user"]["id"] == fid, "login por email = misma cuenta")
check(c.get("/api/auth/me", headers=H(ft)).json()["has_password"], "/me refleja la contraseña nueva (caché invalidada)")

# Perfil + caché del usuario
r = c.post("/api/auth/google", json={"credential": "owner"}).json()
t = r["token"]
c.get("/api/auth/me", headers=H(t))  # carga la caché
check(c.put("/api/auth/profile", json={"name": "  Lucas P  "}, headers=H(t)).json()["name"] == "Lucas P", "editar nombre")
check(c.get("/api/auth/me", headers=H(t)).json()["name"] == "Lucas P", "/me muestra el nombre nuevo enseguida (caché invalidada)")
pic = "data:image/jpeg;base64," + "A" * 1000
c.put("/api/auth/profile", json={"picture": pic}, headers=H(t))
c.post("/api/auth/google", json={"credential": "owner"})
check(c.get("/api/auth/me", headers=H(t)).json()["picture"] == pic, "Google no pisa la foto propia")
check(c.put("/api/auth/profile", json={"picture": "https://evil.com/x.png"}, headers=H(t)).status_code == 400, "foto que no es data URL -> 400")

# Deudas en cuotas
dq = c.post("/api/debts", json={"creditor": "Aguas Provinciales", "amount": 120000, "installments": 12, "installments_paid": 2}, headers=H(t)).json()
check(dq["installments"] == 12 and dq["installments_paid"] == 2, "deuda en 12 cuotas con 2 pagadas")
check(c.post("/api/debts", json={"creditor": "X", "amount": 10, "installments": 3, "installments_paid": 5}, headers=H(t)).status_code == 400, "pagadas > total -> 400")
check(c.post("/api/debts", json={"creditor": "X", "amount": 10, "installments": 0}, headers=H(t)).status_code == 422, "0 cuotas -> 422")
c.put(f"/api/debts/{dq['id']}", json={"installments_paid": 3}, headers=H(t))
got = [x for x in c.get("/api/debts", headers=H(t)).json() if x["id"] == dq["id"]][0]
check(got["installments_paid"] == 3 and got["installments"] == 12, "registrar una cuota pagada")
check(c.put(f"/api/debts/{dq['id']}", json={"installments_paid": 13}, headers=H(t)).status_code == 400, "editar pagadas > total -> 400")
c.put(f"/api/debts/{dq['id']}", json={"installments": None}, headers=H(t))
got = [x for x in c.get("/api/debts", headers=H(t)).json() if x["id"] == dq["id"]][0]
check(got["installments"] is None and got["installments_paid"] == 0, "quitar cuotas = pago único")
single = c.post("/api/debts", json={"creditor": "Y", "amount": 5}, headers=H(t)).json()
check(single["installments"] is None and single["installments_paid"] == 0, "deuda sin cuotas sigue igual")

# Comentario en deudas
dn = c.post("/api/debts", json={"creditor": "Aguas", "amount": 1000, "notes": "  Pedir factura en la oficina  "}, headers=H(t)).json()
check(dn["notes"] == "Pedir factura en la oficina", "deuda con comentario (sin espacios sobrantes)")
c.put(f"/api/debts/{dn['id']}", json={"notes": ""}, headers=H(t))
check([x for x in c.get("/api/debts", headers=H(t)).json() if x["id"] == dn["id"]][0]["notes"] == "", "borrar el comentario")
check(c.post("/api/debts", json={"creditor": "X", "amount": 1, "notes": "a" * 1001}, headers=H(t)).status_code == 422, "comentario de más de 1000 caracteres -> 422")

# Planificación: pago real de un gasto fijo
fx = c.post("/api/planning/fixed", json={"name": "Luz", "amount": 30000}, headers=H(t)).json()
check(fx["payments"] == {}, "gasto fijo arranca sin pagos")
c.put(f"/api/planning/fixed/{fx['id']}/payments/2026-12", json={"amount": 34500.5}, headers=H(t))
luz = [i for i in c.get("/api/planning", headers=H(t)).json()["fixed"] if i["id"] == fx["id"]][0]
check(luz["payments"] == {"2026-12": 34500.5} and luz["amount"] == 30000, "registrar pago real sin tocar el estimado")
c.put(f"/api/planning/fixed/{fx['id']}", json={"name": "Luz (Edesur)"}, headers=H(t))
luz = [i for i in c.get("/api/planning", headers=H(t)).json()["fixed"] if i["id"] == fx["id"]][0]
check(luz["payments"] == {"2026-12": 34500.5}, "editar el gasto conserva los pagos")
c.put(f"/api/planning/fixed/{fx['id']}/payments/2026-12", json={"amount": None}, headers=H(t))
check([i for i in c.get("/api/planning", headers=H(t)).json()["fixed"] if i["id"] == fx["id"]][0]["payments"] == {}, "quitar pago registrado")
check(c.put(f"/api/planning/fixed/{fx['id']}/payments/2026-13", json={"amount": 1}, headers=H(t)).status_code == 400, "mes inválido -> 400")
check(c.put(f"/api/planning/fixed/{fx['id']}/payments/2026-12", json={"amount": -1}, headers=H(t)).status_code == 422, "monto negativo -> 422")
check(c.put("/api/planning/fixed/noexiste/payments/2026-12", json={"amount": 1}, headers=H(t)).status_code == 404, "ítem inexistente -> 404")

# Pagos registrados en deudas
dp = c.post("/api/debts", json={"creditor": "Banco", "amount": 100000}, headers=H(t)).json()
r1 = c.post(f"/api/debts/{dp['id']}/payments", json={"amount": 30000, "date": "2026-12-01"}, headers=H(t)).json()
check(r1["status"] == "pending" and r1["payment"]["amount"] == 30000, "pago parcial queda pendiente")
check(c.post(f"/api/debts/{dp['id']}/payments", json={"amount": 0}, headers=H(t)).status_code == 422, "pago 0 -> 422")
check(c.post(f"/api/debts/{dp['id']}/payments", json={"amount": 10, "date": "01/12/2026"}, headers=H(t)).status_code == 400, "fecha mal formada -> 400")
r2 = c.post(f"/api/debts/{dp['id']}/payments", json={"amount": 70000}, headers=H(t)).json()
check(r2["status"] == "paid", "pagos que cubren el total -> saldada")
got = [x for x in c.get("/api/debts", headers=H(t)).json() if x["id"] == dp["id"]][0]
check(len(got["payments"]) == 2 and got["status"] == "paid", "historial de pagos guardado")
c.delete(f"/api/debts/{dp['id']}/payments/{r2['payment']['id']}", headers=H(t))
got = [x for x in c.get("/api/debts", headers=H(t)).json() if x["id"] == dp["id"]][0]
check(len(got["payments"]) == 1 and got["status"] == "pending", "borrar pago vuelve a pendiente")
check(c.delete(f"/api/debts/{dp['id']}/payments/noexiste", headers=H(t)).status_code == 404, "pago inexistente -> 404")
dc = c.post("/api/debts", json={"creditor": "Aguas", "amount": 120000, "installments": 12, "installments_paid": 11}, headers=H(t)).json()
check(c.post(f"/api/debts/{dc['id']}/payments", json={"amount": 10000}, headers=H(t)).json()["status"] == "paid", "cuotas pagadas + pago extra cubren el total -> saldada")

# Gastos fijos: día de vencimiento y categoría
gf = c.post("/api/planning/fixed", json={"name": "Internet", "amount": 25000, "due_day": 10, "category": "Servicios"}, headers=H(t)).json()
check(gf["due_day"] == 10 and gf["category"] == "Servicios", "gasto fijo con vencimiento y categoría")
check(c.post("/api/planning/fixed", json={"name": "X", "amount": 1, "due_day": 32}, headers=H(t)).status_code == 422, "día de vencimiento 32 -> 422")
c.put(f"/api/planning/fixed/{gf['id']}", json={"due_day": None, "category": "Hogar"}, headers=H(t))
gx = [i for i in c.get("/api/planning", headers=H(t)).json()["fixed"] if i["id"] == gf["id"]][0]
check(gx["due_day"] is None and gx["category"] == "Hogar" and gx["amount"] == 25000, "editar: quitar vencimiento y cambiar categoría")
old = [i for i in c.get("/api/planning", headers=H(t)).json()["fixed"] if i["name"] == "Luz (Edesur)"]
check(not old or (old[0]["due_day"] is None and old[0]["category"] == ""), "gastos viejos leen vencimiento y categoría vacíos")

# Mover un movimiento de categoría al editarlo
c.post("/api/category", json={"name": "Supermercado"}, headers=H(t))
c.post("/api/category", json={"name": "Comida2"}, headers=H(t))
c.post("/api/transaction", json={"amount": 5000, "description": "Coto", "category_name": "Comida2", "date": "2026-12-05"}, headers=H(t))
rep = c.get("/api/report", headers=H(t)).json()
txid = [x for x in rep["subcategories"] if x["name"] == "Comida2"][0]["transactions"][0]["id"]
mv = c.put(f"/api/transaction/{txid}", json={"category_name": "supermercado", "amount": 5500}, headers=H(t))
rep = c.get("/api/report", headers=H(t)).json()
cats = {x["name"]: x["transactions"] for x in rep["subcategories"]}
check(mv.status_code == 200 and cats["Comida2"] == [] and cats["Supermercado"][0]["id"] == txid and cats["Supermercado"][0]["amount"] == 5500,
      "editar: mueve a otra categoría (sin importar mayúsculas) y aplica el monto, mismo id")
check(c.put(f"/api/transaction/{txid}", json={"category_name": "NoExiste"}, headers=H(t)).status_code == 404, "categoría inexistente -> 404")
check([x for x in c.get("/api/report", headers=H(t)).json()["subcategories"] if x["name"] == "Supermercado"][0]["transactions"][0]["id"] == txid,
      "tras el error el movimiento sigue en su categoría")

# Cuotas con monto real y deshacer
def debt(did):
    return [x for x in c.get("/api/debts", headers=H(t)).json() if x["id"] == did][0]


def pay(did, amount, **kw):
    return c.post(f"/api/debts/{did}/payments", json={"amount": amount, **kw}, headers=H(t))


q = c.post("/api/debts", json={"creditor": "Martín", "amount": 726, "currency": "USD", "installments": 4}, headers=H(t)).json()["id"]
p1 = pay(q, 200, is_installment=True).json()["payment"]
check(p1["installment"] == 1 and p1["expected"] == 181.5 and debt(q)["installments_paid"] == 1, "pagar cuota guarda monto real y valor esperado")
check(main.debt_paid_total(debt(q)) == 200, "la cuota pagada no se descuenta dos veces")
p2 = pay(q, 150, is_installment=True).json()["payment"]
c.delete(f"/api/debts/{q}/payments/{p1['id']}", headers=H(t))
dq1 = debt(q)
check(dq1["installments_paid"] == 1 and dq1["payments"][0]["id"] == p2["id"] and dq1["payments"][0]["installment"] == 1, "borrar una cuota intermedia renumera las demás")
check(c.put(f"/api/debts/{q}", json={"installments_paid": 0}, headers=H(t)).status_code == 400, "no se bajan cuotas con pago registrado desde editar")
check(c.post(f"/api/debts/{q}/installments/undo", headers=H(t)).status_code == 200 and debt(q)["payments"] == [] and debt(q)["installments_paid"] == 0, "deshacer la última cuota borra su pago")
check(c.post(f"/api/debts/{q}/installments/undo", headers=H(t)).status_code == 400, "sin cuotas pagadas no hay nada que deshacer")
check(c.post(f"/api/debts/{q}/installments/undo", headers=H(ftok)).status_code == 404, "otro usuario no deshace cuotas ajenas")
old_q = c.post("/api/debts", json={"creditor": "Vieja", "amount": 1000, "installments": 2, "installments_paid": 1}, headers=H(t)).json()["id"]
pay(old_q, 400, is_installment=True)
check(debt(old_q)["status"] == "pending" and debt(old_q)["installments_paid"] == 2, "última cuota pagada de menos: sigue pendiente por la diferencia")
check(pay(old_q, 50, is_installment=True).status_code == 400, "no se pagan más cuotas que el total")
check(pay(old_q, 100).json()["status"] == "paid", "completar la diferencia salda la deuda")
c.post(f"/api/debts/{old_q}/installments/undo", headers=H(t))
check(debt(old_q)["status"] == "pending" and debt(old_q)["installments_paid"] == 1, "deshacer en una deuda saldada la vuelve a pendiente")
c.post(f"/api/debts/{old_q}/installments/undo", headers=H(t))
check(debt(old_q)["installments_paid"] == 0 and len(debt(old_q)["payments"]) == 1, "deshacer una cuota marcada sin monto no toca los pagos sueltos")
pay(old_q, 500, is_installment=True)
c.put(f"/api/debts/{old_q}", json={"installments": None}, headers=H(t))
check(all("installment" not in x for x in debt(old_q)["payments"]) and main.debt_paid_total(debt(old_q)) == 600, "quitar las cuotas conserva lo pagado")

# Inversiones: editar y vender parte de una compra
def invs():
    return c.get("/api/investments", headers=H(t)).json()["investments"]


buy = {"ticker": "USD", "name": "Dólar", "type": "dolar", "quantity": 291, "purchase_price": 1635, "date": "2026-12-01"}
c.post("/api/investments", json=buy, headers=H(t))
iid = invs()[-1]["id"]
check(invs()[-1]["sales"] == [], "una compra arranca sin ventas")
sl = c.post(f"/api/investments/{iid}/sales", json={"quantity": 100, "price": 1700, "date": "2026-12-10"}, headers=H(t)).json()
check(invs()[-1]["quantity"] == 291 and invs()[-1]["sales"][0]["price"] == 1700, "vender guarda la venta sin tocar lo comprado")
check(c.post(f"/api/investments/{iid}/sales", json={"quantity": 191.5, "price": 1700}, headers=H(t)).status_code == 400, "no se vende más de lo que queda")
check(c.post(f"/api/investments/{iid}/sales", json={"quantity": 191, "price": 1650}, headers=H(t)).status_code == 200, "vender justo lo que queda")
check(c.post(f"/api/investments/{iid}/sales", json={"quantity": 0, "price": 1}, headers=H(t)).status_code == 422, "venta de 0 -> 422")
check(c.put(f"/api/investments/{iid}", json={**buy, "quantity": 200}, headers=H(t)).status_code == 400, "no se edita la compra por debajo de lo vendido")
check(c.put(f"/api/investments/{iid}", json={**buy, "purchase_price": 1600}, headers=H(t)).status_code == 200 and invs()[-1]["purchase_price"] == 1600 and len(invs()[-1]["sales"]) == 2, "editar la compra conserva las ventas")
check(c.delete(f"/api/investments/{iid}/sales/{sl['id']}", headers=H(t)).status_code == 200 and len(invs()[-1]["sales"]) == 1, "borrar una venta")
check(c.post(f"/api/investments/{iid}/sales", json={"quantity": 1, "price": 1}, headers=H(ftok)).status_code == 404, "otro usuario no vende inversiones ajenas")

# Usuario borrado: la caché vence y deja de tener acceso
uid = r["user"]["id"]
d["users"].delete_one({"id": uid})
auth._user_cache[uid] = (0, auth._user_cache[uid][1])  # simula que pasaron 60 s
check(c.get("/api/auth/me", headers=H(t)).status_code == 401, "usuario borrado pierde acceso al vencer la caché")

print("\nAUTH OK")
