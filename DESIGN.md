# Desain: OpenCode Provider Monitor

Revisi Jinjer memakai palet Signal Console pada delapan halaman. Tema terang
memakai kanvas `#F5F6FA`, kartu putih, teks utama `#10172D`, dan garis kartu
`#7B8AA3`. Tema gelap memakai kanvas `#11162A` dan kartu `#192139`. Aksen
antarmuka dan grafik memakai ungu. Amber tetap menandai peringatan.

Inter Variable disertakan dalam build. Sidebar desktop berukuran 224px atau
72px, dengan ikon dan logo pada posisi yang sama di kedua ukuran. Overview
memakai banner ungu, dan logo berbentuk chip dengan empat koneksi simetris.
Rincian palet amber dan ukuran 260px di bawah menggambarkan desain awal.

## Desain awal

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
- Teks tidak pernah pucat di atas latar gelap. Teks utama terang `#F8FAFC`,
  sekunder `#CBD5E1`, muted `#94A3B8` hanya untuk label kecil, dan metadata
  waktu/reset memakai `#A5F3FC`. Alasan: pesan error dan angka metrik harus
  terbaca tanpa menebak.
- Di Bright Mode teks informasi tidak memakai abu muda. Judul dan angka
  memakai hitam pekat `#000000`, teks sekunder/slug/URL memakai `#0F172A`,
  dan teks muted memakai `#1E293B`, sehingga slug, sub-header, dan key
  tersensor tetap terbaca di atas kartu putih dan kanvas. Token
  kompatibilitas lama (`--s400` sampai `--s600`, aksen/status terang)
  dipetakan ulang ke nilai tegas yang sama.
- Setiap box (kartu, panel, dan modal) memakai outline tegas 1.5px
  (`#64748B` terang, `#3A3F4D` gelap) di atas kanvas yang sedikit lebih
  gelap (`#EEF0F3` terang), sehingga pemisahan antar-box terlihat jelas di
  kedua tema.

## Token warna

| Peran | Terang | Gelap |
| --- | --- | --- |
| Kanvas | `#EEF0F3` | `#0D0E12` |
| Kartu / topbar | `#FFFFFF` | `#16181E` |
| Border | `#64748B` | `#3A3F4D` |
| Teks utama | `#000000` | `#F8FAFC` |
| Teks sekunder | `#0F172A` | `#CBD5E1` |
| Teks muted | `#1E293B` | `#94A3B8` |
| Teks metadata (waktu, reset) | `#334155` | `#A5F3FC` |
| Tombol utama | `#141518` | `#F59E0B` |
| Teks tombol utama | `#FFFFFF` | `#141518` |
| Sidebar | `#141518` | `#141518` |
| Pill sidebar aktif | `#23252A` | `#23252A` |
| Teks sidebar nonaktif | `#B4C0D2` | `#B4C0D2` |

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
- Delapan menu: Overview, OpenCode Providers, Free Chinese Provider, Google
  Gemini, Model Playground, Routing & Fallbacks, Health Logs, Config & Sync.
  Ikon lucide berukuran 16px, amber saat aktif dan `#B4C0D2` saat tidak aktif.
- Item aktif memakai pill `#23252A` penuh lebar dengan indentasi ikon tetap.
  Alasan: state aktif jelas tanpa menggeser label, dan lebar pill tidak
  berubah saat menu berganti.
- Widget bawah `#1E2026`: titik hijau, label "Config Synced", nama file
  `opencode.json` dan waktu sinkron relatif, lalu tombol amber
  "Sync / Export JSON →". Alasan: status sinkronisasi selalu terlihat tanpa
  membuka halaman Config.
- Tombol peralihan tema berada di area bawah sidebar (sejajar kontrol bawah),
  bukan di topbar. Saat diperluas tampil ikon + label "Bright Mode"/"Dark
  Mode"; saat dikecilkan hanya ikon 44px. Alasan: kontrol tema berkelompok
  dengan status aplikasi dan tidak bersaing dengan pencarian global.
- Tombol "Ciutkan sidebar" (ikon panah ganda) di bawah toggle tema mengubah
  lebar sidebar desktop dari 260px menjadi 72px. Mode ringkas hanya
  menampilkan kotak logo amber, ikon menu 16px di tengah dengan tooltip saat
  hover/fokus, titik status sinkron dan tombol ikon sinkron, toggle tema ikon,
  dan tombol perluas. Status disimpan di `localStorage` dengan kunci
  `provider-monitor-sidebar-collapsed`. Alasan: operator dapat melebarkan
  kanvas kerja tanpa kehilangan akses cepat ke navigasi dan status sinkron.
- Animasi ciut/lebar memakai transisi lebar 300ms dengan easing
  `cubic-bezier(0.22,1,0.36,1)`. Label menu, judul brand, dan teks tombol bawah
  tidak dibungkus (wrapping) dan tidak melompat tinggi baris: label memudar
  dan bergeser halus (`opacity-100 translate-x-0` ↔ `opacity-0 -translate-x-2`)
  sambil lebar maksimumnya menyusut, sementara padding dan gap ikon ikut
  beranimasi sehingga ikon tetap di tengah saat ringkas. Alasan: transisi
  terasa mulus dan tidak ada teks yang pecah di tengah animasi.
- Transisi konten antar halaman memakai cross-fade 180ms. Perubahan lebar
  sidebar menggeser area konten dengan transisi padding 300ms dan easing yang
  sama sehingga tidak ada elemen halaman yang terpotong.
- Label `opencode.json · local first` tidak lagi berada di sidebar; label itu
  tampil sebagai chip di topbar (kanan badge status server) pada layar lebar.
  Alasan: informasi konfigurasi adalah konteks global, bukan navigasi.

## Topbar

- Tinggi tetap 64px, latar `#FFFFFF` atau `#16181E`, border bawah 1px.
- Pencarian global dengan placeholder "Cari provider, ID model, atau error
  log..." memenuhi ruang kiri. Alasan: satu titik pencarian untuk provider,
  model, dan log.
- Dropdown rentang waktu menampilkan "Hari ini · 24 Jam" dan mengendalikan
  query overview.
- Toggle terang/gelap tidak lagi berada di topbar; kini berada di bagian
  bawah sidebar dengan `role="switch"` dan `aria-checked`.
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
- Skala: h1 20px semibold, judul kartu 14px semibold, isi 13px, deskripsi dan
  subjudul halaman 14px (`text-sm`) dengan `leading-relaxed`, label caps 11px
  dengan tracking 0.14em, metrik besar 28px semibold. Teks metadata (waktu
  log, jadwal reset, hitung mundur) memakai token `meta`, bukan muted, agar
  terbaca jelas di tema gelap.
- Grid 12 kolom dengan gutter 16px, padding halaman 24px, padding kartu 16px.
  Overview memakai 4 KPI sejajar, lalu 65/35 untuk grafik dan donut, lalu tiga
  kartu operasional sejajar.
- Radius: `rounded-md` (8px) untuk kartu dan kontrol, `rounded-sm` untuk badge
  dan label kecil. Bayangan tipis hanya pada kartu dan overlay modal.

## Komponen kartu

- Keempat kartu KPI memakai permukaan tema yang sama dengan sparkline amber;
  tidak ada kartu KPI yang berwarna sendiri. Alasan: angka utama tetap
  menonjol lewat ukuran dan bobot teks, bukan lewat blok hitam yang terpisah
  dari ritmenya.
- Setiap KPI memuat label caps, nilai besar, keterangan sekunder, ikon garis
  tipis, dan sparkline SVG inline. Tooltip grafik memakai latar gelap dengan
  teks terang di kedua tema.
- Kartu provider dan Gemini berbagi kerangka: nama, slug, status pill, latensi,
  aksi buka/edit/hapus, Base URL, API Key sebagai badge env dengan Show/Copy,
  ringkasan kuota otomatis (disembunyikan sepenuhnya bila provider tidak
  menyediakan data saldo/rate-limit, tanpa tombol Atur Manual), dan footer
  `Model: X aktif / Y total` dengan tombol "Lihat Model →". Kartu pada halaman
  Free Chinese Provider mewarisi kerangka yang sama plus aksi lepas dari daftar
  kurasi tanpa menghapus provider asli. Kartu provider generik memberi aksi
  salin dan uji pada Base URL; kartu Gemini tidak (satu tombol Refresh Kuota di
  header kuota sudah menjadi aksi utama), dan Base URL-nya memakai lebar baris
  penuh dengan `wbr` setelah `https://` agar domain tidak terbelah.
- Kartu Gemini menampilkan blok kuota ringkas per keluarga model (`Gemini` dan
  `Claude & GPT`) di bawah tombol Refresh Kuota. Setiap blok berisi dua baris
  tegas berlabel `5h Limit` dan `Weekly Limit` dengan persen tersisa di kanan.
  Lebar bar sama dengan persen tersisa; warna hijau untuk sisa di atas 25%,
  amber untuk 11–25%, dan merah untuk 10% ke bawah. Bar 5 jam memakai warna
  sehat utama; bar Mingguan memakai biru/cyan (`sky`) pada kondisi sehat agar
  kedua jendela mudah dibedakan, dengan aturan amber/merah yang sama. Label
  disertai waktu dan hitung mundur reset bila tersedia.
- Jendela kuota yang belum tersedia dirender sebagai baris kosong bergaris
  putus dengan teks "Belum tersedia" (bukan bar 0% palsu) supaya tinggi kartu
  tetap seimbang tanpa mengarang data. Bila ringkasan server tidak menyediakan
  satu jendela, nilainya diambil dari bucket per model (sisa paling rendah).
  Bar memakai `role="progressbar"` agar status juga terbaca tanpa warna.
- URL dan metadata pada kartu memakai `break-all`/`break-words` (bukan
  `truncate`) sehingga alamat dan label kuota tampil utuh, bersambung ke
  baris berikutnya bila ruang sempit, dan tidak pernah berakhir dengan
  ellipsis.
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
  halaman 180ms, pill aktif 180ms, ciut/lebar sidebar dan geser area konten
  300ms dengan `cubic-bezier(0.22,1,0.36,1)`, spinner saat proses berjalan.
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
- Setiap model yang disimpan melalui upsert/migrate provider dilengkapi
  otomatis (`limit.context/output`, `modalities`, `reasoning`, `tool_call`)
  oleh `server/services/modelAutoConfig.ts`. Prioritasnya: nilai eksplisit
  config menang, lalu metadata endpoint provider (`/models`, termasuk
  `context_length`, `max_output_tokens`, `capabilities`,
  `supported_generation_methods`), lalu preset heuristik berdasarkan pola ID
  model (Gemini, Claude, GPT/o-series, reasoning, open-weight, default aman).
  Alasan: model baru selalu tersimpan dalam format valid OpenCode tanpa
  input manual, dan kegagalan discovery tidak menggagalkan penyimpanan.
- Daftar kurasi "Free Chinese Provider" disimpan di
  `data/free-chinese-providers.json` hanya sebagai array ID provider, sehingga
  detail Base URL, API key, status, dan model selalu sinkron langsung dengan
  `opencode.json`.
- Auto-discovery kuota provider dijalankan paralel oleh
  `server/services/quotaAutoFetcher.ts` (endpoint billing/user multi-aggregator
  + inspeksi header rate-limit/kredit). Bila semua metode tidak menemukan data,
  `hasQuota` ditandai `false` dan blok kuota tidak ditampilkan di kartu.
- Pengujian pesan model (`testModelMessage`) mendukung fallback otomatis ke
  `/responses` serta retry otomatis dengan `stream: true` ketika provider
  mewajibkan mode streaming (SSE).
