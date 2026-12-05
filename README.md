# Ruang Tugas SS23 — Cloudflare tanpa R2

Portal tugas kelas dengan dua area pada satu deployment Cloudflare:

- Halaman publik: `/` — mahasiswa dapat melihat tugas, deadline, panduan, dan link pengumpulan tanpa login.
- Halaman admin: `/admin` — semua akun dengan role `admin` dapat login dan mengelola tugas.
- Manajemen administrator: `/admin/administrators` — khusus primary owner (`ADMIN_NIM`) untuk mengundang atau mencabut akses admin tambahan.
- Aktivasi password pertama kali: `/admin/setup` — hanya untuk primary owner dan membutuhkan secret satu kali.
- Aktivasi undangan: `/admin/activate#TOKEN` — mahasiswa yang diundang membuat password admin miliknya sendiri.
- Tema: menu **Tampilan** menyediakan pilihan Terang/Gelap yang disimpan di browser masing-masing.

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
