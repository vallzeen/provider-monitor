# Provider Monitor: Panduan Pengembangan (Bahasa Indonesia)

> Ringkasan berbahasa Inggris ada di [README](../README.md).

Dashboard lokal/self-hosted untuk memantau kesehatan, latensi, kuota, dan konfigurasi provider **OpenCode** (`opencode.json` + `.env`) serta akun **Google Gemini**.

## Fitur Utama

- **Overview & Health Logs:** KPI ringkas, grafik latensi/permintaan, distribusi model, serta riwayat health check & uji model persisten.
- **OpenCode Providers:** CRUD provider OpenCode V2 (`aisdk:...` & `modelID`), uji koneksi, auto-discovery saldo/kuota multi-strategi (billing API, One-API/New-API, OpenRouter/SiliconFlow/DeepSeek/Moonshot, dan HTTP rate-limit headers), serta modal daftar model dengan uji pesan langsung.
- **Free Chinese Provider:** halaman kurasi khusus yang mengambil langsung dari daftar `OpenCode Providers` (dengan pencarian cepat & deteksi otomatis kandidat China/Free), tersimpan persisten secara lokal.
- **Google Gemini:** pemantauan akun OAuth/manual dengan dual progress bar **5h Limit** & **Weekly Limit** untuk kelompok model **Gemini** dan **Claude & GPT**.
- **Model Playground:** perbandingan 2–4 model secara paralel dengan fallback otomatis `/responses` dan auto-retry `stream: true` untuk provider khusus streaming (SSE).
- **Routing & Fallbacks + Config & Sync:** manajemen rantai fallback, editor `opencode.json` dengan validasi, backup otomatis, dan restore.
- **Dual Theme (Dark & Bright Mode):** sidebar gelap permanen yang dapat diciutkan (`260px` ↔ `72px`) dengan transisi halus.

## Prasyarat

- Node.js 20+ (disarankan Node.js 22+)
- File konfigurasi OpenCode di `~/.config/opencode/opencode.json` (atau direktori khusus melalui `OPENCODE_CONFIG_DIR`)

## Instalasi & Menjalankan

```bash
npm install
```

### Mode Pengembangan
Jalankan backend dan frontend secara terpisah:

```bash
npm run dev:server
npm run dev:client
```

### Mode Produksi
```bash
npm run build
npm start
```

Server default berjalan di `http://127.0.0.1:4090`.

## Script Tersedia

| Perintah | Deskripsi |
| --- | --- |
| `npm run dev:server` | Jalankan server Fastify dengan watch mode (`tsx watch`) |
| `npm run dev:client` | Jalankan dev server Vite untuk frontend |
| `npm run build` | Build produksi frontend (`dist/client`) dan backend (`dist/server`) |
| `npm start` | Jalankan server produksi dari `dist/` |
| `npm run typecheck` | Pemeriksaan TypeScript untuk client & server (`tsc --noEmit`) |
| `npm test` | Jalankan seluruh unit test server (`node:test` via `tsx`) |

## Variabel Lingkungan (`.env`)

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `PORT` | `4090` | Port HTTP server |
| `HOST` | `127.0.0.1` | Host bind server; di mode lokal, dashboard hanya merespons di `localhost`, `127.0.0.1`, dan `[::1]` |
| `OPENCODE_CONFIG_DIR` | `~/.config/opencode` | Lokasi `opencode.json` dan `.env` provider |
| `DEPLOY_MODE` | `local` | Set `vps` untuk mengaktifkan autentikasi sesi & proteksi SSRF |
| `DASHBOARD_PASSWORD` | - | Password login dashboard saat `DEPLOY_MODE=vps` |
| `DASHBOARD_ORIGIN` | - | URL lengkap origin tambahan yang dipercaya, dipisahkan koma, misalnya `https://monitor.example.com`. Disarankan diisi saat `DEPLOY_MODE=vps`: server lalu hanya menerima host tersebut dan host lokal |
| `GEMINI_OAUTH_CLIENT_ID` | - | Client ID OAuth Google; wajib untuk login dan refresh token Gemini |
| `GEMINI_OAUTH_CLIENT_SECRET` | - | Client secret OAuth Google; wajib untuk login dan refresh token Gemini |

## Data Runtime

Saat dashboard terlihat, status provider diperiksa setiap menit melalui cache server yang berlaku lima menit. Halaman Google Gemini juga memperbarui kuota tiap menit dan berhenti saat tab tersembunyi. Tombol refresh manual meminta pemeriksaan langsung.

Saldo dan batas token/request diambil dari endpoint billing atau kuota dan header respons yang memang disediakan provider. Kuota mingguan Gemini ditampilkan jika Google melaporkan data untuk periode tersebut. Data yang tidak dilaporkan terlihat sebagai belum tersedia.

Jika API akun tidak mengirim kuota mingguan Gemini, dashboard lokal juga dapat menampilkan sesi CLI Antigravity melalui `agy usage --json`. Nilainya tampil di panel tersendiri karena sesi CLI bisa memakai akun Google yang berbeda. Jika CLI terpasang di lokasi lain, isi `ANTIGRAVITY_CLI_PATH` dengan path absolut executable.

File runtime di folder `data/` (`health-history.json`, `gemini-accounts.json`, `provider-meta.json`, `free-chinese-providers.json`, `routing.json`, dan `config-backups/`) diabaikan oleh `.gitignore` agar kredensial dan data lokal tidak ikut tersimpan di repositori.
