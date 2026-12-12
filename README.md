# zxn-bot

Bot Telegram sederhana yang berjalan di [Telegram Serverless](https://core.telegram.org/bots/serverless).
Tidak perlu server sendiri: kodenya dijalankan langsung oleh Telegram.

## Yang bisa dilakukan bot

- `/start`: menyapa pengguna.
- `/help`: menampilkan daftar perintah.
- `/ingatkan <waktu> <pesan>`: membuat pengingat, misalnya `/ingatkan 10m minum air` atau `/ingatkan 1j30m rapat`. Satuan d (detik), m (menit), j (jam), paling lama 24 jam.
- `/harian` atau tombol menu **Pengingat**: membuka Mini App untuk mengatur pengingat harian (jam, isi, zona waktu, aktif/nonaktif). Bot mengirim pesan setiap hari pada jam itu.
- Pesan teks lain: dibalas dengan teks yang sama ("Anda menulis: ...").
- Pesan bukan teks (foto, stiker, dll.): dijawab bahwa bot baru bisa membalas teks.

## Struktur

| File | Isi |
|------|-----|
| `tgcloud/handlers/message.js` | Menangani setiap pesan masuk. |
| `tgcloud/lib/replies.js` | Teks balasan dan pengurai perintah. |
| `tgcloud/lib/reminder.js` | Pengurai waktu untuk `/ingatkan`. |
| `tgcloud/tasks/sendReminder.js` | Mengirim pesan pengingat saat waktunya tiba. |
| `tgcloud/schema.js` | Tabel database: pengaturan zona waktu dan pengingat harian. |
| `tgcloud/lib/daily.js` | Logika pengingat harian (hitung jadwal, validasi). |
| `tgcloud/endpoints/` | API untuk Mini App: `getDaily`, `saveDaily`, `deleteDaily`, `setTimezone`. |
| `tgcloud/tasks/dailyTick.js` | Dijalankan tiap menit, mengirim pengingat harian yang sudah waktunya. |
| `tgcloud/tasks/setupMiniApp.js` | Memasang tombol menu Mini App dan daftar perintah (dijalankan saat deploy). |
| `tgcloud/tasks/selfTest.js` | Uji singkat setelah deploy. |
| `webapp/` | Mini App (HTML, CSS, JS biasa, tanpa build). |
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

Zona waktu bawaan adalah zona waktu perangkat pengguna saat pertama membuka Mini App, atau WITA bila tidak dikenali.

## Perintah lain yang berguna

```bash
npx tgcloud status    # perubahan lokal dibanding cloud
npx tgcloud webhook   # cek webhook bot
npx tgcloud run handlers/message '{ chat: { id: 123456789 }, from: { first_name: "Uji" }, text: "/start" }'
```

`tgcloud run` menjalankan kode sungguhan di cloud, jadi pesannya benar-benar terkirim ke chat dengan id itu.
