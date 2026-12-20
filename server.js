require('dotenv').config();

const express = require('express');
const cors = require('cors');
const path = require('path');
const jwt = require('jsonwebtoken');
const { scryptSync, timingSafeEqual } = require('crypto');
const { pool } = require('./src/backend/db');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  throw new Error('JWT_SECRET .env faylida sozlanishi kerak');
}

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'src', 'public')));

function sendError(res, error, status) {
  console.error(error);
  return res.status(status).json({ error: error.message });
}

function auth(requiredRole) {
  return (req, res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Avtorizatsiya talab qilinadi' });

    try {
      req.user = jwt.verify(token, JWT_SECRET);
      if (requiredRole === 'ADMIN' && req.user.role !== 'ADMIN') {
        return res.status(403).json({ error: 'Administrator ruxsati talab qilinadi' });
      }
      next();
    } catch {
      return res.status(401).json({ error: 'Yaroqsiz yoki eskirgan token' });
    }
  };
}

function verifyPassword(password, encodedHash) {
  const [algorithm, salt, hash] = String(encodedHash || '').split('$');
  if (algorithm !== 'scrypt' || !salt || !hash) return false;

  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(password, salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Email va parol kiritilishi kerak' });
  }

  try {
    const result = await pool.query(
      `SELECT user_id, full_name, email, user_role, password_hash
       FROM lib_users
       WHERE LOWER(email) = LOWER($1)`,
      [email]
    );
    const user = result.rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Email yoki parol noto‘g‘ri' });
    }

    const token = jwt.sign(
      { id: user.user_id, name: user.full_name, role: user.user_role },
      JWT_SECRET,
      { expiresIn: '8h' }
    );
    return res.json({
      token,
      user: { id: user.user_id, name: user.full_name, email: user.email, role: user.user_role },
    });
  } catch (error) {
    return sendError(res, error, 500);
  }
});

app.get('/api/me', auth(), (req, res) => res.json(req.user));

app.get('/api/dashboard', auth(), async (req, res) => {
  try {
    const [counts, overdue, categories] = await Promise.all([
      pool.query(`SELECT
        (SELECT COUNT(*) FROM lib_books) AS books,
        (SELECT COUNT(*) FROM lib_users) AS users,
        (SELECT COUNT(*) FROM lib_loans WHERE status = 'ACTIVE') AS active_loans,
        (SELECT COUNT(*) FROM lib_fines WHERE is_paid = 'NO') AS unpaid_fines`),
      pool.query(`SELECT b.title, u.full_name,
        GREATEST(CURRENT_DATE - l.due_date::date, 0) AS overdue_days
        FROM lib_loans l
        JOIN lib_users u ON u.user_id = l.user_id
        JOIN lib_books b ON b.book_id = l.book_id
        WHERE l.status = 'OVERDUE'
        ORDER BY overdue_days DESC`),
      pool.query(`SELECT c.category_name, COUNT(*) AS loan_count
        FROM lib_categories c
        JOIN lib_books b ON b.category_id = c.category_id
        JOIN lib_loans l ON l.book_id = b.book_id
        GROUP BY c.category_name
        ORDER BY loan_count DESC
        LIMIT 5`),
    ]);
    return res.json({
      counts: toUpperKeys(counts.rows[0]),
      overdue: overdue.rows.map(toUpperKeys),
      categories: categories.rows.map(toUpperKeys),
    });
  } catch (error) {
    return sendError(res, error, 500);
  }
});

function toUpperKeys(row) {
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key.toUpperCase(), value]));
}

function upperRows(rows) {
  return rows.map(toUpperKeys);
}

function parseIdList(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error('IDlar ro‘yxati array bo‘lishi kerak');
  const ids = [...new Set(value.map(Number))];
  if (ids.some(id => !Number.isSafeInteger(id) || id < 1)) {
    throw new Error('ID qiymati noto‘g‘ri');
  }
  return ids;
}

async function replaceBookAuthors(client, bookId, authorIds) {
  await client.query('DELETE FROM lib_book_authors WHERE book_id = $1', [bookId]);
  for (const authorId of authorIds) {
    await client.query(
      'INSERT INTO lib_book_authors (book_id, author_id) VALUES ($1, $2)',
      [bookId, authorId]
    );
  }
}

async function replaceAuthorBooks(client, authorId, bookIds) {
  await client.query('DELETE FROM lib_book_authors WHERE author_id = $1', [authorId]);
  for (const bookId of bookIds) {
    await client.query(
      'INSERT INTO lib_book_authors (book_id, author_id) VALUES ($1, $2)',
      [bookId, authorId]
    );
  }
}

app.get('/api/books', auth(), async (req, res) => {
  const search = String(req.query.search || '');
  const category = String(req.query.category || '');
  const filter = String(req.query.filter || 'all');
  const sort = String(req.query.sort || 'title');
  const yearFrom = req.query.yearFrom ? Number(req.query.yearFrom) : null;
  const authorId = req.query.authorId ? Number(req.query.authorId) : null;
  const filters = {
    all: '',
    available: 'AND b.available_copies > 0',
    no_author: `AND NOT EXISTS (SELECT 1 FROM lib_book_authors missing WHERE missing.book_id = b.book_id)`,
    not_loaned: `AND NOT EXISTS (SELECT 1 FROM lib_loans active WHERE active.book_id = b.book_id AND active.status IN ('ACTIVE', 'OVERDUE'))`,
  };
  const orderings = {
    title: 'b.title ASC',
    most_available: 'b.available_copies DESC, b.title ASC',
    most_borrowed: 'COUNT(DISTINCT l.loan_id) DESC, b.title ASC',
    newest: 'b.published_year DESC NULLS LAST, b.title ASC',
  };
  if (!Object.prototype.hasOwnProperty.call(filters, filter)) {
    return res.status(400).json({ error: 'Kitob filtri noto‘g‘ri' });
  }
  if (!Object.prototype.hasOwnProperty.call(orderings, sort)) {
    return res.status(400).json({ error: 'Saralash turi noto‘g‘ri' });
  }
  if (yearFrom !== null && (!Number.isInteger(yearFrom) || yearFrom < 1450 || yearFrom > 2100)) {
    return res.status(400).json({ error: 'Nashr yili noto‘g‘ri' });
  }
  if (authorId !== null && (!Number.isSafeInteger(authorId) || authorId < 1)) {
    return res.status(400).json({ error: 'Muallif tanlovi noto‘g‘ri' });
  }
  try {
    const result = await pool.query(
      `SELECT b.book_id, b.category_id, b.title, b.isbn, b.published_year,
        b.total_copies, b.available_copies, c.category_name,
        COALESCE(ARRAY_AGG(DISTINCT a.author_id) FILTER (WHERE a.author_id IS NOT NULL), ARRAY[]::integer[]) AS author_ids,
        COALESCE(STRING_AGG(DISTINCT a.author_name, ', ' ORDER BY a.author_name), '') AS author_names,
        COUNT(DISTINCT l.loan_id)::integer AS loan_count
       FROM lib_books b
       JOIN lib_categories c ON c.category_id = b.category_id
       LEFT JOIN lib_book_authors ba ON ba.book_id = b.book_id
       LEFT JOIN lib_authors a ON a.author_id = ba.author_id
       LEFT JOIN lib_loans l ON l.book_id = b.book_id
       WHERE ($1 = '' OR LOWER(b.title) LIKE '%' || LOWER($1) || '%'
         OR LOWER(b.isbn) LIKE '%' || LOWER($1) || '%'
         OR EXISTS (SELECT 1 FROM lib_book_authors search_ba
                    JOIN lib_authors search_a ON search_a.author_id = search_ba.author_id
                    WHERE search_ba.book_id = b.book_id
                      AND LOWER(search_a.author_name) LIKE '%' || LOWER($1) || '%'))
         AND ($2 = '' OR c.category_name = $2)
         AND ($3::integer IS NULL OR b.published_year >= $3)
         AND ($4::integer IS NULL OR EXISTS (
           SELECT 1 FROM lib_book_authors author_filter
           WHERE author_filter.book_id = b.book_id AND author_filter.author_id = $4
         ))
         ${filters[filter]}
       GROUP BY b.book_id, c.category_name
       ORDER BY ${orderings[sort]}`,
      [search, category, yearFrom, authorId]
    );
    return res.json(upperRows(result.rows));
  } catch (error) {
    return sendError(res, error, 500);
  }
});

app.post('/api/books', auth('ADMIN'), async (req, res) => {
  const { category_id, title, isbn, published_year, total_copies } = req.body;
  if (!category_id || !title || !isbn || total_copies == null) {
    return res.status(400).json({ error: "Majburiy maydonlar to'ldirilmagan" });
  }
  const client = await pool.connect();
  try {
    const authorIds = parseIdList(req.body.author_ids);
    await client.query('BEGIN');
    const result = await client.query(
      `INSERT INTO lib_books
        (category_id, title, isbn, published_year, total_copies, available_copies)
       VALUES ($1, $2, $3, $4, $5, $5)
       RETURNING book_id`,
      [category_id, title, isbn, published_year || null, total_copies]
    );
    await replaceBookAuthors(client, result.rows[0].book_id, authorIds);
    await client.query('COMMIT');
    return res.status(201).json({ book_id: result.rows[0].book_id });
  } catch (error) {
    await client.query('ROLLBACK');
    return sendError(res, error, 400);
  } finally {
    client.release();
  }
});

app.put('/api/books/:id', auth('ADMIN'), async (req, res) => {
  const { category_id, title, isbn, published_year, total_copies, available_copies } = req.body;
  const client = await pool.connect();
  try {
    const authorIds = req.body.author_ids === undefined ? null : parseIdList(req.body.author_ids);
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE lib_books
       SET category_id = $1, title = $2, isbn = $3, published_year = $4,
           total_copies = $5, available_copies = $6
       WHERE book_id = $7
       RETURNING book_id`,
      [category_id, title, isbn, published_year || null, total_copies, available_copies, req.params.id]
    );
    if (authorIds !== null) await replaceBookAuthors(client, req.params.id, authorIds);
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Kitob topilmadi' });
    }
    await client.query('COMMIT');
    return res.json({ message: 'Kitob yangilandi' });
  } catch (error) {
    await client.query('ROLLBACK');
    return sendError(res, error, 400);
  } finally {
    client.release();
  }
});

app.delete('/api/books/:id', auth('ADMIN'), async (req, res) => {
  try {
    const result = await pool.query(
      `DELETE FROM lib_books WHERE book_id = $1 RETURNING book_id`,
      [req.params.id]
    );
    if (!result.rowCount) return res.status(404).json({ error: 'Kitob topilmadi' });
    return res.json({ message: 'Kitob o‘chirildi' });
  } catch (error) {
    return sendError(res, error, 400);
  }
});

app.get('/api/authors', auth(), async (req, res) => {
  const search = String(req.query.search || '');
  const country = String(req.query.country || '');
  const filter = String(req.query.filter || 'all');
  const authorFilters = {
    all: '',
    has_books: 'HAVING COUNT(DISTINCT b.book_id) > 0',
    multiple_books: 'HAVING COUNT(DISTINCT b.book_id) >= 2',
    above_average: `HAVING COUNT(DISTINCT b.book_id) >
      (SELECT AVG(book_count)
       FROM (SELECT COUNT(*) AS book_count FROM lib_book_authors GROUP BY author_id) counts)`,
  };
  if (!Object.prototype.hasOwnProperty.call(authorFilters, filter)) {
    return res.status(400).json({ error: 'Muallif filtri noto‘g‘ri' });
  }
  try {
    const result = await pool.query(
      `SELECT a.author_id, a.author_name, a.country,
        COALESCE(ARRAY_AGG(DISTINCT b.book_id) FILTER (WHERE b.book_id IS NOT NULL), ARRAY[]::integer[]) AS book_ids,
        COALESCE(STRING_AGG(DISTINCT b.title, ', ' ORDER BY b.title), '') AS book_titles,
        COALESCE(STRING_AGG(DISTINCT b.title || ' (' || c.category_name || ')', ', '
          ORDER BY b.title || ' (' || c.category_name || ')'), '') AS book_details,
        COUNT(DISTINCT b.book_id)::integer AS book_count
       FROM lib_authors a
       LEFT JOIN lib_book_authors ba ON ba.author_id = a.author_id
       LEFT JOIN lib_books b ON b.book_id = ba.book_id
       LEFT JOIN lib_categories c ON c.category_id = b.category_id
       WHERE ($1 = '' OR LOWER(a.author_name) LIKE '%' || LOWER($1) || '%'
         OR LOWER(COALESCE(a.country, '')) LIKE '%' || LOWER($1) || '%')
         AND ($2 = '' OR a.country = $2)
       GROUP BY a.author_id
       ${authorFilters[filter]}
       ORDER BY a.author_name`,
      [search, country]
    );
    return res.json(upperRows(result.rows));
  } catch (error) {
    return sendError(res, error, 500);
  }
});

app.get('/api/authors/countries', auth(), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT DISTINCT country FROM lib_authors
       WHERE country IS NOT NULL AND country <> ''
       ORDER BY country`
    );
    return res.json(result.rows.map(row => row.country));
  } catch (error) {
    return sendError(res, error, 500);
  }
});

app.post('/api/authors', auth('ADMIN'), async (req, res) => {
  const { author_name, country } = req.body;
  if (!author_name || !author_name.trim()) {
    return res.status(400).json({ error: 'Muallif ismini kiriting' });
  }
  const client = await pool.connect();
  try {
    const bookIds = parseIdList(req.body.book_ids);
    await client.query('BEGIN');
    const result = await client.query(
      `INSERT INTO lib_authors (author_name, country)
       VALUES ($1, $2)
       RETURNING author_id`,
      [author_name.trim(), country || null]
    );
    await replaceAuthorBooks(client, result.rows[0].author_id, bookIds);
    await client.query('COMMIT');
    return res.status(201).json({ author_id: result.rows[0].author_id });
  } catch (error) {
    await client.query('ROLLBACK');
    return sendError(res, error, 400);
  } finally {
    client.release();
  }
});

app.put('/api/authors/:id', auth('ADMIN'), async (req, res) => {
  const { author_name, country } = req.body;
  if (!author_name || !author_name.trim()) {
    return res.status(400).json({ error: 'Muallif ismini kiriting' });
  }
  const client = await pool.connect();
  try {
    const bookIds = req.body.book_ids === undefined ? null : parseIdList(req.body.book_ids);
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE lib_authors
       SET author_name = $1, country = $2
       WHERE author_id = $3
       RETURNING author_id`,
      [author_name.trim(), country || null, req.params.id]
    );
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Muallif topilmadi' });
    }
    if (bookIds !== null) await replaceAuthorBooks(client, req.params.id, bookIds);
    await client.query('COMMIT');
    return res.json({ message: 'Muallif yangilandi' });
  } catch (error) {
    await client.query('ROLLBACK');
    return sendError(res, error, 400);
  } finally {
    client.release();
  }
});

app.delete('/api/authors/:id', auth('ADMIN'), async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM lib_book_authors WHERE author_id = $1', [req.params.id]);
    const result = await client.query(
      'DELETE FROM lib_authors WHERE author_id = $1 RETURNING author_id',
      [req.params.id]
    );
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Muallif topilmadi' });
    }
    await client.query('COMMIT');
    return res.json({ message: 'Muallif va kitob bilan bog‘lanishlari o‘chirildi' });
  } catch (error) {
    await client.query('ROLLBACK');
    return sendError(res, error, 400);
  } finally {
    client.release();
  }
});

app.get('/api/categories', auth(), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT c.category_id, c.category_name, COUNT(b.book_id)::integer AS book_count
       FROM lib_categories c
       LEFT JOIN lib_books b ON b.category_id = c.category_id
       GROUP BY c.category_id
       ORDER BY c.category_name`
    );
    return res.json(upperRows(result.rows));
  } catch (error) {
    return sendError(res, error, 500);
  }
});

app.post('/api/categories', auth('ADMIN'), async (req, res) => {
  const categoryName = String(req.body.category_name || '').trim();
  if (!categoryName) return res.status(400).json({ error: 'Kategoriya nomini kiriting' });
  try {
    const result = await pool.query(
      `INSERT INTO lib_categories (category_name)
       VALUES ($1)
       RETURNING category_id, category_name`,
      [categoryName]
    );
    return res.status(201).json(toUpperKeys(result.rows[0]));
  } catch (error) {
    return sendError(res, error, 400);
  }
});

app.delete('/api/categories/:id', auth('ADMIN'), async (req, res) => {
  try {
    const result = await pool.query(
      `DELETE FROM lib_categories c
       WHERE c.category_id = $1
         AND NOT EXISTS (SELECT 1 FROM lib_books b WHERE b.category_id = c.category_id)
       RETURNING c.category_id`,
      [req.params.id]
    );
    if (result.rowCount) return res.json({ message: 'Bo‘sh kategoriya o‘chirildi' });
    const existing = await pool.query(
      'SELECT category_id FROM lib_categories WHERE category_id = $1',
      [req.params.id]
    );
    if (!existing.rowCount) return res.status(404).json({ error: 'Kategoriya topilmadi' });
    return res.status(409).json({ error: 'Kategoriya ichida kitoblar bor; avval ularni boshqa kategoriyaga o‘tkazing' });
  } catch (error) {
    return sendError(res, error, 400);
  }
});

app.get('/api/users', auth('ADMIN'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT user_id, full_name, email, user_role, created_at
       FROM lib_users ORDER BY full_name`
    );
    return res.json(upperRows(result.rows));
  } catch (error) {
    return sendError(res, error, 500);
  }
});

app.get('/api/loans', auth(), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT l.loan_id, u.full_name, b.title, l.loan_date, l.due_date,
        l.return_date, l.status
       FROM lib_loans l
       JOIN lib_users u ON u.user_id = l.user_id
       JOIN lib_books b ON b.book_id = l.book_id
       ORDER BY l.loan_date DESC`
    );
    return res.json(upperRows(result.rows));
  } catch (error) {
    return sendError(res, error, 500);
  }
});

app.post('/api/loans/mark-overdue', auth('ADMIN'), async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE lib_loans
       SET status = 'OVERDUE'
       WHERE status = 'ACTIVE' AND due_date < CURRENT_DATE
       RETURNING loan_id, status, due_date`
    );
    return res.json({
      message: `${result.rowCount} ta ijara kechikkan deb belgilandi`,
      rows: upperRows(result.rows),
      rowCount: result.rowCount,
    });
  } catch (error) {
    return sendError(res, error, 400);
  }
});

app.post('/api/loans/borrow', auth(), async (req, res) => {
  const { user_id, book_id, due_date } = req.body;
  const borrowerId = req.user.role === 'ADMIN' ? user_id : req.user.id;
  if (!borrowerId || !book_id || !due_date) {
    return res.status(400).json({ error: 'Barcha maydonlar majburiy' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const book = await client.query(
      `SELECT available_copies FROM lib_books WHERE book_id = $1 FOR UPDATE`,
      [book_id]
    );
    if (!book.rowCount || book.rows[0].available_copies < 1) {
      throw new Error('Kitob nusxasi mavjud emas');
    }
    await client.query(
      `INSERT INTO lib_loans (user_id, book_id, loan_date, due_date, status)
       VALUES ($1, $2, CURRENT_DATE, $3, 'ACTIVE')`,
      [borrowerId, book_id, due_date]
    );
    await client.query('COMMIT');
    return res.status(201).json({ message: 'Kitob ijaraga berildi' });
  } catch (error) {
    await client.query('ROLLBACK');
    return sendError(res, error, 400);
  } finally {
    client.release();
  }
});

app.post('/api/loans/:id/return', auth('ADMIN'), async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const loan = await client.query(
      `SELECT loan_id, status FROM lib_loans WHERE loan_id = $1 FOR UPDATE`,
      [req.params.id]
    );
    if (!loan.rowCount) throw new Error('Ijara topilmadi');
    if (loan.rows[0].status === 'RETURNED') throw new Error('Bu ijara allaqachon qaytarilgan');

    const updated = await client.query(
      `UPDATE lib_loans
       SET return_date = CURRENT_DATE, status = 'RETURNED'
       WHERE loan_id = $1
       RETURNING loan_id`,
      [req.params.id]
    );
    await client.query(
      `INSERT INTO lib_fines (loan_id, amount, is_paid)
       SELECT loan_id, GREATEST(CURRENT_DATE - due_date::date, 0) * 5000, 'NO'
       FROM lib_loans
       WHERE loan_id = $1 AND due_date < CURRENT_DATE
       ON CONFLICT (loan_id) DO NOTHING`,
      [req.params.id]
    );
    await client.query('COMMIT');
    return res.json({ message: 'Kitob qaytarildi', loan_id: updated.rows[0].loan_id });
  } catch (error) {
    await client.query('ROLLBACK');
    return sendError(res, error, 400);
  } finally {
    client.release();
  }
});

app.get('/api/reports/overdue', auth(), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT u.full_name, b.title,
        GREATEST(CURRENT_DATE - l.due_date::date, 0) AS overdue_days
       FROM lib_loans l
       JOIN lib_users u ON u.user_id = l.user_id
       JOIN lib_books b ON b.book_id = l.book_id
       WHERE l.status = 'OVERDUE'
       ORDER BY overdue_days DESC`
    );
    return res.json(upperRows(result.rows));
  } catch (error) {
    return sendError(res, error, 500);
  }
});

app.get('/api/reports/fines', auth(), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT f.fine_id, u.full_name, b.title, f.amount, f.is_paid
       FROM lib_fines f
       JOIN lib_loans l ON l.loan_id = f.loan_id
       JOIN lib_users u ON u.user_id = l.user_id
       JOIN lib_books b ON b.book_id = l.book_id
       ORDER BY f.created_at DESC`
    );
    return res.json(upperRows(result.rows));
  } catch (error) {
    return sendError(res, error, 500);
  }
});

app.get('/api/reports/unpaid-fines-by-user', auth(), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT u.user_id, u.full_name, SUM(f.amount) AS total_unpaid_fines
       FROM lib_fines f
       JOIN lib_loans l ON l.loan_id = f.loan_id
       JOIN lib_users u ON u.user_id = l.user_id
       WHERE f.is_paid = 'NO'
       GROUP BY u.user_id, u.full_name
       ORDER BY total_unpaid_fines DESC`
    );
    return res.json(upperRows(result.rows));
  } catch (error) {
    return sendError(res, error, 500);
  }
});

app.get('/api/reports/catalog-union', auth(), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT 'Kitob' AS item_type, title AS item_name FROM lib_books
       UNION
       SELECT 'Muallif' AS item_type, author_name AS item_name FROM lib_authors
       ORDER BY item_type, item_name`
    );
    return res.json(upperRows(result.rows));
  } catch (error) {
    return sendError(res, error, 500);
  }
});

app.get('/api/reports/inventory-summary', auth(), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT ROUND(AVG(available_copies::numeric / NULLIF(total_copies, 0) * 100), 2) AS average_available_percent
       FROM lib_books`
    );
    return res.json(toUpperKeys(result.rows[0]));
  } catch (error) {
    return sendError(res, error, 500);
  }
});

app.get('/api/views/active-loans', auth(), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT loan_id, reader_name, title, loan_date, due_date, loan_status
       FROM v_active_loans
       ORDER BY due_date`
    );
    return res.json(upperRows(result.rows));
  } catch (error) {
    return sendError(res, error, 500);
  }
});

app.get('/api/views/inventory', auth(), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT category_name, book_id, title, isbn, total_copies,
        available_copies, available_percent
       FROM v_book_inventory
       ORDER BY category_name, title`
    );
    return res.json(upperRows(result.rows));
  } catch (error) {
    return sendError(res, error, 500);
  }
});

app.use((error, req, res, next) => {
  console.error(`[${req.method} ${req.originalUrl}]`, error);
  if (res.headersSent) return next(error);
  return res.status(500).json({ error: error.message });
});

app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'src', 'public', 'index.html'));
});

const server = app.listen(PORT, () => {
  console.log(`Kutubxona ilovasi: http://localhost:${PORT}`);
});

function shutdown() {
  server.close(() => {
    pool.end().then(() => process.exit(0)).catch(error => {
      console.error('PostgreSQL pool yopilmadi:', error);
      process.exit(1);
    });
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
