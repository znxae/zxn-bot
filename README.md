# zxn-bot

Bot Telegram sederhana yang berjalan di [Telegram Serverless](https://core.telegram.org/bots/serverless).
Tidak perlu server sendiri: kodenya dijalankan langsung oleh Telegram.

## Yang bisa dilakukan bot

- `/start`: menyapa pengguna.
- `/help`: menampilkan daftar perintah.
- `/ingatkan <waktu> <pesan>`: membuat pengingat, misalnya `/ingatkan 10m minum air` atau `/ingatkan 1j30m rapat`. Satuan d (detik), m (menit), j (jam), paling lama 24 jam.
- Pesan teks lain: dibalas dengan teks yang sama ("Anda menulis: ...").
- Pesan bukan teks (foto, stiker, dll.): dijawab bahwa bot baru bisa membalas teks.

## Struktur

| File | Isi |
|------|-----|
| `tgcloud/handlers/message.js` | Menangani setiap pesan masuk. |
| `tgcloud/lib/replies.js` | Teks balasan dan pengurai perintah. |
| `tgcloud/lib/reminder.js` | Pengurai waktu untuk `/ingatkan`. |
| `tgcloud/tasks/sendReminder.js` | Mengirim pesan pengingat saat waktunya tiba. |
| `tgcloud/schema.js` | Skema database (belum dipakai). |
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

Setelah deploy, Telegram mengatur webhook bot secara otomatis. Coba kirim `/start` ke bot Anda.

## Perintah lain yang berguna

```bash
npx tgcloud status    # perubahan lokal dibanding cloud
npx tgcloud webhook   # cek webhook bot
npx tgcloud run handlers/message '{ chat: { id: 123456789 }, from: { first_name: "Uji" }, text: "/start" }'
```

`tgcloud run` menjalankan kode sungguhan di cloud, jadi pesannya benar-benar terkirim ke chat dengan id itu.
