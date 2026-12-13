// tasks/setupMiniApp.js — dijalankan oleh workflow deploy setelah push:
//   npx tgcloud run tasks/setupMiniApp '{ url: "https://app<id>.tgcloud.ai/" }'
// Menyimpan alamat Mini App, memasang tombol menu "Menu", dan daftar perintah.

import { api, kv } from 'sdk';

export default async function (input) {
  const url = String(input.url || '');
  if (!/^https:\/\/app\d+\.tgcloud\.ai\/$/.test(url)) {
    throw new Error(`Alamat Mini App tidak valid: ${url}`);
  }
  await kv.set('miniAppUrl', url);
  await api.setChatMenuButton({
    menu_button: { type: 'web_app', text: 'Menu', web_app: { url } },
  });
  await api.setMyCommands({
    commands: [
      { command: 'start', description: 'Mulai' },
      { command: 'menu', description: 'Buka menu' },
      { command: 'harian', description: 'Atur pengingat harian' },
      { command: 'pdf', description: 'Alat PDF: foto/Word ke PDF, gabung, pisah, dll.' },
      { command: 'gempa', description: 'Gempa terbaru dan notifikasi gempa' },
      { command: 'help', description: 'Bantuan' },
    ],
  });
  console.log('Mini App siap:', url);
}
