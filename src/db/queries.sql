-- 1. Kitoblar, mualliflar va kategoriyalar katalogi
SELECT b.title, STRING_AGG(DISTINCT a.author_name, ', ' ORDER BY a.author_name) AS authors,
       c.category_name, b.published_year
FROM lib_books b
JOIN lib_categories c ON c.category_id = b.category_id
LEFT JOIN lib_book_authors ba ON ba.book_id = b.book_id
LEFT JOIN lib_authors a ON a.author_id = ba.author_id
GROUP BY b.book_id, c.category_name
ORDER BY b.title;

-- 2. Kitob nomi bo'yicha qidirish
SELECT book_id, title, isbn, published_year
FROM lib_books
WHERE LOWER(title) LIKE '%clean%'
ORDER BY title;

-- 3. Nashr yili bo'yicha filtrlash va saralash
SELECT title, published_year
FROM lib_books
WHERE published_year >= 2010
ORDER BY published_year DESC, title;

-- 4. Mavjud nusxalar va zaxira foizi
SELECT title, total_copies, available_copies, available_percent
FROM v_book_inventory
WHERE available_copies > 0
ORDER BY available_percent DESC, title;

-- 5. Kategoriyalar bo'yicha kitoblar soni
SELECT c.category_name, COUNT(b.book_id) AS book_count
FROM lib_categories c
LEFT JOIN lib_books b ON b.category_id = c.category_id
GROUP BY c.category_id, c.category_name
ORDER BY book_count DESC, c.category_name;

-- 6. Bir nechta kitobi bor mualliflar
SELECT a.author_name, COUNT(ba.book_id) AS book_count
FROM lib_authors a
JOIN lib_book_authors ba ON ba.author_id = a.author_id
GROUP BY a.author_id, a.author_name
HAVING COUNT(ba.book_id) >= 2
ORDER BY book_count DESC, a.author_name;

-- 7. Mualliflarning kitoblari va kategoriyalari
SELECT a.author_name, b.title, c.category_name
FROM lib_authors a
JOIN lib_book_authors ba ON ba.author_id = a.author_id
JOIN lib_books b ON b.book_id = ba.book_id
JOIN lib_categories c ON c.category_id = b.category_id
ORDER BY a.author_name, b.title;

-- 8. Muallifi biriktirilmagan kitoblar
SELECT b.book_id, b.title
FROM lib_books b
WHERE NOT EXISTS (
    SELECT 1 FROM lib_book_authors ba WHERE ba.book_id = b.book_id
)
ORDER BY b.title;

-- 9. O'zbekistonlik mualliflar va kitoblari
SELECT a.author_name, a.country,
       STRING_AGG(b.title, ', ' ORDER BY b.title) AS books
FROM lib_authors a
LEFT JOIN lib_book_authors ba ON ba.author_id = a.author_id
LEFT JOIN lib_books b ON b.book_id = ba.book_id
WHERE a.country = 'O''zbekiston'
GROUP BY a.author_id, a.author_name, a.country
ORDER BY a.author_name;

-- 10. Eng yangi nashr etilgan kitoblar (ichki so'rov)
SELECT title, published_year
FROM lib_books
WHERE published_year = (SELECT MAX(published_year) FROM lib_books)
ORDER BY title;

-- 11. Kamida bitta kitobi bor mualliflar
SELECT a.author_name
FROM lib_authors a
WHERE EXISTS (
    SELECT 1 FROM lib_book_authors ba WHERE ba.author_id = a.author_id
)
ORDER BY a.author_name;

-- 12. Hozir ijarada bo'lmagan kitoblar
SELECT b.title, b.available_copies
FROM lib_books b
WHERE NOT EXISTS (
    SELECT 1 FROM lib_loans l
    WHERE l.book_id = b.book_id AND l.status IN ('ACTIVE', 'OVERDUE')
)
ORDER BY b.title;

-- 13. O'rtachadan ko'p asari bor mualliflar (korrelyatsiyalangan so'rov)
SELECT a.author_name,
       (SELECT COUNT(*) FROM lib_book_authors ba WHERE ba.author_id = a.author_id) AS book_count
FROM lib_authors a
WHERE (SELECT COUNT(*) FROM lib_book_authors ba WHERE ba.author_id = a.author_id) >
      (SELECT AVG(author_book_count)
       FROM (SELECT COUNT(*) AS author_book_count
             FROM lib_book_authors GROUP BY author_id) counts)
ORDER BY book_count DESC;

-- 14. Kitob va muallif nomlarini UNION orqali birlashtirish
SELECT 'Kitob' AS item_type, title AS item_name FROM lib_books
UNION
SELECT 'Muallif' AS item_type, author_name AS item_name FROM lib_authors
ORDER BY item_type, item_name;

-- 15. Kechikkan ijaralar va kechikish kunlari
SELECT b.title, u.full_name,
       GREATEST(CURRENT_DATE - l.due_date, 0) AS overdue_days
FROM lib_loans l
JOIN lib_books b ON b.book_id = l.book_id
JOIN lib_users u ON u.user_id = l.user_id
WHERE l.status = 'OVERDUE'
ORDER BY overdue_days DESC;

-- 16. To'lanmagan jarimalar foydalanuvchi bo'yicha
SELECT u.full_name, SUM(f.amount) AS total_unpaid_fines
FROM lib_fines f
JOIN lib_loans l ON l.loan_id = f.loan_id
JOIN lib_users u ON u.user_id = l.user_id
WHERE f.is_paid = 'NO'
GROUP BY u.user_id, u.full_name
ORDER BY total_unpaid_fines DESC;

-- 17. Kitob nusxalarining o'rtacha mavjudligi
SELECT ROUND(AVG(available_copies::numeric / NULLIF(total_copies, 0) * 100), 2) AS average_available_percent
FROM lib_books;

-- 18. Yangi kategoriya qo'shish (ilovada admin kategoriyalar sahifasidan bajariladi)
INSERT INTO lib_categories (category_name)
VALUES ('Sayohat')
ON CONFLICT (category_name) DO NOTHING
RETURNING category_id, category_name;

-- 19. Muddati o'tgan ijaralarni belgilash (ilovada admin ijaralar sahifasidan bajariladi)
UPDATE lib_loans
SET status = 'OVERDUE'
WHERE status = 'ACTIVE' AND due_date < CURRENT_DATE
RETURNING loan_id, status, due_date;

-- 20. Ishlatilmayotgan kategoriyani o'chirish (ilovada admin kategoriyalar sahifasidan bajariladi)
DELETE FROM lib_categories c
WHERE c.category_name = 'Sayohat'
  AND NOT EXISTS (SELECT 1 FROM lib_books b WHERE b.category_id = c.category_id)
RETURNING category_id, category_name;
