# Ruang Tugas SS23 — Cloudflare tanpa R2

Portal tugas kelas dengan dua area pada satu deployment Cloudflare:

- Halaman publik: `/` — mahasiswa dapat melihat tugas, deadline, panduan, dan link pengumpulan tanpa login.
- Halaman admin: `/admin` — semua akun dengan role `admin` dapat login dan mengelola tugas.
- Manajemen administrator: `/admin/administrators` — khusus primary owner (`ADMIN_NIM`) untuk mengundang atau mencabut akses admin tambahan.
- Aktivasi password pertama kali: `/admin/setup` — hanya untuk primary owner dan membutuhkan secret satu kali.
- Aktivasi undangan: `/admin/activate#TOKEN` — mahasiswa yang diundang membuat password admin miliknya sendiri.
- Tema: menu **Tampilan** menyediakan pilihan Terang/Gelap yang disimpan di browser masing-masing.

## Cloudflare compatibility date

`wrangler.jsonc` currently uses `2026-12-03`. Cloudflare rejected `2026-12-04` as a future compatibility date during deployment, so this project uses the preceding date. Keep this value at a date Cloudflare accepts; do not set a future date.

## Stack

- React + TypeScript + Vite untuk frontend.
- Cloudflare Workers Static Assets untuk hosting frontend.
- Cloudflare Workers untuk API, sesi, dan HMAC pepper.
- Web Crypto di browser untuk PBKDF2-HMAC-SHA256 600.000 iterasi; Worker tidak menjalankan PBKDF2 karena runtime Cloudflare membatasi operasi PBKDF2 server-side hingga 100.000 iterasi.
- Cloudflare D1 untuk data mahasiswa, tugas, tautan dokumen, sesi login, dan undangan administrator.
- Google Drive atau penyimpanan eksternal lain untuk file panduan. Website hanya menyimpan URL-nya di D1; tidak mengunggah atau menyimpan file di Cloudflare.

## Data awal yang sudah disiapkan

`data/seed.sql` berasal dari dua workbook yang diberikan:

- 90 mahasiswa dari `Copy of user_ss23.xlsx`.
- 6 tugas lengkap dari `Rekap Tugas Mingguan SS23.xlsx`, termasuk tanggal, jenis tugas, label tautan, dan hyperlink yang memang tersedia pada Excel.
- NIM `M0403261071` diberi role `admin`; 89 NIM lainnya diberi role `student`.

**Privasi:** `data/seed.sql` berisi nama dan NIM mahasiswa. File ini tidak disajikan oleh website dan sudah dimasukkan ke `.gitignore`. Jangan unggah file seed atau workbook ke repositori publik.

Jika ingin membuat ulang seed dari file Excel terbaru:

```powershell
node scripts/import-excel.mjs "C:\path\Rekap Tugas Mingguan SS23.xlsx" "C:\path\Copy of user_ss23.xlsx"
```

Perintah tersebut akan menimpa `data/seed.sql`. Jalankan hanya jika memang ingin mengimpor ulang data dari Excel. Impor ulang dapat memperbarui tugas dengan ID `excel-<nomor-baris>`.

## Persyaratan

- Node.js 22 LTS (minimal 20.19 untuk Vite 7).
- npm.
- Akun Cloudflare dengan Workers dan D1 aktif. R2 tidak diperlukan.
- Wrangler CLI dijalankan dari folder proyek ini.

## A. Instalasi lokal

Buka PowerShell di folder proyek:

```powershell
npm install
npx wrangler login
```

## B. Buat database D1

```powershell
npx wrangler d1 create ss23-db --location apac
```

Cloudflare akan menampilkan `database_id`. Salin ID tersebut ke `wrangler.jsonc`, menggantikan:

```jsonc
"database_id": "REPLACE_WITH_D1_DATABASE_ID"
```

Jangan mengubah nama binding `DB` atau nama database `ss23-db` kecuali kamu juga memperbarui konfigurasi dan perintah proyek.

## C. Buat tabel dan impor data Excel

Jalankan migrasi ke database Cloudflare:

```powershell
npx wrangler d1 migrations apply ss23-db --remote
```

Kemudian impor data mahasiswa dan tugas:

```powershell
npx wrangler d1 execute ss23-db --remote --file=./data/seed.sql
```

Periksa hasil impor:

```powershell
npx wrangler d1 execute ss23-db --remote --command="SELECT role, COUNT(*) AS jumlah FROM users GROUP BY role"
npx wrangler d1 execute ss23-db --remote --command="SELECT title, course_name, due_date FROM tasks ORDER BY due_date"
```

Hasil yang diharapkan: 89 akun `student`, 1 akun `admin`, dan 6 tugas.

## D. Siapkan token aktivasi admin

Password tidak dikirim sebagai teks biasa ke Worker. Browser menghitung PBKDF2-HMAC-SHA256 600.000 iterasi, lalu Worker menerapkan HMAC-SHA256 dengan pepper rahasia sebelum menyimpan hasilnya di D1. Salt acak 16 byte disimpan bersama hash.

**Siapkan pepper permanen terlebih dahulu.** Jika Worker belum pernah di-deploy, lakukan satu deployment awal pada bagian E terlebih dahulu, lalu kembali ke langkah ini. Buat 32 byte acak dalam bentuk 64 karakter hex:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Salin hasilnya ke password manager atau penyimpanan rahasia yang aman. Kemudian daftarkan ke Worker:

```powershell
npx wrangler secret put PASSWORD_PEPPER --name ss23-task-portal
```

Tempel nilai 64 karakter hex saat diminta Wrangler. **Jangan hapus atau mengganti `PASSWORD_PEPPER` setelah akun diaktifkan.** Jika secret ini hilang/berubah, hash yang tersimpan tidak dapat diverifikasi dan password admin harus diatur ulang melalui prosedur pemulihan.

Selanjutnya buat token aktivasi sekali pakai yang berbeda:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Daftarkan token tersebut:

```powershell
npx wrangler secret put ADMIN_SETUP_TOKEN --name ss23-task-portal
```

Token ini hanya digunakan untuk membuat password pertama kali. Jangan gunakan nilai yang sama dengan `PASSWORD_PEPPER`.

## E. Deploy ke Cloudflare

```powershell
npm run deploy
```

Setelah deployment berhasil, Cloudflare akan memberikan alamat `*.workers.dev`.

- Halaman publik: `https://NAMA-WORKER.SUBDOMAIN.workers.dev/`
- Halaman admin: `https://NAMA-WORKER.SUBDOMAIN.workers.dev/admin`
- Aktivasi pertama kali: `https://NAMA-WORKER.SUBDOMAIN.workers.dev/admin/setup`

Buka halaman aktivasi. Isi:

- NIM: `M0403261071`
- Token aktivasi: token yang tadi dibuat
- Password baru: minimal 12 karakter. Browser menghitung PBKDF2 600.000 iterasi sebelum mengirim verifier ke Worker.
- Konfirmasi password

Setelah aktivasi berhasil, **hapus hanya secret aktivasi** agar tidak dapat digunakan lagi. Pertahankan `PASSWORD_PEPPER`:

```powershell
npx wrangler secret delete ADMIN_SETUP_TOKEN --name ss23-task-portal
```

Kemudian login melalui `/admin` menggunakan NIM dan password baru. Saat login, browser mengambil salt publik dari Worker, menghitung PBKDF2 600.000 iterasi, lalu mengirim verifier melalui HTTPS. Worker membandingkan HMAC dengan hash di D1.

## F. Pengembangan dan pengujian lokal

Untuk menjalankan regression tests yang memeriksa konfigurasi tanpa R2, API, autentikasi password, dan migrasi D1 (Node.js 22 diperlukan untuk strip types saat test):

```powershell
npm test
```

Untuk build frontend:

```powershell
npm run build
```

Untuk menjalankan Worker, Static Assets, dan D1 lokal melalui Wrangler:

```powershell
npm run build
npx wrangler dev
```

Akses alamat lokal yang ditampilkan Wrangler. D1 lokal berbeda dari database remote. Jika ingin mengisi database lokal, jalankan:

```powershell
npx wrangler d1 migrations apply ss23-db --local
npx wrangler d1 execute ss23-db --local --file=./data/seed.sql
```

Untuk aktivasi admin lokal, buat file `.dev.vars` (jangan di-commit) dengan isi. Gunakan pepper acak yang berbeda dari token aktivasi:

```dotenv
ADMIN_SETUP_TOKEN="token-lokal-sekali-pakai-yang-panjang-dan-acak"
PASSWORD_PEPPER="64-karakter-hex-dari-32-byte-acak"
```

Gunakan token yang sama pada form `/admin/setup` di lingkungan lokal. Hapus `.dev.vars` setelah pengujian jika tidak lagi diperlukan.

## Fitur yang tersedia

### Publik

- Daftar tugas yang dipublikasikan.
- Pencarian judul tugas dan mata kuliah.
- Filter mata kuliah dan jenis tugas.
- Deadline dan hitung mundur otomatis berdasarkan tanggal lokal browser.
- Status terlambat, hari ini, besok, mendesak (maksimal 3 hari), dan mendatang.
- Link panduan dan pengumpulan eksternal yang dibuka di tab baru.
- Layout responsif untuk desktop dan ponsel.

### Admin

- Login menggunakan NIM mahasiswa yang memiliki role `admin`.
- Primary owner (`ADMIN_NIM=M0403261071`) dapat mencari mahasiswa dan mengirim undangan admin yang berlaku 24 jam.
- Undangan menggunakan token acak sekali pakai; database hanya menyimpan hash token. Link aktivasi ditampilkan sekali kepada owner dan harus dikirim secara pribadi.
- Primary owner dapat melihat administrator aktif, membatalkan undangan, dan mencabut akses admin tambahan. Pencabutan mengembalikan role menjadi `student`, menghapus data password admin, serta mengakhiri seluruh sesi akun tersebut.
- Administrator tambahan dapat mengelola tugas tetapi tidak dapat mengundang atau mencabut administrator lain.
- Tambah, edit, hapus, dan publikasikan/sembunyikan tugas.
- Atur mata kuliah, deadline, jenis tugas, label dan URL panduan/pengumpulan.
- Tidak ada fitur upload file. Admin menyimpan dokumen di Google Drive (atau layanan eksternal lain), mengatur izin berbagi, lalu menempelkan URL-nya ke kolom URL panduan.
- Dashboard ringkasan tugas.

## Pengamanan yang diterapkan

- Hanya NIM yang memiliki role `admin` yang dapat login ke dashboard. Primary owner ditentukan server-side melalui `ADMIN_NIM`; hanya owner yang dapat mengelola administrator.
- Browser menghitung PBKDF2-HMAC-SHA-256 600.000 iterasi dengan salt acak 16 byte. Worker menyimpan HMAC-SHA-256 atas verifier menggunakan `PASSWORD_PEPPER` 32 byte yang hanya tersedia sebagai Cloudflare secret; password dan verifier PBKDF2 mentah tidak disimpan di D1.
- Sesi disimpan sebagai hash token di D1; cookie `HttpOnly`, `SameSite=Strict`, dan `Secure` pada HTTPS.
- Sesi berakhir setelah 8 jam.
- Pembatasan 5 percobaan login per kombinasi IP/NIM selama jendela 15 menit; kunci IP disimpan dalam bentuk hash.
- Endpoint mutasi memeriksa origin dan memakai query SQL berparameter.
- Daftar NIM dan nama mahasiswa tidak disediakan melalui API publik.
- URL panduan dan pengumpulan divalidasi di backend; hanya skema HTTP/HTTPS yang diterima.

## Catatan penting

- Migrasi `0002_remove_legacy_guide_file_columns.sql` menghapus metadata file lama dari tabel `tasks`. Migrasi `0003_admin_invitations.sql` menambahkan tabel undangan admin dan indeks tanpa mengubah baris mahasiswa atau tugas. Semua migrasi berjalan melalui `wrangler d1 migrations apply`.
- Workers Free memiliki batas CPU 10 ms per request. PBKDF2 600.000 iterasi dijalankan di browser melalui Web Crypto, bukan di Worker. Worker hanya menjalankan HMAC-SHA-256 yang ringan dengan `PASSWORD_PEPPER`; karena itu batas PBKDF2 server-side 100.000 iterasi tidak lagi menghalangi aktivasi/login. Tetap uji aktivasi dan login pada browser target setelah deployment.
- `PASSWORD_PEPPER` adalah rahasia permanen. Simpan salinan aman di password manager. Jangan hapus atau rotasi tanpa prosedur migrasi hash; jika hilang, hash password yang ada tidak dapat diverifikasi.
- Workbook berisi 90 mahasiswa. NIM admin yang dipilih memang ada di daftar tersebut dan diberi role `admin` saat seed dijalankan.
- Workbook tugas menggunakan kode mata kuliah seperti `Diksila`, `PI`, `Dikwar`, `Biologi`, dan `CT`. Kode tersebut dipertahankan apa adanya; sistem tidak menebak kepanjangan atau pemetaan ke nama mata kuliah lain.
- Hyperlink Google Drive dari Excel dipertahankan. File tetap berada di Google Drive; website hanya menyimpan tautannya.
- Teks `IPB class` pada dua baris tugas tidak memiliki hyperlink pada workbook. Website menampilkannya sebagai label, bukan tautan yang tidak valid.
- Status deployment aktual bergantung pada akun Cloudflare pengguna dan tidak dapat disimpulkan hanya dari source code. Pertahankan `database_id` D1 yang sudah digunakan pada `wrangler.jsonc` saat menerapkan patch atau memperbarui source.


## Pembaruan: Admin Management dan Light/Dark Theme

Fitur ini ditambahkan sebagai migrasi maju `0003_admin_invitations.sql`. Untuk proyek yang sudah berjalan, **jangan membuat ulang D1, jangan menjalankan seed ulang, dan jangan mengganti `wrangler.jsonc`**. Pastikan `database_id`, `ADMIN_NIM`, Worker name, compatibility date, dan domain yang sudah dipakai tetap dipertahankan.

Urutan pembaruan pada project yang sudah dideploy:

1. Backup folder proyek saat ini.
2. Salin file dari patch pembaruan ke root proyek dan izinkan file aplikasi/migrasi yang sama ditimpa. Jangan timpa `wrangler.jsonc`, `.dev.vars`, atau file rahasia.
3. Pastikan `PASSWORD_PEPPER` yang sudah ada tetap terpasang. Fitur undangan tidak membutuhkan secret baru dan tidak menggunakan `ADMIN_SETUP_TOKEN`.
4. Terapkan migrasi baru ke database yang sudah digunakan:

   ```powershell
   npx wrangler d1 migrations apply ss23-db --remote
   ```

5. Jalankan pengujian dan deployment:

   ```powershell
   npm test
   npm run typecheck
   npm run deploy
   ```

6. Login sebagai `M0403261071`, buka menu **Kelola administrator**, cari mahasiswa menggunakan nama/NIM, lalu klik **Undang**. Salin URL aktivasi yang ditampilkan dan kirimkan secara pribadi. Link berlaku 24 jam dan hanya dapat digunakan sekali.
7. Mahasiswa membuka link, membuat password minimal 12 karakter, lalu login menggunakan NIM dan password sendiri di `/admin`.
8. Untuk mencabut akses, buka daftar administrator aktif dan gunakan tombol cabut akses. Akun kembali menjadi mahasiswa; semua sesi admin yang aktif dihapus.

Tema Terang/Gelap tersedia pada halaman publik dan seluruh halaman admin. Pilihan disimpan di `localStorage` browser dengan key `ss23-theme`, sehingga tidak memerlukan perubahan D1 atau sinkronisasi antarperangkat.

**Catatan deployment:** migrasi remote harus diterapkan sebelum kode Worker baru dipublikasikan. Pengujian lokal tidak sama dengan deployment live; periksa hasil migrasi dan login setelah deploy pada akun Cloudflare yang sebenarnya.
