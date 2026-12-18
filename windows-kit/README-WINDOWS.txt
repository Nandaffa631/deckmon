DECKMON — Windows kit
=====================

Dashboard yang sama seperti di Linux. HP tidak perlu diubah sama sekali:
WallPanel tetap membuka http://localhost:8080, dan server Windows yang
mengisi datanya lewat kabel USB (adb reverse).

CARA PASANG (sekali saja)
-------------------------
1. Ekstrak seluruh isi ZIP ini ke  C:\deckmon
   (jangan dijalankan langsung dari dalam ZIP / folder Downloads).
2. Klik dua kali  SETUP-AUTOSTART.bat
   - memasang shortcut otomatis di folder Startup Windows
   - menyalin kunci adb yang sudah authorized, jadi HP biasanya tidak
     akan menanyakan "Allow USB debugging" lagi
   - langsung menjalankan deckmon
3. Selesai. Setiap login Windows, dashboard otomatis jalan.

PERSYARATAN
-----------
- Kabel USB tersambung ke port data HP.
- USB debugging di HP tetap aktif.
- Kalau Windows menampilkan "Windows protected your PC" saat menjalankan
  file, klik "More info" -> "Run anyway". Bisa juga: klik kanan ZIP ->
  Properties -> Unblock sebelum diekstrak.

YANG ADA DI FOLDER INI
----------------------
  deckmon.exe            server + UI (collector Windows)
  config.windows.json    konfigurasi (cuaca, mount C:\, macro Windows)
  start-deckmon.bat      adb reverse + start server + refresh kiosk
  deckmon-launcher.vbs   menjalankan bat tanpa jendela console
  setup-autostart.ps1    dipanggil oleh SETUP-AUTOSTART.bat
  adb.exe + DLL          platform-tools Windows (tidak perlu install)
  adbkey / adbkey.pub    kunci adb yang sudah authorized (JANGAN dibagikan)

CARA PAKAI / PERINTAH
---------------------
- Jalankan manual: klik dua kali deckmon-launcher.vbs
- Matikan: Task Manager -> cari deckmon.exe -> End task
- Lepas autostart: hapus shortcut "deckmon" di
  shell:startup   (Win+R -> ketik shell:startup -> Enter)
- Ganti/update: timpa deckmon.exe dengan versi baru, lalu restart Windows
  atau End task deckmon.exe dan jalankan launcher lagi.

TROUBLESHOOTING
---------------
- Dashboard tetap "Connection Error":
  buka cmd di C:\deckmon, jalankan  adb devices
  Kalau status "unauthorized": buka layar HP, tap "Allow".
  Kalau kosong: cek kabel / driver USB Oppo.
- Connection Error setelah HP mati/hidup lagi: sejak patch
  2026-12-11 ini seharusnya pulih sendiri (watchdog membuat ulang
  tunnel adb reverse + relaunch WallPanel). Cek deckmon-watchdog.log:
  cari "REPAIR" dan "kiosk refreshed". Detail di
  PATCH-PHONE-RESTART-2026-12-11.txt.
- Kartu MEDIA menampilkan NO PLAYER: normal di Windows (tidak ada playerctl).
- Suhu/fan/power GPU kosong: Windows tidak menyediakannya tanpa vendor SDK.
  Suhu CPU hanya muncul kalau firmware menyediakan ACPI thermal zone.
- Mau lihat log: jalankan start-deckmon.bat dari cmd (bukan VBS), error
  akan tampil di jendela console.

CATATAN
-------
Header dashboard menampilkan nama OS yang sedang aktif. Pindah boot Linux
<-> Windows tidak mengubah apa pun di HP; cukup server yang berjalan.
