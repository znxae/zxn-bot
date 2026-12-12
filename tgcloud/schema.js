import { table, integer, text, boolean, json, index } from 'sdk/db';

// Pengaturan per pengguna.
// tz_name = zona waktu IANA (mis. Asia/Makassar), dipilih lewat negara di Mini App.
// tz_offset = selisih dari UTC dalam menit, cadangan bila zona tidak bisa dihitung.
export const userSettings = table('user_settings', {
  userId: integer('user_id').primaryKey(),
  tzOffset: integer('tz_offset').notNull().default(480),
  tzName: text('tz_name'),
  // Nama depan di Telegram, untuk {nama} di pesan pengingat. Diperbarui saat Mini App dibuka.
  firstName: text('first_name'),
});

// Pengingat harian. Dikirim ke chat pribadi pengguna (chat id = user id).
// next_run = waktu kirim berikutnya dalam detik unix (UTC).
export const dailyReminders = table('daily_reminders', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  text: text('text').notNull(),
  hour: integer('hour').notNull(),
  minute: integer('minute').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  nextRun: integer('next_run').notNull(),
}, (t) => ({
  userIdx: index('idx_daily_user').on(t.userId),
  dueIdx: index('idx_daily_due').on(t.enabled, t.nextRun),
}));

// Pekerjaan Alat PDF yang sedang berjalan, satu per pengguna.
// state: 'collecting' (menunggu file) atau 'running' (sedang diproses).
// progress_msg_id: pesan "n file diterima"; 0 berarti sedang dikirim, null belum ada.
export const pdfJobs = table('pdf_jobs', {
  userId: integer('user_id').primaryKey(),
  tool: text('tool').notNull(),
  options: json('options').notNull(),
  state: text('state').notNull().default('collecting'),
  progressMsgId: integer('progress_msg_id'),
  createdAt: integer('created_at').notNull(),
});

// File yang dikirim pengguna untuk pekerjaan Alat PDF, urut menurut id.
// kind: 'image' atau 'pdf'.
export const pdfFiles = table('pdf_files', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  fileId: text('file_id').notNull(),
  kind: text('kind').notNull(),
  messageId: integer('message_id').notNull(),
}, (t) => ({
  userIdx: index('idx_pdf_files_user').on(t.userId, t.messageId),
}));
