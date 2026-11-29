"""KostHub — REST API backend.

Flask menyajikan frontend statis sekaligus API JSON pada origin yang sama,
sehingga komunikasi frontend-backend memakai HTTP tanpa masalah CORS.
Seluruh state disimpan di memori (lihat store.py); tidak ada database.
"""

from __future__ import annotations

import os
import re
import secrets
from datetime import date
from functools import wraps

from flask import Flask, jsonify, request
from werkzeug.security import check_password_hash, generate_password_hash

import store

app = Flask(__name__, static_folder="../frontend", static_url_path="")
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0  # aset statis selalu segar saat demo

BULAN_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
TIPE_KAMAR = ("Standard", "Deluxe", "Premium")
STATUS_KAMAR = ("kosong", "terisi")
STATUS_PENGHUNI = ("aktif", "non-aktif")
STATUS_BAYAR = ("lunas", "belum")


# --------------------------------------------------------------------------
# Utilitas request/response
# --------------------------------------------------------------------------
def error(message: str, code: int):
    return jsonify({"error": message}), code


def body() -> dict:
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def text(data: dict, key: str, *, required: bool = True) -> str:
    value = data.get(key)
    if value is None:
        if required:
            raise ValueError(f"Field '{key}' wajib diisi.")
        return ""
    value = str(value).strip()
    if required and not value:
        raise ValueError(f"Field '{key}' tidak boleh kosong.")
    return value


def integer(data: dict, key: str, *, required: bool = True, minimum: int = 1) -> int | None:
    value = data.get(key)
    if value in (None, ""):
        if required:
            raise ValueError(f"Field '{key}' wajib diisi.")
        return None
    try:
        number = int(value)
    except (TypeError, ValueError):
        raise ValueError(f"Field '{key}' harus berupa angka.") from None
    if number < minimum:
        raise ValueError(f"Field '{key}' minimal {minimum}.")
    return number


def current_user() -> dict | None:
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        return None
    user_id = store.TOKENS.get(header.removeprefix("Bearer ").strip())
    return store.find(store.USERS, user_id) if user_id else None


def auth_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        if current_user() is None:
            return error("Sesi tidak valid. Silakan login kembali.", 401)
        return view(*args, **kwargs)

    return wrapper


def public_user(user: dict) -> dict:
    return {key: user[key] for key in ("id", "nama", "email", "role")}


# --------------------------------------------------------------------------
# Autentikasi
# --------------------------------------------------------------------------
@app.post("/api/auth/register")
def register():
    data = body()
    try:
        nama = text(data, "nama")
        email = text(data, "email").lower()
        password = text(data, "password")
    except ValueError as exc:
        return error(str(exc), 400)
    if "@" not in email:
        return error("Format email tidak valid.", 400)
    if len(password) < 6:
        return error("Password minimal 6 karakter.", 400)
    if any(user["email"] == email for user in store.USERS):
        return error("Email sudah terdaftar.", 409)

    with store.LOCK:
        user = {
            "id": store.next_id(store.USERS),
            "nama": nama,
            "email": email,
            "password_hash": generate_password_hash(password),
            "role": "admin",
        }
        store.USERS.append(user)
    return jsonify(public_user(user)), 201


@app.post("/api/auth/login")
def login():
    data = body()
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    user = next((u for u in store.USERS if u["email"] == email), None)
    if user is None or not check_password_hash(user["password_hash"], password):
        return error("Email atau password salah.", 401)

    token = secrets.token_urlsafe(24)
    with store.LOCK:
        store.TOKENS[token] = user["id"]
    return jsonify({"token": token, "user": public_user(user)})


@app.post("/api/auth/logout")
@auth_required
def logout():
    token = request.headers["Authorization"].removeprefix("Bearer ").strip()
    store.TOKENS.pop(token, None)
    return jsonify({"message": "Logout berhasil."})


@app.get("/api/auth/me")
@auth_required
def me():
    return jsonify(public_user(current_user()))


# --------------------------------------------------------------------------
# Dashboard
# --------------------------------------------------------------------------
@app.get("/api/dashboard")
@auth_required
def dashboard():
    bulan = date.today().strftime("%Y-%m")
    aktif = [p for p in store.PENGHUNI if p["status"] == "aktif"]
    terisi = sum(1 for k in store.KAMAR if k["status"] == "terisi")
    pendapatan = sum(
        b["jumlah"]
        for b in store.PEMBAYARAN
        if b["bulan"] == bulan and b["status"] == "lunas"
    )
    belum = [
        {
            **b,
            "nama": next(
                (p["nama"] for p in store.PENGHUNI if p["id"] == b["penghuni_id"]),
                "-",
            ),
        }
        for b in store.PEMBAYARAN
        if b["status"] == "belum"
    ]
    per_tipe = []
    for tipe in TIPE_KAMAR:
        rooms = [k for k in store.KAMAR if k["tipe"] == tipe]
        per_tipe.append(
            {
                "tipe": tipe,
                "total": len(rooms),
                "terisi": sum(1 for k in rooms if k["status"] == "terisi"),
            }
        )
    return jsonify(
        {
            "bulan": bulan,
            "total_kamar": len(store.KAMAR),
            "kamar_terisi": terisi,
            "kamar_kosong": len(store.KAMAR) - terisi,
            "penghuni_aktif": len(aktif),
            "pendapatan_bulan": pendapatan,
            "tagihan_belum": belum,
            "per_tipe": per_tipe,
        }
    )


# --------------------------------------------------------------------------
# Kamar
# --------------------------------------------------------------------------
def validate_kamar(data: dict, *, creating: bool) -> dict:
    nomor = text(data, "nomor")
    if not nomor:
        raise ValueError("Nomor kamar wajib diisi.")
    tipe = text(data, "tipe")
    if tipe not in TIPE_KAMAR:
        raise ValueError(f"Tipe kamar harus salah satu dari {', '.join(TIPE_KAMAR)}.")
    harga = integer(data, "harga_bulanan", minimum=100_000)
    fasilitas = text(data, "fasilitas", required=False)
    status = str(data.get("status") or ("kosong" if creating else "")).strip()
    if status not in STATUS_KAMAR:
        raise ValueError("Status kamar harus 'kosong' atau 'terisi'.")
    return {
        "nomor": nomor,
        "tipe": tipe,
        "harga_bulanan": harga,
        "fasilitas": fasilitas,
        "status": status,
    }


@app.get("/api/kamar")
@auth_required
def list_kamar():
    q = request.args.get("q", "").strip().lower()
    status = request.args.get("status", "").strip()
    rows = store.KAMAR
    if q:
        rows = [k for k in rows if q in k["nomor"].lower() or q in k["tipe"].lower()]
    if status in STATUS_KAMAR:
        rows = [k for k in rows if k["status"] == status]
    return jsonify(rows)


@app.post("/api/kamar")
@auth_required
def create_kamar():
    try:
        payload = validate_kamar(body(), creating=True)
    except ValueError as exc:
        return error(str(exc), 400)
    if any(k["nomor"].lower() == payload["nomor"].lower() for k in store.KAMAR):
        return error("Nomor kamar sudah dipakai.", 409)
    with store.LOCK:
        kamar = {"id": store.next_id(store.KAMAR), **payload}
        store.KAMAR.append(kamar)
    return jsonify(kamar), 201


@app.get("/api/kamar/<int:kamar_id>")
@auth_required
def get_kamar(kamar_id: int):
    kamar = store.find(store.KAMAR, kamar_id)
    if kamar is None:
        return error("Kamar tidak ditemukan.", 404)
    return jsonify(kamar)


@app.put("/api/kamar/<int:kamar_id>")
@auth_required
def update_kamar(kamar_id: int):
    kamar = store.find(store.KAMAR, kamar_id)
    if kamar is None:
        return error("Kamar tidak ditemukan.", 404)
    try:
        payload = validate_kamar(body(), creating=False)
    except ValueError as exc:
        return error(str(exc), 400)
    if any(
        k["id"] != kamar_id and k["nomor"].lower() == payload["nomor"].lower()
        for k in store.KAMAR
    ):
        return error("Nomor kamar sudah dipakai.", 409)
    if payload["status"] == "kosong" and any(
        p["status"] == "aktif" and p["kamar_id"] == kamar_id for p in store.PENGHUNI
    ):
        return error("Kamar masih ditempati penghuni aktif.", 409)
    with store.LOCK:
        kamar.update(payload)
    return jsonify(kamar)


@app.delete("/api/kamar/<int:kamar_id>")
@auth_required
def delete_kamar(kamar_id: int):
    kamar = store.find(store.KAMAR, kamar_id)
    if kamar is None:
        return error("Kamar tidak ditemukan.", 404)
    if any(p["status"] == "aktif" and p["kamar_id"] == kamar_id for p in store.PENGHUNI):
        return error("Kamar tidak bisa dihapus selama masih ditempati.", 409)
    with store.LOCK:
        store.KAMAR.remove(kamar)
    return jsonify({"message": "Kamar dihapus."})


# --------------------------------------------------------------------------
# Penghuni
# --------------------------------------------------------------------------
def release_room(kamar_id: int | None) -> None:
    if kamar_id is None:
        return
    still_occupied = any(
        p["status"] == "aktif" and p["kamar_id"] == kamar_id for p in store.PENGHUNI
    )
    room = store.find(store.KAMAR, kamar_id)
    if room and not still_occupied:
        room["status"] = "kosong"


@app.get("/api/penghuni")
@auth_required
def list_penghuni():
    q = request.args.get("q", "").strip().lower()
    status = request.args.get("status", "").strip()
    rows = store.PENGHUNI
    if q:
        rows = [
            p
            for p in rows
            if q in p["nama"].lower()
            or q in p["nim"].lower()
            or q in str(p["no_hp"]).lower()
        ]
    if status in STATUS_PENGHUNI:
        rows = [p for p in rows if p["status"] == status]
    return jsonify(rows)


@app.post("/api/penghuni")
@auth_required
def create_penghuni():
    data = body()
    try:
        nama = text(data, "nama")
        nim = text(data, "nim", required=False)
        no_hp = text(data, "no_hp", required=False)
        kamar_id = integer(data, "kamar_id", required=False)
    except ValueError as exc:
        return error(str(exc), 400)

    if kamar_id is not None:
        kamar = store.find(store.KAMAR, kamar_id)
        if kamar is None:
            return error("Kamar yang dipilih tidak ditemukan.", 400)
        if kamar["status"] != "kosong":
            return error("Kamar sudah terisi. Pilih kamar lain.", 409)

    with store.LOCK:
        penghuni = {
            "id": store.next_id(store.PENGHUNI),
            "nama": nama,
            "nim": nim,
            "no_hp": no_hp,
            "kamar_id": kamar_id,
            "tanggal_masuk": str(data.get("tanggal_masuk") or date.today().isoformat()),
            "status": "aktif",
        }
        store.PENGHUNI.append(penghuni)
        if kamar_id is not None:
            store.find(store.KAMAR, kamar_id)["status"] = "terisi"
    return jsonify(penghuni), 201


@app.get("/api/penghuni/<int:penghuni_id>")
@auth_required
def get_penghuni(penghuni_id: int):
    penghuni = store.find(store.PENGHUNI, penghuni_id)
    if penghuni is None:
        return error("Penghuni tidak ditemukan.", 404)
    return jsonify(penghuni)


@app.put("/api/penghuni/<int:penghuni_id>")
@auth_required
def update_penghuni(penghuni_id: int):
    penghuni = store.find(store.PENGHUNI, penghuni_id)
    if penghuni is None:
        return error("Penghuni tidak ditemukan.", 404)
    data = body()
    try:
        nama = text(data, "nama")
        nim = text(data, "nim", required=False)
        no_hp = text(data, "no_hp", required=False)
        kamar_id = integer(data, "kamar_id", required=False)
        status = str(data.get("status") or penghuni["status"]).strip()
    except ValueError as exc:
        return error(str(exc), 400)
    if status not in STATUS_PENGHUNI:
        return error("Status penghuni tidak valid.", 400)

    old_room = penghuni["kamar_id"]
    if kamar_id is not None and kamar_id != old_room:
        kamar = store.find(store.KAMAR, kamar_id)
        if kamar is None:
            return error("Kamar yang dipilih tidak ditemukan.", 400)
        if kamar["status"] != "kosong":
            return error("Kamar sudah terisi. Pilih kamar lain.", 409)

    with store.LOCK:
        if kamar_id != old_room:
            penghuni["kamar_id"] = kamar_id
            release_room(old_room)
            if kamar_id is not None:
                store.find(store.KAMAR, kamar_id)["status"] = "terisi"
        penghuni.update(
            {
                "nama": nama,
                "nim": nim,
                "no_hp": no_hp,
                "status": status,
                "tanggal_masuk": str(
                    data.get("tanggal_masuk") or penghuni["tanggal_masuk"]
                ),
            }
        )
        if status == "non-aktif":
            room_to_release = penghuni["kamar_id"]
            penghuni["kamar_id"] = None
            release_room(room_to_release)
    return jsonify(penghuni)


@app.delete("/api/penghuni/<int:penghuni_id>")
@auth_required
def delete_penghuni(penghuni_id: int):
    penghuni = store.find(store.PENGHUNI, penghuni_id)
    if penghuni is None:
        return error("Penghuni tidak ditemukan.", 404)
    if penghuni["status"] == "aktif":
        return error("Check-out penghuni sebelum menghapus datanya.", 409)
    with store.LOCK:
        room = penghuni["kamar_id"]
        store.PENGHUNI.remove(penghuni)
        release_room(room)
        store.PEMBAYARAN[:] = [
            b for b in store.PEMBAYARAN if b["penghuni_id"] != penghuni_id
        ]
    return jsonify({"message": "Penghuni dan riwayat pembayarannya dihapus."})


@app.post("/api/penghuni/<int:penghuni_id>/checkout")
@auth_required
def checkout(penghuni_id: int):
    penghuni = store.find(store.PENGHUNI, penghuni_id)
    if penghuni is None:
        return error("Penghuni tidak ditemukan.", 404)
    if penghuni["status"] != "aktif":
        return error("Penghuni sudah non-aktif.", 409)
    with store.LOCK:
        room = penghuni["kamar_id"]
        penghuni["status"] = "non-aktif"
        penghuni["kamar_id"] = None
        release_room(room)
    return jsonify(penghuni)


# --------------------------------------------------------------------------
# Pembayaran
# --------------------------------------------------------------------------
@app.get("/api/pembayaran")
@auth_required
def list_pembayaran():
    q = request.args.get("bulan", "").strip()
    status = request.args.get("status", "").strip()
    rows = store.PEMBAYARAN
    if q:
        rows = [b for b in rows if b["bulan"] == q]
    if status in STATUS_BAYAR:
        rows = [b for b in rows if b["status"] == status]
    return jsonify(rows)


def validate_pembayaran(data: dict) -> dict:
    penghuni_id = integer(data, "penghuni_id")
    if store.find(store.PENGHUNI, penghuni_id) is None:
        raise ValueError("Penghuni tidak ditemukan.")
    bulan = text(data, "bulan")
    if not BULAN_RE.match(bulan):
        raise ValueError("Format bulan harus YYYY-MM.")
    jumlah = integer(data, "jumlah", minimum=1)
    status = str(data.get("status") or "belum").strip()
    if status not in STATUS_BAYAR:
        raise ValueError("Status pembayaran harus 'lunas' atau 'belum'.")
    tanggal = str(data.get("tanggal_bayar") or "").strip() or None
    if status == "lunas" and tanggal is None:
        tanggal = date.today().isoformat()
    if status == "belum":
        tanggal = None
    return {
        "penghuni_id": penghuni_id,
        "bulan": bulan,
        "jumlah": jumlah,
        "tanggal_bayar": tanggal,
        "status": status,
    }


@app.post("/api/pembayaran")
@auth_required
def create_pembayaran():
    try:
        payload = validate_pembayaran(body())
    except ValueError as exc:
        return error(str(exc), 400)
    if any(
        b["penghuni_id"] == payload["penghuni_id"] and b["bulan"] == payload["bulan"]
        for b in store.PEMBAYARAN
    ):
        return error("Tagihan penghuni untuk bulan itu sudah ada.", 409)
    with store.LOCK:
        pembayaran = {"id": store.next_id(store.PEMBAYARAN), **payload}
        store.PEMBAYARAN.append(pembayaran)
    return jsonify(pembayaran), 201


@app.get("/api/pembayaran/<int:pembayaran_id>")
@auth_required
def get_pembayaran(pembayaran_id: int):
    pembayaran = store.find(store.PEMBAYARAN, pembayaran_id)
    if pembayaran is None:
        return error("Pembayaran tidak ditemukan.", 404)
    return jsonify(pembayaran)


@app.put("/api/pembayaran/<int:pembayaran_id>")
@auth_required
def update_pembayaran(pembayaran_id: int):
    pembayaran = store.find(store.PEMBAYARAN, pembayaran_id)
    if pembayaran is None:
        return error("Pembayaran tidak ditemukan.", 404)
    try:
        payload = validate_pembayaran(body())
    except ValueError as exc:
        return error(str(exc), 400)
    duplicate = any(
        b["id"] != pembayaran_id
        and b["penghuni_id"] == payload["penghuni_id"]
        and b["bulan"] == payload["bulan"]
        for b in store.PEMBAYARAN
    )
    if duplicate:
        return error("Tagihan penghuni untuk bulan itu sudah ada.", 409)
    with store.LOCK:
        pembayaran.update(payload)
    return jsonify(pembayaran)


@app.delete("/api/pembayaran/<int:pembayaran_id>")
@auth_required
def delete_pembayaran(pembayaran_id: int):
    pembayaran = store.find(store.PEMBAYARAN, pembayaran_id)
    if pembayaran is None:
        return error("Pembayaran tidak ditemukan.", 404)
    with store.LOCK:
        store.PEMBAYARAN.remove(pembayaran)
    return jsonify({"message": "Pembayaran dihapus."})


@app.post("/api/pembayaran/<int:pembayaran_id>/bayar")
@auth_required
def bayar(pembayaran_id: int):
    pembayaran = store.find(store.PEMBAYARAN, pembayaran_id)
    if pembayaran is None:
        return error("Pembayaran tidak ditemukan.", 404)
    with store.LOCK:
        pembayaran["status"] = "lunas"
        pembayaran["tanggal_bayar"] = date.today().isoformat()
    return jsonify(pembayaran)


@app.post("/api/tagihan/rekap")
@auth_required
def rekap_tagihan():
    bulan = str(body().get("bulan") or date.today().strftime("%Y-%m")).strip()
    if not BULAN_RE.match(bulan):
        return error("Format bulan harus YYYY-MM.", 400)

    created = []
    with store.LOCK:
        for penghuni in store.PENGHUNI:
            if penghuni["status"] != "aktif" or penghuni["kamar_id"] is None:
                continue
            if any(
                b["penghuni_id"] == penghuni["id"] and b["bulan"] == bulan
                for b in store.PEMBAYARAN
            ):
                continue
            kamar = store.find(store.KAMAR, penghuni["kamar_id"])
            if kamar is None:
                continue
            pembayaran = {
                "id": store.next_id(store.PEMBAYARAN),
                "penghuni_id": penghuni["id"],
                "bulan": bulan,
                "jumlah": kamar["harga_bulanan"],
                "tanggal_bayar": None,
                "status": "belum",
            }
            store.PEMBAYARAN.append(pembayaran)
            created.append(pembayaran)
    return jsonify({"bulan": bulan, "dibuat": len(created), "data": created}), 201


# --------------------------------------------------------------------------
# Frontend statis + health check
# --------------------------------------------------------------------------
@app.get("/api/health")
def health():
    return jsonify({"status": "ok", "service": "kosthub-api", "version": "1.0.0"})


@app.get("/")
def index():
    return app.send_static_file("index.html")


@app.errorhandler(404)
def not_found(_):
    if request.path.startswith("/api/"):
        return error("Endpoint tidak ditemukan.", 404)
    return app.send_static_file("index.html")


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "8000")))
