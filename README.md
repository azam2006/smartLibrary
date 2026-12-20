# SmartLibrary

PostgreSQL va Express.js asosidagi 7 ta bog'langan jadvalga ega kutubxona loyihasi.

## Ishga tushirish

1. PostgreSQL'da `group_project` nomli bo'sh database yarating.
2. `src/db/gruop_project.sql`, `src/db/advanced.sql`, so'ng `src/db/access_control.sql` fayllarini shu bazada bajaring. Schema skripti mavjud demo jadvallarni buzmay, parol xeshini qo'shib migratsiya qiladi.
3. `.env.example` faylini `.env` sifatida nusxalang va PostgreSQL ulanish ma'lumotlarini kiriting.
4. `npm install`
5. `npm run dev` yoki `npm start` qiling; backend xatolari server ishlayotgan terminalda ham ko'rinadi.
6. Brauzerda `http://localhost:3000`

## Render deployment

- Build command: `npm install`; start command: `npm start`.
- Set `DATABASE_URL` to the PostgreSQL internal connection URL and generate a strong `JWT_SECRET` in Render. `DATABASE_URL` takes precedence over the local `DB_*` settings.
- Render's free PostgreSQL database expires after 30 days, and free web services sleep after inactivity. Back up the database before it expires.

## Demo kirish

- Administrator: `azamjon.admin@gmail.com` / `Admin@123`
- Oddiy foydalanuvchi: `jasur.alimov@gmail.com` / `User@123`

Parollar bazada `scrypt` xeshi ko'rinishida saqlanadi. Bu loginlar faqat loyiha namoyishi uchun; haqiqiy foydalanuvchilar uchun alohida parollar va xavfsiz parol tiklash jarayoni kerak.

## Asosiy papkalar

- `src/db/gruop_project.sql` - jadvallar, cheklovlar va test ma'lumotlari
- `src/db/advanced.sql` - view va triggerlar
- `src/db/queries.sql` - 20 ta SQL so'rov
- `src/db/transactions.sql` - ikkita tranzaksiya ssenariysi
- `src/db/access_control.sql` - admin va user rollari
- `server.js` - Express API; `src/backend/db.js` - PostgreSQL `Pool` ulanishi
- `src/public/` - frontend

Veb-ilovada `Kitoblar`, `Mualliflar`, `Kategoriyalar`, `Ijaralar` va `Hisobotlar` sahifalari mavjud. Kitoblarni qidirish, nashr yili va kategoriya bo'yicha filtrlash, mavjud nusxalar yoki ijaralar soni bo'yicha saralash mumkin. Mualliflar mamlakat va kitoblar soni bo'yicha filtrlash imkoniga ega. Administrator kategoriyalarni boshqaradi va kechikkan ijaralarni yangilaydi. 20 ta SQL so'rovning amaliy natijalari shu sahifalardagi qidiruv, filtr, saralash, tahrirlash va hisobotlarda qo'llanadi; SQL matnini ko'rsatadigan alohida sahifa yo'q.

## ER munosabatlar

- `lib_categories` 1:M `lib_books`
- `lib_books` M:N `lib_authors` orqali `lib_book_authors`
- `lib_users` 1:M `lib_loans`
- `lib_books` 1:M `lib_loans`
- `lib_loans` 1:1 `lib_fines`

## Ruxsatlar

- ADMIN: barcha CRUD operatsiyalar, ijarani berish/qaytarish, foydalanuvchilarni ko'rish
- USER: kitoblarni ko'rish va o'z nomidan ijaraga olish; tahrirlash, o'chirish va boshqaruv amallari yo'q
