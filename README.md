# zxn-bot

Bot Telegram sederhana yang berjalan di [Telegram Serverless](https://core.telegram.org/bots/serverless).
Tidak perlu server sendiri: kodenya dijalankan langsung oleh Telegram.

## Yang bisa dilakukan bot

- `/start`: menyapa pengguna.
- `/help`: menampilkan daftar perintah.
- Tombol **Menu** di chat bot, atau `/menu`: membuka Mini App dengan menu Pengingat harian, Negara & zona waktu, dan Bantuan. `/harian` langsung membuka halaman pengingat harian. Bot mengirim pesan setiap hari pada jam yang dipilih, persis seperti yang ditulis pengguna. Kata `{nama}`, `{jam}`, `{hari}` dan `{tanggal}` diganti otomatis saat dikirim.
- `/pdf` atau Menu > **Alat PDF**: pilih alat dan pengaturannya di Mini App, lalu kirim file di chat. Hasilnya dikirim sebagai file PDF. Termasuk **Word ke PDF** untuk file .docx, diproses di bot sendiri tanpa layanan luar.
- `/gempa` atau Menu > **Notifikasi gempa**: gempa terbaru di Indonesia dari [BMKG](https://data.bmkg.go.id/gempabumi/), dan notifikasi otomatis saat ada gempa baru (pilih: semua yang dirasakan, M4+, M5+ atau M6+; gempa berpotensi tsunami selalu dikirim). Bot memeriksa data BMKG setiap menit, jadi notifikasi tiba paling lambat sekitar 1 menit setelah BMKG memublikasikan gempanya.
  - Foto ke PDF: ukuran kertas (A4, F4, Letter, Legal, A5, A3, seukuran foto), arah, margin, posisi foto (pas, penuhi, ukuran asli), kualitas foto, urutan.
  - Gabung PDF (2–20 file), Pisah PDF (per rentang, setiap N halaman, ambil halaman tertentu), Putar halaman, Hapus halaman, Urutkan halaman.
  - Nomor halaman (posisi, format, nomor awal, ukuran, warna, lewati sampul) dan Tanda air (teks, tata letak, kemiringan, ukuran, ketebalan, warna).
  - Semua alat bisa memberi nama file hasil. Batas: file masuk 20 MB, hasil 50 MB, PDF yang dikunci kata sandi tidak bisa diproses.
- Pesan selain perintah (teks biasa, foto, stiker): tidak dibalas, kecuali file untuk Alat PDF yang sedang dimulai.

## Struktur

| File | Isi |
|------|-----|
| `tgcloud/handlers/message.js` | Menangani setiap pesan masuk. |
| `tgcloud/lib/replies.js` | Teks balasan dan pengurai perintah. |
| `tgcloud/schema.js` | Tabel database: pengaturan zona waktu dan pengingat harian. |
| `tgcloud/lib/message.js` | Mengganti `{nama}`, `{jam}`, `{hari}`, `{tanggal}` di pesan pengingat. |
| `tgcloud/lib/pdftools.js` | Alat PDF (foto ke PDF, Word ke PDF, gabung, pisah, putar, hapus, urutkan, nomor halaman, tanda air). |
| `tgcloud/lib/docx.js` | Word (.docx) ke PDF tanpa layanan luar: teks, gaya, judul, daftar, tabel, gambar JPG/PNG. Belum: header/footer, catatan kaki, kotak teks, huruf non-Latin. |
| `tgcloud/lib/vendor/fflate.js` | [fflate](https://github.com/101arrowz/fflate) 0.8.2 (MIT), untuk membuka zip .docx. |
| `tgcloud/lib/pdfjob.js` | Alur Alat PDF di chat: mulai, terima file, proses, batal. |
| `tgcloud/lib/vendor/pdf-lib.js` | [pdf-lib](https://github.com/Hopding/pdf-lib) 1.17.1 (MIT), disalin karena runtime tidak memuat paket npm. |
| `tgcloud/handlers/callback_query.js` | Tombol Proses dan Batal di chat. |
| `tgcloud/endpoints/pdfStart.js` | Dipanggil Mini App untuk memulai alat PDF. |
| `tgcloud/tasks/runPdfJob.js` | Mengunduh file, menjalankan alat, mengirim hasil. |
| `tgcloud/tasks/pdfCheck.js` | Uji singkat semua alat PDF setelah deploy. |
| `tgcloud/lib/quake.js` | Membaca data gempa BMKG (autogempa, gempaterkini, gempadirasakan) dan menyusun pesannya. |
| `tgcloud/lib/quakesub.js`, `tgcloud/endpoints/getQuake.js`, `setQuake.js` | Langganan notifikasi gempa dari Mini App. |
| `tgcloud/tasks/quakeTick.js` | Dijalankan setiap menit: kirim gempa baru ke pelanggan. |
| `tgcloud/tasks/quakeCheck.js` | Cek data BMKG bisa dibaca dari cloud setelah deploy (tidak mengirim apa pun). |
| `tgcloud/tasks/upgradeData.js` | Memperbarui data lama sekali saja (dijalankan saat deploy). |
| `tgcloud/lib/daily.js` | Logika pengingat harian (hitung jadwal, validasi). |
| `tgcloud/endpoints/` | API untuk Mini App: `getDaily`, `saveDaily`, `deleteDaily`, `setTimezone`. |
| `tgcloud/tasks/dailyTick.js` | Dijalankan tiap menit, mengirim pengingat harian yang sudah waktunya. |
| `tgcloud/tasks/setupMiniApp.js` | Memasang tombol menu Mini App dan daftar perintah (dijalankan saat deploy). |
| `tgcloud/tasks/selfTest.js` | Uji singkat setelah deploy. |
| `webapp/` | Mini App (HTML, CSS, JS biasa, tanpa build). `webapp/zones.js` dan `tgcloud/lib/zones.js` dibuat oleh `scripts/gen-zones.mjs`. |
| `scripts/preview.mjs` | Tangkapan layar Mini App dengan data contoh; hasilnya ada di branch `pratinjau`. |
| `.github/workflows/deploy.yml` | Deploy otomatis lewat GitHub Actions. |
| `AGENTS.md`, `docs/tgcloud-sdk.md` | Panduan dan referensi SDK dari Telegram. |

## Persiapan (sekali saja)

1. Buka [@BotFather](https://t.me/BotFather), pilih bot Anda (atau buat dengan `/newbot`), lalu nyalakan **Serverless**.
2. Di BotFather, buka **bot Anda → Serverless → CLI Access → Access token**. Salin token itu.
   Bentuknya `app<angka>:<rahasia>`. Ini **bukan** token API bot yang biasa.
3. Di GitHub, buka repository ini → **Settings → Secrets and variables → Actions → New repository secret**.
   - Name: `TGCLOUD_TOKEN`
   - Secret: tempel token dari langkah 2.

Jangan simpan token di dalam kode atau commit.

## Deploy

**Otomatis:** setiap push ke branch `main` menjalankan workflow *Deploy ke Telegram Serverless*.
Untuk menjalankannya tanpa push: tab **Actions → Deploy ke Telegram Serverless → Run workflow**.

**Manual dari komputer** (perlu Node.js 18 atau lebih baru):

```bash
npm install
npx tgcloud login   # tempel token CLI Access saat diminta
npx tgcloud push
```

Workflow otomatis juga menerapkan perubahan database (`migrate --safe`), menjalankan uji singkat, dan memasang tombol menu **Pengingat** yang membuka Mini App.
Kalau deploy manual, jalankan juga:

```bash
npx tgcloud migrate
npx tgcloud run tasks/setupMiniApp "{ url: 'https://app<id>.tgcloud.ai/' }"
```

`<id>` adalah angka di awal token CLI Access (`app<id>:...`). Telegram mengatur webhook bot secara otomatis. Coba kirim `/start` ke bot Anda.

Zona waktu dipilih lewat negara (dan daerah, untuk negara dengan beberapa zona seperti Indonesia: WIB, WITA, WIT). Saat pertama dibuka, Mini App memakai zona waktu perangkat, atau WITA bila tidak dikenali.

## Perintah lain yang berguna

```bash
npx tgcloud status    # perubahan lokal dibanding cloud
npx tgcloud webhook   # cek webhook bot
npx tgcloud run handlers/message '{ chat: { id: 123456789 }, from: { first_name: "Uji" }, text: "/start" }'
```

`tgcloud run` menjalankan kode sungguhan di cloud, jadi pesannya benar-benar terkirim ke chat dengan id itu.
