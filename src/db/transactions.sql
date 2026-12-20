-- 1-senario: kitobni ijaraga berish; trigger bo'sh nusxani kamaytiradi.
BEGIN;

SELECT available_copies
FROM lib_books
WHERE book_id = 1
FOR UPDATE;

INSERT INTO lib_loans (user_id, book_id, loan_date, due_date, status)
SELECT 2, 1, CURRENT_DATE, CURRENT_DATE + 14, 'ACTIVE'
WHERE EXISTS (
    SELECT 1 FROM lib_books WHERE book_id = 1 AND available_copies > 0
);

-- Tekshirib bo'lgach COMMIT qiling; xato bo'lsa ROLLBACK qiling.
COMMIT;

-- 2-senario: kitobni qaytarish va kechikkan bo'lsa jarimani yozish.
BEGIN;

SELECT loan_id, status, due_date
FROM lib_loans
WHERE loan_id = 2
FOR UPDATE;

UPDATE lib_loans
SET status = 'RETURNED', return_date = CURRENT_DATE
WHERE loan_id = 2 AND status <> 'RETURNED';

-- Trigger inventardagi mavjud nusxani qaytaradi.
INSERT INTO lib_fines (loan_id, amount, is_paid)
SELECT loan_id, GREATEST(CURRENT_DATE - due_date, 0) * 5000, 'NO'
FROM lib_loans
WHERE loan_id = 2 AND due_date < CURRENT_DATE
ON CONFLICT (loan_id) DO NOTHING;

COMMIT;

-- Istalgan namunani bekor qilish uchun COMMIT o'rniga ROLLBACK bajaring.
