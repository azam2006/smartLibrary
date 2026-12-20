-- Kutubxona ma'lumotlar bazasi uchun PostgreSQL view'lari.
-- Ijara inventar triggerlari gruop_project.sql faylida sample data'dan oldin yaratiladi.

CREATE OR REPLACE VIEW v_active_loans AS
SELECT l.loan_id,
       u.full_name AS reader_name,
       b.title,
       l.loan_date,
       l.due_date,
       CASE
         WHEN l.status = 'RETURNED' THEN 'Qaytarilgan'
         WHEN l.due_date < CURRENT_DATE THEN 'Muddati o''tgan'
         ELSE 'Faol'
       END AS loan_status
FROM lib_loans l
JOIN lib_users u ON u.user_id = l.user_id
JOIN lib_books b ON b.book_id = l.book_id;

CREATE OR REPLACE VIEW v_book_inventory AS
SELECT c.category_name,
       b.book_id,
       b.title,
       b.isbn,
       b.total_copies,
       b.available_copies,
       ROUND((b.available_copies::numeric * 100) / NULLIF(b.total_copies, 0), 1) AS available_percent
FROM lib_books b
JOIN lib_categories c ON c.category_id = b.category_id;
