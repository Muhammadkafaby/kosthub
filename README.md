# KostHub

KostHub adalah aplikasi web pengelolaan kos-kosan untuk menggantikan pencatatan manual kamar, penghuni, dan pembayaran. Pengelola dapat melihat ketersediaan kamar, mencatat check-in/check-out penghuni, menerbitkan tagihan bulanan, serta memantau pendapatan dan tunggakan dari satu dashboard.

## Teknologi

- **Backend:** Flask 3, REST API JSON, satu origin dengan frontend.
- **Frontend:** HTML, CSS, dan JavaScript murni tanpa framework.
- **Penyimpanan:** list of dict Python di memori (*in-memory JSON store*), tanpa database.
- **Produksi:** Nginx (port 80) sebagai reverse proxy ke Gunicorn 1 proses, 8 thread (gthread) pada port 8000, dikelola systemd.

Satu proses Gunicorn disengaja: penyimpanan in-memory dan tabel token bersifat per-proses, sedangkan thread berbagi state yang sama.

Semua data di-*seed* saat proses backend mulai dan kembali ke kondisi awal setiap kali server dijalankan ulang. Perilaku ini disengaja untuk demonstrasi mata kuliah, bukan untuk data produksi.

## Fitur

- Registrasi dan login dengan token Bearer, logout, dan sesi tersimpan di `localStorage`.
- CRUD kamar, penghuni, dan pembayaran.
- Check-in (penghuni menempati kamar) dan check-out (kamar kembali kosong).
- Rekap tagihan bulanan otomatis untuk seluruh penghuni aktif.
- Penandaan pembayaran lunas.
- Dashboard: total kamar, kamar terisi/kosong, penghuni aktif, pendapatan bulan berjalan, tunggakan, dan okupansi per tipe kamar.
- Pencarian dan filter daftar kamar, penghuni, serta pembayaran.
- Antarmuka responsif untuk desktop dan ponsel.

## Struktur Repositori

```text
kosthub/
├── backend/
│   ├── app.py              # REST API + penyajian frontend statis
│   └── store.py            # data in-memory dan seed
├── frontend/
│   ├── index.html
│   ├── css/styles.css
│   └── js/app.js
├── docs/
│   └── figures/
│       ├── 01-login.png … 06-form-kamar.png
│       ├── arch-current.svg
│       └── arch-target.svg
├── scripts/
│   ├── setup-ec2.sh        # provisioning Amazon Linux 2023
│   └── healthcheck.sh      # pemeriksaan endpoint
├── requirements.txt
├── .gitignore
└── README.md
```

## Menjalankan Secara Lokal

```bash
python -m venv .venv
```

Aktifkan virtualenv:

```bash
# Windows PowerShell
.venv\Scripts\Activate.ps1

# Windows cmd
.venv\Scripts\activate.bat

# Linux/macOS
source .venv/bin/activate
```

```bash
pip install -r requirements.txt
python backend/app.py
```

Buka <http://127.0.0.1:8000>.

Login demo:

```text
Email    : admin@kosthub.id
Password : admin123
```

`gunicorn` hanya dipakai sebagai server produksi di Linux; server pengembangan lokal memakai Flask.

## API

Autentikasi memakai header `Authorization: Bearer <token>` untuk endpoint bertanda token.

| Metode | Path | Autentikasi | Keterangan |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | Publik | Mendaftarkan akun pengelola baru. |
| POST | `/api/auth/login` | Publik | Login, mengembalikan token dan data user. |
| POST | `/api/auth/logout` | Token | Menghapus token aktif. |
| GET | `/api/auth/me` | Token | Data user pemilik token. |
| GET | `/api/dashboard` | Token | Ringkasan kamar, penghuni, pendapatan, dan tunggakan. |
| GET | `/api/kamar` | Token | Daftar kamar; filter `q` dan `status`. |
| POST | `/api/kamar` | Token | Menambah kamar. |
| GET | `/api/kamar/<id>` | Token | Detail kamar. |
| PUT | `/api/kamar/<id>` | Token | Mengubah kamar. |
| DELETE | `/api/kamar/<id>` | Token | Menghapus kamar. |
| GET | `/api/penghuni` | Token | Daftar penghuni; filter `q` dan `status`. |
| POST | `/api/penghuni` | Token | Menambah penghuni (check-in). |
| GET | `/api/penghuni/<id>` | Token | Detail penghuni. |
| PUT | `/api/penghuni/<id>` | Token | Mengubah data penghuni. |
| DELETE | `/api/penghuni/<id>` | Token | Menghapus penghuni dan riwayat pembayarannya. |
| POST | `/api/penghuni/<id>/checkout` | Token | Check-out; kamar dikosongkan. |
| GET | `/api/pembayaran` | Token | Daftar pembayaran; filter `bulan` dan `status`. |
| POST | `/api/pembayaran` | Token | Mencatat pembayaran. |
| GET | `/api/pembayaran/<id>` | Token | Detail pembayaran. |
| PUT | `/api/pembayaran/<id>` | Token | Mengubah pembayaran. |
| DELETE | `/api/pembayaran/<id>` | Token | Menghapus pembayaran. |
| POST | `/api/pembayaran/<id>/bayar` | Token | Menandai pembayaran lunas. |
| POST | `/api/tagihan/rekap` | Token | Membuat tagihan bulanan penghuni aktif; body `{"bulan": "YYYY-MM"}`. |
| GET | `/api/health` | Publik | Health check layanan. |

## Deploy ke Amazon EC2

Prasyarat: akun AWS, key pair SSH, dan Security Group dengan inbound SSH 22 (dari IP admin) serta HTTP 80 (dari `0.0.0.0/0`).

1. Jalankan instance **Amazon Linux 2023** tipe `t3.micro`, volume **8 GiB gp3**.
2. Hubungkan instance:

   ```bash
   ssh -i kunci.pem ec2-user@<IP-PUBLIK>
   ```

3. Pasang Git dan ambil repositori:

   ```bash
   sudo dnf install -y git
   git clone https://github.com/Muhammadkafaby/kosthub.git
   cd kosthub
   ```

4. Jalankan provisioning (sebagai root):

   ```bash
   sudo bash scripts/setup-ec2.sh
   ```

   Skrip memasang dependensi, membuat user `kosthub`, menyiapkan virtualenv, menulis unit systemd `kosthub.service` (Gunicorn pada port 8000), memasang Nginx sebagai reverse proxy port 80, lalu menyalakan kedua layanan.

5. Verifikasi di server:

   ```bash
   curl -fsS http://127.0.0.1/api/health
   BASE_URL=http://127.0.0.1 bash scripts/healthcheck.sh
   sudo systemctl status kosthub nginx
   ```

   Akses aplikasi melalui `http://<IP-PUBLIK>`.

Arsitektur deployment: Nginx menerima permintaan HTTP pada port **80** dan meneruskannya ke Gunicorn di `127.0.0.1:8000`. Gunicorn tidak diekspos langsung ke internet; Security Group hanya membuka port 80 untuk publik. Konfigurasi reverse proxy berada di `/etc/nginx/conf.d/kosthub.conf` dan dibuat ulang secara idempoten oleh `scripts/setup-ec2.sh`.

Memperbarui aplikasi di server:

```bash
sudo bash scripts/setup-ec2.sh
```

## Tangkapan Layar

| Berkas | Layar |
| --- | --- |
| `docs/figures/01-login.png` | Halaman login |
| `docs/figures/02-dashboard.png` | Dashboard |
| `docs/figures/03-kamar.png` | Daftar kamar |
| `docs/figures/04-penghuni.png` | Daftar penghuni |
| `docs/figures/05-pembayaran.png` | Daftar pembayaran |
| `docs/figures/06-form-kamar.png` | Form tambah/ubah kamar |

Arsitektur: [`docs/figures/arch-current.svg`](docs/figures/arch-current.svg) (kondisi saat ini) dan [`docs/figures/arch-target.svg`](docs/figures/arch-target.svg) (target deployment).

## Catatan Data

Data disimpan di memori dan di-*seed* di `backend/store.py`. Restart proses, termasuk `systemctl restart kosthub`, mengembalikan seluruh data ke kondisi awal dan membatalkan semua token login.
