# SI | SHOOLIMXONOV Reels

Instagram (@si.shoolimxonov) uchun Reels studiyasi, joylash navbati va bot kodi.

- `queue.json`: bot har 5 daqiqada o'qiydi va yangi Reels'ni panelga **qoralama** qilib qo'shadi. Faqat egasi panelda tasdiqlagan Reels joylanadi.
- `videos/`: tayyor videolar. Navbatdagi manzil aniq commit'ga bog'langan, shuning uchun tasdiqlangan video keyin almashmaydi.
- `reels/<id>/`: ssenariy (`script.txt`), animatsiya (`reel.html`), effektlar (`cues.json`), post (`post.json`).
- `studio/`: video yig'ish vositalari. `bot/`: Cloudflare Worker kodi (parol va tokenlar bu yerda emas).

## Yangi Reels tartibi

1. `cp -r reels/savol reels/<id>`, keyin `script.txt`, `reel.html`, `cues.json`, `post.json` ni yangi mavzuga moslang.
2. Ovoz: ElevenLabs `eleven_v4`, ovoz `xYNr7ASOv9x4zO9QtMy8` (Akmal), bitta variant. Holatini `creative_get_flow_run_status` bilan oling: `download_url` → `reels/<id>/voice.mp3`, `words` → `reels/<id>/words.json` (`[[so'z, boshi, oxiri], ...]`). Navbat band bo'lsa, qayta urinmang, keyingi ishga qoldiring.
3. Kadrlarni tekshiring: `cd reels && node ../studio/stills.mjs <id> 0 3 6 9 ...`
4. Yig'ing: `studio/make.sh <id>` → `reels/<id>/<id>.mp4`.
5. Navbatga: `python3 studio/add.py <id>` (avval `--dry` bilan tekshirsa bo'ladi).

## Uslub

- To'q ko'k-qora fon, bitta ko'k urg'u (`#4b86ff`), pastda plata chiziqlari, yuqorida "SI | SHOOLIMXONOV", Inter Display.
- Birinchi kadr bo'sh emas: ilgak matni 0-soniyadan ko'rinadi. Muhim matn 230–1480 px oralig'ida.
- Bitta Reels = bitta sodda usul. 20–28 soniya, ssenariy 380 belgigacha, kundalik o'zbekcha.
- Ekranda "AI" emas "SI" yoziladi, ovozda "sun'iy intellekt". Promptlar inglizcha qoladi.
- Va'da qilingan narsa kanal postida bo'ladi: `reels/<id>/telegram.md` ga tayyor post yoziladi, egasi uni t.me/shoolimxonovSI ga joylaydi va post linkini paneldagi "DM linki" ga qo'yadi. DM matnida `{link}` bo'lishi shart, jami 1000 baytgacha.
- Boshqalarning ssenariysi, kadri yoki personaji ko'chirilmaydi. Raqam va faktlar tekshirilgan bo'lsin.
- Ko'pi bilan 5 ta heshteg. Bepul ElevenLabs tarifida caption oxirida "Ovoz: elevenlabs.io".
