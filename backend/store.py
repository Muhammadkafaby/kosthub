"""Penyimpanan in-memory KostHub.

Tidak ada database pada proyek ini. Semua data adalah list of dict Python
yang di-seed di bawah dan hidup selama proses backend berjalan. Modul ini
adalah satu-satunya tempat yang menyentuh struktur data, sehingga kontrak API
tetap sama bila kelak data dipindahkan ke database.
"""

from __future__ import annotations

import threading

from werkzeug.security import generate_password_hash

LOCK = threading.RLock()

KAMAR: list[dict] = [
    {
        "id": 1,
        "nomor": "A-101",
        "tipe": "Standard",
        "harga_bulanan": 750_000,
        "fasilitas": "Kasur, lemari, wifi",
        "status": "terisi",
    },
    {
        "id": 2,
        "nomor": "A-102",
        "tipe": "Standard",
        "harga_bulanan": 750_000,
        "fasilitas": "Kasur, lemari, wifi",
        "status": "kosong",
    },
    {
        "id": 3,
        "nomor": "B-201",
        "tipe": "Deluxe",
        "harga_bulanan": 1_100_000,
        "fasilitas": "AC, kamar mandi dalam, wifi",
        "status": "terisi",
    },
    {
        "id": 4,
        "nomor": "B-202",
        "tipe": "Deluxe",
        "harga_bulanan": 1_100_000,
        "fasilitas": "AC, kamar mandi dalam, wifi",
        "status": "kosong",
    },
    {
        "id": 5,
        "nomor": "C-301",
        "tipe": "Premium",
        "harga_bulanan": 1_650_000,
        "fasilitas": "AC, kamar mandi dalam, dapur bersama, wifi",
        "status": "terisi",
    },
    {
        "id": 6,
        "nomor": "C-302",
        "tipe": "Premium",
        "harga_bulanan": 1_650_000,
        "fasilitas": "AC, kamar mandi dalam, dapur bersama, wifi",
        "status": "kosong",
    },
]

PENGHUNI: list[dict] = [
    {
        "id": 1,
        "nama": "Rina Kartika",
        "nim": "103012500011",
        "no_hp": "081234567801",
        "kamar_id": 1,
        "tanggal_masuk": "2026-08-01",
        "status": "aktif",
    },
    {
        "id": 2,
        "nama": "Bagas Pratama",
        "nim": "103012500024",
        "no_hp": "081234567802",
        "kamar_id": 3,
        "tanggal_masuk": "2026-08-15",
        "status": "aktif",
    },
    {
        "id": 3,
        "nama": "Nadia Putri",
        "nim": "103012500037",
        "no_hp": "081234567803",
        "kamar_id": 5,
        "tanggal_masuk": "2026-09-01",
        "status": "aktif",
    },
    {
        "id": 4,
        "nama": "Yoga Saputra",
        "nim": "103012500042",
        "no_hp": "081234567804",
        "kamar_id": None,
        "tanggal_masuk": "2026-07-01",
        "status": "non-aktif",
    },
]

PEMBAYARAN: list[dict] = [
    {
        "id": 1,
        "penghuni_id": 1,
        "bulan": "2026-10",
        "jumlah": 750_000,
        "tanggal_bayar": "2026-10-05",
        "status": "lunas",
    },
    {
        "id": 2,
        "penghuni_id": 2,
        "bulan": "2026-10",
        "jumlah": 1_100_000,
        "tanggal_bayar": "2026-10-06",
        "status": "lunas",
    },
    {
        "id": 3,
        "penghuni_id": 3,
        "bulan": "2026-10",
        "jumlah": 1_650_000,
        "tanggal_bayar": None,
        "status": "belum",
    },
    {
        "id": 4,
        "penghuni_id": 1,
        "bulan": "2026-11",
        "jumlah": 750_000,
        "tanggal_bayar": "2026-11-03",
        "status": "lunas",
    },
    {
        "id": 5,
        "penghuni_id": 2,
        "bulan": "2026-11",
        "jumlah": 1_100_000,
        "tanggal_bayar": None,
        "status": "belum",
    },
    {
        "id": 6,
        "penghuni_id": 3,
        "bulan": "2026-11",
        "jumlah": 1_650_000,
        "tanggal_bayar": None,
        "status": "belum",
    },
]

USERS: list[dict] = [
    {
        "id": 1,
        "nama": "Pengelola",
        "email": "admin@kosthub.id",
        "password_hash": generate_password_hash("admin123"),
        "role": "admin",
    }
]

# token -> user_id. Token hilang saat proses berhenti (demo, tanpa database).
TOKENS: dict[str, int] = {}


def next_id(rows: list[dict]) -> int:
    """ID berikutnya = maksimum ID yang ada + 1."""
    return max((row["id"] for row in rows), default=0) + 1


def find(rows: list[dict], row_id: int) -> dict | None:
    return next((row for row in rows if row["id"] == row_id), None)
