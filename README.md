# Palmyra Publisher

Portal propriu pentru **@traditionalbypalmyra**, care publică și programează postări pe **Instagram, pagina de Facebook și TikTok** prin API-urile oficiale.

- **Portalul de conturi:** te loghezi separat cu Instagram, cu Facebook și cu TikTok. Faci asta o singură dată, iar aplicația ține minte conexiunile și reînnoiește singură accesul.
- **Postare nouă:** încarci fotografiile sau video-ul, bifezi destinațiile, scrii textul pentru fiecare și alegi **ora separat pentru fiecare platformă** (sau „Acum”).
- **Programări & istoric:** vezi ce urmează, ce s-a publicat (cu link) și ce a dat eroare. De aici poți și anula, reprograma sau reîncerca.

| | Feed | Reels | Stories |
|---|---|---|---|
| Instagram | ✅ foto, video, carusel (max. 10) | ✅ | ✅ |
| Facebook Page | ✅ foto (max. 10) sau un video | ✅ (3–90 s, vertical) | ✅ |
| TikTok | ✅ video sau carusel foto (max. 35) | (video-ul TikTok este formatul „reel”) | ❌ TikTok nu permite Stories prin aplicații externe |

Aplicația nu are dependențe externe: are nevoie doar de **Node.js 20 sau mai nou**.

---

## 1. Ce îți trebuie înainte

1. Contul **@traditionalbypalmyra** de Instagram să fie de tip **Profesional (Business sau Creator)**: Setări → Tipul contului.
2. Pentru publicarea pe Facebook, să fii **administrator** al paginii [facebook.com/profile.php?id=61597222323641](https://www.facebook.com/profile.php?id=61597222323641). Recomandat: leagă Instagram-ul de pagină (Setări pagină → Conturi conectate → Instagram).
3. Un **hosting** cu adresă publică HTTPS, care rulează non-stop. Meta și TikTok descarcă fișierele de pe serverul tău, iar programările se publică doar dacă serverul este pornit la ora aleasă. Ai nevoie și de un **disc persistent** pentru folderul `data/`.
   - Variante simple: **Render** (plan Starter + Disk), **Railway** (cu Volume) sau un VPS mic (Hetzner sau DigitalOcean).
   - Planurile gratuite care „adorm” serverul **nu** sunt potrivite pentru programări.

## 2. Pune aplicația online (exemplu: Render)

1. Urcă folderul într-un repository GitHub (privat).
2. Pe Render: New → **Web Service** → alegi repo-ul.
   - Build command: *(gol)* · Start command: `node server.js`
   - Adaugă un **Disk** montat la `/var/data`.
3. La **Environment**, adaugă variabilele din `.env.example`:
   - `PUBLIC_URL` = adresa primită de la Render, de exemplu `https://palmyra-publisher.onrender.com` (sau domeniul tău).
   - `APP_PASSWORD` = parola portalului.
   - `SESSION_SECRET` = un șir lung și aleator.
   - `DATA_DIR` = `/var/data`
   - Cheile Meta și TikTok le completezi după pașii 3 și 4.
4. Deschide adresa și intră cu parola. În „Conturi” o să vezi ce chei lipsesc.

> Local, pentru probă: copiezi `.env.example` în `.env`, îl completezi și rulezi `npm start`. Pentru publicare reală, însă, Meta și TikTok au nevoie de o adresă publică HTTPS. Local poți folosi un tunel, de exemplu `cloudflared tunnel --url http://localhost:3000`, și pui adresa tunelului în `PUBLIC_URL`.

## 3. Facebook + Instagram (Meta)

1. Intră pe [developers.facebook.com](https://developers.facebook.com) → **My Apps → Create App**. Alege tipul **Business** și cazurile de utilizare:
   - **Manage everything on your Page** (pentru pagina de Facebook)
   - **Manage messaging & content on Instagram** (pentru Instagram)
2. **App settings → Basic**:
   - *App domains:* domeniul tău (fără https://)
   - *Privacy Policy URL:* `PUBLIC_URL/privacy`
   - *Terms of Service URL:* `PUBLIC_URL/terms`
   - Copiază **App ID** în `META_APP_ID` și **App Secret** în `META_APP_SECRET`.
3. **Facebook Login → Settings** → *Valid OAuth Redirect URIs*: `PUBLIC_URL/auth/meta/callback`
4. Permisiuni (la cazul de utilizare pentru pagină): `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `business_management`, `instagram_basic`, `instagram_content_publish`.
5. **Instagram → API setup with Instagram login**:
   - Copiază **Instagram app ID** în `INSTAGRAM_APP_ID` și **Instagram app secret** în `INSTAGRAM_APP_SECRET`.
   - La *Business login settings → OAuth redirect URIs* pui `PUBLIC_URL/auth/instagram/callback`.
   - Permisiuni: `instagram_business_basic`, `instagram_business_content_publish`.
6. **App roles → Roles**: contul tău de Facebook trebuie să fie Admin. Pentru Instagram, adaugă @traditionalbypalmyra ca **Instagram Tester**. Acceptă invitația din Instagram: Setări → Aplicații și site-uri web → Invitații de tester.
7. Fiind conturile tale, în care ai rol în aplicație, de obicei poți publica fără **App Review**. Dacă Meta cere trecerea în modul *Live* sau acces suplimentar, urmezi pașii din panou.
8. În portal: **Conturi → Conectează-te cu Facebook**. La conectare bifează pagina Traditional by Palmyra (și Instagram-ul, dacă îl afișează). Apoi **Conectează-te cu Instagram**.

> Dacă Instagram e legat de pagină, conectarea Facebook activează automat și Instagram. Logarea separată cu Instagram e opțională, dar recomandată.

## 4. TikTok

1. Intră pe [developers.tiktok.com](https://developers.tiktok.com) → **Manage apps → Connect an app**. Completează icon, nume, descriere și categorie, plus:
   - *Terms of Service URL:* `PUBLIC_URL/terms`
   - *Privacy Policy URL:* `PUBLIC_URL/privacy`
   - *Platform:* **Web**, cu adresa `PUBLIC_URL`
2. **Add products**:
   - **Login Kit** → *Redirect URI*: `PUBLIC_URL/auth/tiktok/callback`
   - **Content Posting API** → activează **Direct Post**
   - Scopes: `user.info.basic`, `video.publish`
3. **URL properties → Verify domain** (necesar pentru caruselele foto): descarci fișierul `tiktok…txt`, îl pui în folderul `public/` al aplicației (serverul îl servește automat) și apeși *Verify*.
4. Copiază **Client key** în `TIKTOK_CLIENT_KEY` și **Client secret** în `TIKTOK_CLIENT_SECRET`.
5. **Important despre aprobare (audit):** până când TikTok aprobă aplicația, postările se publică **doar ca „Doar eu” (privat)**, iar contul TikTok trebuie să fie setat temporar pe privat. Pentru postări publice:
   - trimiți aplicația la **review/audit** din panou;
   - îți trebuie o înregistrare video a fluxului: logare, încărcare, alegerea vizibilității, publicare;
   - interfața respectă deja regulile TikTok: numele contului afișat, vizibilitate fără valoare implicită, comutatoare pentru comentarii/duet/stitch, dezvăluirea conținutului comercial și textul de consimțământ.
6. În portal: **Conturi → Conectează-te cu TikTok**.

## 5. Cum folosești aplicația

1. **Postare nouă** → tragi fotografiile sau video-ul. Ordinea de acolo este ordinea din carusel, iar cu „‹” muți un element la stânga.
2. Scrii **textul de bază**: se copiază automat în fiecare destinație bifată. După ce modifici o destinație, ea nu se mai sincronizează.
3. Bifezi destinațiile. Cele care nu se potrivesc cu materialul sunt gri și scrie de ce, de exemplu „necesită exact un video”.
4. Pentru fiecare destinație alegi **Acum** sau **La ora…**. Sus ai și o oră implicită pentru tot ce bifezi.
5. Pentru TikTok alegi vizibilitatea și setările, apoi **Publică / Programează**.
6. Urmărești totul în **Programări & istoric**.

**Formate recomandate**
- Fotografii: orice JPG/PNG/WebP. Se convertesc automat în JPG și se micșorează la maximum 1920 px. În feedul Instagram, raportul trebuie să fie între 4:5 (vertical) și 1.91:1 (orizontal).
- Video: MP4 (H.264 + AAC) sau MOV. Pentru Reels și TikTok folosește formatul vertical 9:16, 1080×1920. Reels pe Facebook: între 3 și 90 de secunde.

## 6. Bine de știut

- Fișierele încărcate stau pe server până se publică tot, apoi se șterg automat după 72 de ore (`MEDIA_KEEP_HOURS`).
- Accesul TikTok se reînnoiește automat la fiecare 24 h, iar cel Instagram la 60 de zile. Dacă nu folosești TikTok un an întreg, trebuie să te reconectezi.
- Dacă serverul se oprește în mijlocul unei publicări, aplicația **nu** republică automat, ca să nu apară dubluri. Verifici pe platformă și apeși „Reîncearcă” dacă e nevoie.
- Platformele au limite zilnice de postări prin API. Pentru un singur brand, nu le atingi în mod normal.
- Fișierul `data/store.json` conține tokenurile de acces: nu-l partaja și nu-l urca pe GitHub (e deja în `.gitignore`).

## Structura

```
server.js          serverul (portal, API, programator)
lib/meta.js        Facebook Page + Instagram (Graph API)
lib/instagram.js   logarea directă cu Instagram
lib/tiktok.js      TikTok Content Posting API
lib/publisher.js   destinații, validare, programare
public/            interfața (portal, postare nouă, istoric, login, privacy, terms)
```
