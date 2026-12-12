# Desain: OpenCode Provider Monitor

Dashboard operator untuk memantau kesehatan provider OpenCode dan Google Gemini.
Bahasa visualnya executive: sidebar gelap permanen, kanvas kerja terang atau
gelap, aksen amber tunggal, dan data teknis yang dipindai cepat.

Dial: ENERGY 2 / RHYTHM 2 / MOTION 1

## Arah visual (R-31)

- Sidebar selalu gelap (`#141518`) di kedua tema. Alasan: navigasi jadi jangkar
  yang tidak berubah saat tema diganti, dan kontras dengan kanvas kerja membuat
  area konten terasa lebih luas.
- Aksen tunggal amber (`#F59E0B`). Alasan: satu aksen menjaga fokus layar,
  dipakai untuk ikon sidebar aktif, garis grafik, tombol sinkron, dan status
  peringatan. Warna status lain (hijau, merah, kuning) hanya muncul sebagai
  sinyal kesehatan, bukan dekorasi.
- Permukaan kerja mengikuti tema: terang `#F7F7F8` dengan kartu `#FFFFFF`,
  gelap `#0D0E12` dengan kartu `#16181E`. Alasan: kartu harus terbaca sebagai
  lapisan terpisah dari kanvas di kedua mode tanpa bayangan berat.
- Border tipis 1px (`#E5E7EB` terang, `#262932` gelap) untuk semua kartu,
  input, dan pemisah baris. Alasan: garis tenang lebih rapi daripada kotak
  bersarang, dan hierarki dibentuk oleh ukuran serta bobot teks.
- Teks tidak pernah pucat di atas latar gelap. Teks utama terang `#F9FAFB`,
  sekunder `#9CA3AF`, muted `#6B7280` hanya untuk label kecil. Alasan: pesan
  error dan angka metrik harus terbaca tanpa menebak.

## Token warna

| Peran | Terang | Gelap |
| --- | --- | --- |
| Kanvas | `#F7F7F8` | `#0D0E12` |
| Kartu / topbar | `#FFFFFF` | `#16181E` |
| Border | `#E5E7EB` | `#262932` |
| Teks utama | `#111827` | `#F9FAFB` |
| Teks sekunder | `#6B7280` | `#9CA3AF` |
| Tombol utama | `#141518` | `#F59E0B` |
| Teks tombol utama | `#FFFFFF` | `#141518` |
| Sidebar | `#141518` | `#141518` |
| Pill sidebar aktif | `#23252A` | `#23252A` |
| Teks sidebar nonaktif | `#9CA3AF` | `#9CA3AF` |

- Semua token didefinisikan sebagai CSS variable di `client/src/index.css` dan
  dipetakan ke Tailwind (`canvas`, `surface`, `ink`, `line`, `amber`) di
  `client/tailwind.config.js`. Alasan: satu sumber warna melayani kedua tema
  tanpa menduplikasi kelas warna di markup.
- Nama token lama (`--s50` sampai `--s950`, `--accent-*`) dipertahankan dan
  dipetakan ulang ke palet baru. Alasan: komponen lama tetap mewarisi palet
  executive tanpa penulisan ulang besar.
- Tema disimpan di `localStorage` dengan kunci `provider-monitor-theme`, default
  terang. Skrip inline di `client/index.html` menetapkan kelas sebelum render.
  Alasan: tidak ada kedipan tema salah saat refresh.

## Sidebar

- Blok brand: kotak amber `#F59E0B` dengan glyph code gelap, teks
  "OpenCode Monitor", subjudul "Executive dashboard", dan badge versi `v1.0`.
  Alasan: identitas terbaca dalam satu pandangan tanpa logo gambar.
- Tujuh menu: Overview, OpenCode Providers, Google Gemini, Model Playground,
  Routing & Fallbacks, Health Logs, Config & Sync. Ikon lucide berukuran 16px,
  amber saat aktif dan `#9CA3AF` saat tidak aktif.
- Item aktif memakai pill `#23252A` penuh lebar dengan indentasi ikon tetap.
  Alasan: state aktif jelas tanpa menggeser label, dan lebar pill tidak
  berubah saat menu berganti.
- Widget bawah `#1E2026`: titik hijau, label "Config Synced", nama file
  `opencode.json` dan waktu sinkron relatif, lalu tombol amber
  "Sync / Export JSON →". Alasan: status sinkronisasi selalu terlihat tanpa
  membuka halaman Config.
- Transisi konten antar halaman memakai cross-fade 180ms tanpa mengubah tinggi
  header atau lebar sidebar. Alasan: perpindahan terasa halus dan tidak
  menimbulkan layout shift.

## Topbar

- Tinggi tetap 64px, latar `#FFFFFF` atau `#16181E`, border bawah 1px.
- Pencarian global dengan placeholder "Cari provider, ID model, atau error
  log..." memenuhi ruang kiri. Alasan: satu titik pencarian untuk provider,
  model, dan log.
- Dropdown rentang waktu menampilkan "Hari ini · 24 Jam" dan mengendalikan
  query overview.
- Toggle terang/gelap berupa tombol ikon matahari/bulan dengan `role="switch"`
  dan `aria-checked`.
- Lonceng notifikasi memakai titik amber 6px saat ada provider offline atau
  kuota menipis, dan membuka daftar peringatan yang sama dengan kartu
  Peringatan di Overview.
- Badge status server "Local / Network Active" dengan titik hijau. Alasan:
  operator tahu data berasal dari server lokal yang aktif.

## Tipografi dan spasi

- Sans untuk label dan isi; monospace hanya untuk angka, ID model, URL, slug,
  dan metrik. Alasan: angka teknis sejajar dan mudah dibandingkan.
- Inter dipakai bila tersedia di sistem, dengan fallback `system-ui`. Alasan:
  tidak ada unduhan font pihak ketiga, tidak ada FOUT, dan UI tetap ringan.
- Skala: h1 20px semibold, judul kartu 14px semibold, isi 13px, label caps
  10px dengan tracking 0.14em, metrik besar 28px semibold.
- Grid 12 kolom dengan gutter 16px, padding halaman 24px, padding kartu 16px.
  Overview memakai 4 KPI sejajar, lalu 65/35 untuk grafik dan donut, lalu tiga
  kartu operasional sejajar.
- Radius: `rounded-md` (8px) untuk kartu dan kontrol, `rounded-sm` untuk badge
  dan label kecil. Bayangan tipis hanya pada kartu dan overlay modal.

## Komponen kartu

- Kartu KPI pertama selalu gelap `#141518` dengan sparkline amber; tiga kartu
  lain memakai permukaan tema. Alasan: angka utama (provider aktif) langsung
  menonjol sebelum mata membaca detail.
- Setiap KPI memuat label caps, nilai besar, keterangan sekunder, ikon garis
  tipis, dan sparkline SVG inline. Tooltip grafik memakai latar gelap dengan
  teks terang di kedua tema.
- Kartu provider dan Gemini identik: nama, slug, status pill, latensi, aksi
  buka/edit/hapus, Base URL dengan salin dan uji, API Key sebagai badge env
  dengan Show/Copy, kredit atau kuota dengan tombol Atur Manual, dan footer
  `Model: X aktif / Y total` dengan tombol "Lihat Model →".
- Daftar model hanya muncul di modal tengah yang dapat dicari, dengan tombol
  salin ID dan Play per model. Panel uji model dipasang tetap di kanan modal,
  bukan di bawah baris model. Alasan: tinggi kartu seragam dan daftar panjang
  tidak mendorong konten lain.
- Tabel Health Logs memakai header caps, baris berbatas 1px, status pill, dan
  filter Semua/Online/429/503/Timeout plus filter provider. Alasan: operator
  dapat mempersempit insiden tanpa mencari manual.

## Grafik

- Grafik area 65% menampilkan latensi dan uptime dengan toggle pill
  "Latency / Requests" dan garis amber di atas area transparan. Grid horizontal
  putus-putus, label waktu 11px, tooltip gelap.
- Donut 35% menampilkan total model di tengah, dengan legenda OpenCode,
  Google Gemini, dan Local / Custom beserta persentase. Alasan: komposisi model
  terbaca sebelum detail angka.
- Semua grafik SVG inline tanpa library chart. Alasan: bundel tetap ringan dan
  warna mengikuti token tema.

## Motion

- Motion hanya untuk umpan balik: hover 140ms, transisi tema 200ms, cross-fade
  halaman 180ms, pill aktif 180ms, spinner saat proses berjalan.
- Tidak ada animasi tanpa akhir, parallax, atau gerak dekoratif. Semua transisi
  berhenti di `prefers-reduced-motion`.

## Aksesibilitas

- Setiap tombol ikon memiliki `aria-label`; toggle tema memakai `role="switch"`
  dengan `aria-checked`.
- Fokus keyboard terlihat dengan outline 2px amber dan offset 2px.
- Status tidak hanya dibedakan warna: setiap pill memuat teks Online, 429,
  503, atau Timeout.
- Kontras teks utama minimal 4.5:1 di kedua tema; aksen amber memakai teks
  gelap `#141518` saat menjadi latar tombol.
- Di bawah 768px setiap tombol dan tautan kontrol minimal 44px tinggi agar
  nyaman disentuh; kerapatan desktop tidak berubah.

## Larangan yang dijaga

Tidak ada gradien ungu-biru, glow, blur kaca, grid latar, emoji di UI, badge
kapsul dekoratif, atau teks pucat di atas latar gelap. Tidak ada em dash di
salinan antarmuka. Ikon harus menjelaskan aksi, bukan menandakan "AI".

## Keputusan teknis yang terlihat di UI

- Riwayat health check dan uji model disimpan di `data/` sebagai JSON terstruktur
  dengan penulisan atomic (file sementara lalu rename) dan antrean serial.
  Alasan: tidak menambah dependensi database dan tidak ada penulisan parsial.
- Rantai routing dan fallback disimpan di `data/routing.json`. Alasan: config
  OpenCode V2 tidak memiliki kunci fallback chain. Hanya aksi "Jadikan Model
  Default" yang menulis `model: "<providerId>/<modelKey>"` ke `opencode.json`.
- Sinkronisasi ke `opencode.json` membuat salinan `opencode.json.bak` lebih
  dulu, menulis JSON 2 spasi, dan tidak pernah menulis API key mentah. Key
  disimpan sebagai referensi `{env:VAR}` di `~/.config/opencode/.env`.
- Provider `omniroute` dikecualikan dari operasi CRUD. Alasan: provider sistem
  yang tidak boleh diubah dari dashboard.
- Halaman Config menampilkan editor JSON, path config, tombol Validate JSON,
  Sync Sekarang, serta Export dan Restore Backup. Alasan: operator dapat
  memeriksa dampak sebelum menulis ke config global.
