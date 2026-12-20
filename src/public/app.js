const state = { token: localStorage.getItem('token'), user: JSON.parse(localStorage.getItem('user') || 'null') };

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}), ...options.headers },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Server xatosi');
  return data;
}

function table(headers, rows) {
  return `<table><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":"&#039;" }[char]));
}

document.getElementById('loginForm').addEventListener('submit', async event => {
  event.preventDefault();
  try {
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const data = await api('/api/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    state.token = data.token; state.user = data.user;
    localStorage.setItem('token', state.token); localStorage.setItem('user', JSON.stringify(state.user));
    await showApp();
  } catch (error) {
    document.getElementById('loginError').textContent = error.message;
  }
});

document.getElementById('logoutBtn').addEventListener('click', () => {
  localStorage.clear(); location.reload();
});

function showAppError(error) {
  const message = document.getElementById('appError');
  message.textContent = error.message;
  message.hidden = false;
}

async function showPage(name) {
  document.querySelectorAll('.page').forEach(page => page.hidden = page.id !== name);
  document.querySelectorAll('.nav-item').forEach(item => item.classList.toggle('active', item.dataset.page === name));
  document.getElementById('appError').hidden = true;
  try {
    if (name === 'dashboard') await loadDashboard();
    if (name === 'books') await loadBooks();
    if (name === 'authors') await loadAuthors();
    if (name === 'categories') await loadCategories();
    if (name === 'loans') await loadLoans();
    if (name === 'reports') await loadReports();
    if (name === 'users') await loadUsers();
  } catch (error) {
    showAppError(error);
  }
}

document.querySelectorAll('.nav-item').forEach(item => item.addEventListener('click', () => showPage(item.dataset.page)));

async function showApp() {
  document.getElementById('loginPage').hidden = true;
  document.getElementById('appPage').hidden = false;
  document.getElementById('logoutBtn').hidden = false;
  document.getElementById('profileName').textContent = state.user.name;
  document.getElementById('profileRole').textContent = state.user.role;
  document.querySelectorAll('.admin-only').forEach(element => element.hidden = state.user.role !== 'ADMIN');
  document.getElementById('borrowBtn').textContent = state.user.role === 'ADMIN' ? '+ Kitob berish' : '+ Kitob olish';
  try {
    await loadCategories();
  } catch (error) {
    showAppError(error);
  }
  await showPage('dashboard');
}

async function loadCategories() {
  const [categories, authors, books, countries] = await Promise.all([
    api('/api/categories'),
    api('/api/authors'),
    api('/api/books'),
    api('/api/authors/countries'),
  ]);
  const options = categories.map(c => `<option value="${c.CATEGORY_ID}">${esc(c.CATEGORY_NAME)}</option>`).join('');
  document.getElementById('bookAuthorFilter').innerHTML = '<option value="">Barcha mualliflar</option>' + authors.map(author => `<option value="${author.AUTHOR_ID}">${esc(author.AUTHOR_NAME)}</option>`).join('');
  document.getElementById('categoryFilter').innerHTML = '<option value="">Barcha kategoriyalar</option>' + categories.map(c => `<option value="${esc(c.CATEGORY_NAME)}">${esc(c.CATEGORY_NAME)}</option>`).join('');
  document.getElementById('bookCategory').innerHTML = options;
  document.getElementById('bookAuthors').innerHTML = authors.map(a => `<option value="${a.AUTHOR_ID}">${esc(a.AUTHOR_NAME)}</option>`).join('');
  document.getElementById('authorBooks').innerHTML = books.map(b => `<option value="${b.BOOK_ID}">${esc(b.TITLE)}</option>`).join('');
  document.getElementById('authorCountryFilter').innerHTML = '<option value="">Barcha mamlakatlar</option>' + countries.map(country => `<option value="${esc(country)}">${esc(country)}</option>`).join('');
  const isAdmin = state.user.role === 'ADMIN';
  const categoryHeaders = ['Kategoriya', 'Kitoblar'];
  if (isAdmin) categoryHeaders.push('Amallar');
  document.getElementById('categoriesTable').innerHTML = table(categoryHeaders, categories.map(category => `<tr>
    <td><b>${esc(category.CATEGORY_NAME)}</b></td><td>${category.BOOK_COUNT}</td>
    ${isAdmin ? `<td><button class="action" onclick="deleteCategory(${category.CATEGORY_ID})">O‘chirish</button></td>` : ''}
  </tr>`));
}

async function loadDashboard() {
  const data = await api('/api/dashboard');
  const c = data.counts;
  document.getElementById('stats').innerHTML = [
    ['Jami kitoblar', c.BOOKS], ['Foydalanuvchilar', c.USERS],
    ['Faol ijara', c.ACTIVE_LOANS], ['To‘lanmagan jarima', c.UNPAID_FINES]
  ].map(([label, value]) => `<article class="stat"><span>${label}</span><b>${value}</b></article>`).join('');
  document.getElementById('overdueTable').innerHTML = table(['Kitob','Foydalanuvchi','Kun'], data.overdue.map(r => `<tr><td>${esc(r.TITLE)}</td><td>${esc(r.FULL_NAME)}</td><td>${r.OVERDUE_DAYS}</td></tr>`));
  document.getElementById('categoryTable').innerHTML = table(['Kategoriya','Ijaralar'], data.categories.map(r => `<tr><td>${esc(r.CATEGORY_NAME)}</td><td>${r.LOAN_COUNT}</td></tr>`));
}

async function loadBooks() {
  const search = document.getElementById('bookSearch').value;
  const category = document.getElementById('categoryFilter').value;
  const filter = document.getElementById('bookFilter').value;
  const sort = document.getElementById('bookSort').value;
  const yearFrom = document.getElementById('yearFrom').value;
  const authorId = document.getElementById('bookAuthorFilter').value;
  const params = new URLSearchParams({ search, category, filter, sort, authorId });
  if (yearFrom) params.set('yearFrom', yearFrom);
  const books = await api(`/api/books?${params}`);
  const isAdmin = state.user.role === 'ADMIN';
  const headers = ['Nomi', 'Mualliflar', 'Kategoriya', 'ISBN', 'Nashr', 'Nusxa', 'Ijaralar'];
  if (isAdmin) headers.push('Amallar');
  document.getElementById('booksTable').innerHTML = table(headers, books.map(r => `<tr>
    <td><b>${esc(r.TITLE)}</b></td><td>${esc(r.AUTHOR_NAMES || '—')}</td><td>${esc(r.CATEGORY_NAME)}</td><td>${esc(r.ISBN)}</td><td>${esc(r.PUBLISHED_YEAR)}</td>
    <td>${r.AVAILABLE_COPIES}/${r.TOTAL_COPIES}</td><td>${r.LOAN_COUNT}</td>
    ${isAdmin ? `<td><button class="action" onclick="editBook(${r.BOOK_ID})">Tahrir</button><button class="action" onclick="deleteBook(${r.BOOK_ID})">O‘chirish</button></td>` : ''}
  </tr>`));
}

document.getElementById('bookSearch').addEventListener('input', loadBooks);
['bookAuthorFilter', 'categoryFilter', 'bookFilter', 'bookSort'].forEach(id => document.getElementById(id).addEventListener('change', loadBooks));
document.getElementById('yearFrom').addEventListener('input', loadBooks);
document.getElementById('authorSearch').addEventListener('input', loadAuthors);
['authorCountryFilter', 'authorFilter'].forEach(id => document.getElementById(id).addEventListener('change', loadAuthors));

async function loadAuthors() {
  const search = document.getElementById('authorSearch').value;
  const params = new URLSearchParams({
    search,
    country: document.getElementById('authorCountryFilter').value,
    filter: document.getElementById('authorFilter').value,
  });
  const authors = await api(`/api/authors?${params}`);
  const isAdmin = state.user.role === 'ADMIN';
  const headers = ['Muallif', 'Mamlakat', 'Kitoblar soni', 'Kitoblari va kategoriyalari'];
  if (isAdmin) headers.push('Amallar');
  document.getElementById('authorsTable').innerHTML = table(headers, authors.map(author => `<tr>
    <td><b>${esc(author.AUTHOR_NAME)}</b></td><td>${esc(author.COUNTRY || '—')}</td><td>${author.BOOK_COUNT}</td><td>${esc(author.BOOK_DETAILS || '—')}</td>
    ${isAdmin ? `<td><button class="action" onclick="editAuthor(${author.AUTHOR_ID})">Tahrir</button><button class="action" onclick="deleteAuthor(${author.AUTHOR_ID})">O‘chirish</button></td>` : ''}
  </tr>`));
}

document.getElementById('categoryForm').addEventListener('submit', async event => {
  event.preventDefault();
  const message = document.getElementById('categoryMessage');
  try {
    await api('/api/categories', {
      method: 'POST',
      body: JSON.stringify({ category_name: document.getElementById('categoryName').value.trim() }),
    });
    document.getElementById('categoryForm').reset();
    message.textContent = 'Kategoriya qo‘shildi.';
    await loadCategories();
  } catch (error) {
    message.textContent = error.message;
  }
});

async function deleteCategory(id) {
  if (!confirm('Bu kategoriyani o‘chirishni tasdiqlaysizmi?')) return;
  const message = document.getElementById('categoryMessage');
  try {
    const result = await api(`/api/categories/${id}`, { method: 'DELETE' });
    message.textContent = result.message;
    await loadCategories();
  } catch (error) {
    message.textContent = error.message;
  }
}

document.getElementById('addAuthorBtn').addEventListener('click', () => {
  document.getElementById('authorForm').reset();
  document.getElementById('authorId').value = '';
  document.getElementById('authorDialogTitle').textContent = 'Yangi muallif';
  Array.from(document.getElementById('authorBooks').options).forEach(option => { option.selected = false; });
  document.getElementById('authorDialog').showModal();
});
document.getElementById('closeAuthorDialog').addEventListener('click', () => document.getElementById('authorDialog').close());

async function editAuthor(id) {
  try {
    const authors = await api('/api/authors');
    const author = authors.find(item => item.AUTHOR_ID === id);
    if (!author) throw new Error('Muallif topilmadi');
    document.getElementById('authorId').value = author.AUTHOR_ID;
    document.getElementById('authorName').value = author.AUTHOR_NAME;
    document.getElementById('authorCountry').value = author.COUNTRY || '';
    document.getElementById('authorDialogTitle').textContent = 'Muallifni tahrirlash';
    const selectedBooks = new Set((author.BOOK_IDS || []).map(Number));
    Array.from(document.getElementById('authorBooks').options).forEach(option => {
      option.selected = selectedBooks.has(Number(option.value));
    });
    document.getElementById('authorDialog').showModal();
  } catch (error) {
    alert(error.message);
  }
}

document.getElementById('authorForm').addEventListener('submit', async event => {
  event.preventDefault();
  const id = document.getElementById('authorId').value;
  const body = {
    author_name: document.getElementById('authorName').value.trim(),
    country: document.getElementById('authorCountry').value.trim(),
    book_ids: Array.from(document.getElementById('authorBooks').selectedOptions).map(option => Number(option.value)),
  };
  try {
    await api(id ? `/api/authors/${id}` : '/api/authors', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(body),
    });
    document.getElementById('authorDialog').close();
    await Promise.all([loadAuthors(), loadBooks(), loadCategories()]);
  } catch (error) {
    alert(error.message);
  }
});

async function deleteAuthor(id) {
  if (!confirm("Muallifni va uning kitoblar bilan bog'lanishlarini o'chirasizmi?")) return;
  try {
    await api(`/api/authors/${id}`, { method: 'DELETE' });
    await Promise.all([loadAuthors(), loadBooks(), loadCategories()]);
  } catch (error) {
    alert(error.message);
  }
}

async function editBook(id) {
  const books = await api('/api/books');
  const book = books.find(item => item.BOOK_ID === id);
  if (!book) return;
  document.getElementById('bookDialogTitle').textContent = 'Kitobni tahrirlash';
  document.getElementById('bookId').value = book.BOOK_ID;
  document.getElementById('bookTitle').value = book.TITLE;
  document.getElementById('bookIsbn').value = book.ISBN;
  document.getElementById('bookYear').value = book.PUBLISHED_YEAR || '';
  document.getElementById('bookCopies').value = book.TOTAL_COPIES;
  document.getElementById('bookAvailable').value = book.AVAILABLE_COPIES;
  document.getElementById('bookCategory').value = book.CATEGORY_ID;
  const selectedAuthors = new Set((book.AUTHOR_IDS || []).map(Number));
  Array.from(document.getElementById('bookAuthors').options).forEach(option => {
    option.selected = selectedAuthors.has(Number(option.value));
  });
  document.getElementById('bookDialog').showModal();
}

async function deleteBook(id) {
  if (!confirm("Bu kitobni o'chirishni tasdiqlaysizmi?")) return;
  try {
    await api(`/api/books/${id}`, { method: 'DELETE' });
    await Promise.all([loadBooks(), loadCategories()]);
  } catch (error) {
    alert(error.message);
  }
}

document.getElementById('addBookBtn').addEventListener('click', () => {
  document.getElementById('bookForm').reset();
  Array.from(document.getElementById('bookAuthors').options).forEach(option => { option.selected = false; });
  document.getElementById('bookDialogTitle').textContent = 'Yangi kitob';
  document.getElementById('bookDialog').showModal();
});
document.getElementById('closeBookDialog').addEventListener('click', () => document.getElementById('bookDialog').close());

document.getElementById('bookForm').addEventListener('submit', async event => {
  event.preventDefault();
  const id = document.getElementById('bookId').value;
  const body = {
    category_id: Number(document.getElementById('bookCategory').value),
    title: document.getElementById('bookTitle').value,
    isbn: document.getElementById('bookIsbn').value,
    published_year: Number(document.getElementById('bookYear').value) || null,
    total_copies: Number(document.getElementById('bookCopies').value),
    available_copies: Number(document.getElementById('bookAvailable').value || document.getElementById('bookCopies').value),
    author_ids: Array.from(document.getElementById('bookAuthors').selectedOptions).map(option => Number(option.value)),
  };
  try {
    await api(id ? `/api/books/${id}` : '/api/books', { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) });
    document.getElementById('bookDialog').close();
    await Promise.all([loadBooks(), loadCategories()]);
  } catch (error) { alert(error.message); }
});

async function loadLoans() {
  const loans = await api('/api/loans');
  document.getElementById('loansTable').innerHTML = table(['Foydalanuvchi','Kitob','Olingan','Muddat','Holat'], loans.map(r => `<tr>
    <td>${esc(r.FULL_NAME)}</td><td>${esc(r.TITLE)}</td><td>${new Date(r.LOAN_DATE).toLocaleDateString()}</td>
    <td>${new Date(r.DUE_DATE).toLocaleDateString()}</td><td><span class="status ${r.STATUS}">${r.STATUS}</span>
    ${state.user.role === 'ADMIN' && r.STATUS !== 'RETURNED' ? `<button class="action" onclick="returnLoan(${r.LOAN_ID})">Qaytarish</button>` : ''}</td></tr>`));
}

document.getElementById('markOverdueBtn').addEventListener('click', async () => {
  const message = document.getElementById('loanMessage');
  try {
    const result = await api('/api/loans/mark-overdue', { method: 'POST' });
    message.textContent = result.message;
    await loadLoans();
  } catch (error) {
    message.textContent = error.message;
  }
});

async function loadReports() {
  const [overdue, fines, unpaidFines, activeLoans, inventory, combinedCatalog, inventorySummary] = await Promise.all([
    api('/api/reports/overdue'),
    api('/api/reports/fines'),
    api('/api/reports/unpaid-fines-by-user'),
    api('/api/views/active-loans'),
    api('/api/views/inventory'),
    api('/api/reports/catalog-union'),
    api('/api/reports/inventory-summary'),
  ]);
  document.getElementById('overdueReport').innerHTML = table(['Foydalanuvchi','Kitob','Kun'], overdue.map(r => `<tr><td>${esc(r.FULL_NAME)}</td><td>${esc(r.TITLE)}</td><td>${r.OVERDUE_DAYS}</td></tr>`));
  document.getElementById('finesReport').innerHTML = table(['Foydalanuvchi','Kitob','Summa','Holat'], fines.map(r => `<tr><td>${esc(r.FULL_NAME)}</td><td>${esc(r.TITLE)}</td><td>${r.AMOUNT}</td><td>${r.IS_PAID}</td></tr>`));
  document.getElementById('unpaidFinesReport').innerHTML = table(['Foydalanuvchi','To‘lanmagan jami'], unpaidFines.map(r => `<tr><td>${esc(r.FULL_NAME)}</td><td>${r.TOTAL_UNPAID_FINES}</td></tr>`));
  document.getElementById('activeLoansView').innerHTML = table(['Kitob','O‘quvchi','Holat'], activeLoans.map(r => `<tr><td>${esc(r.TITLE)}</td><td>${esc(r.READER_NAME)}</td><td>${esc(r.LOAN_STATUS)}</td></tr>`));
  document.getElementById('inventoryView').innerHTML = table(['Kitob','Kategoriya','Mavjud/jami','%'], inventory.map(r => `<tr><td>${esc(r.TITLE)}</td><td>${esc(r.CATEGORY_NAME)}</td><td>${r.AVAILABLE_COPIES}/${r.TOTAL_COPIES}</td><td>${r.AVAILABLE_PERCENT ?? 0}%</td></tr>`));
  document.getElementById('combinedCatalog').innerHTML = table(['Turi','Nomi'], combinedCatalog.map(row => `<tr><td>${esc(row.ITEM_TYPE)}</td><td>${esc(row.ITEM_NAME)}</td></tr>`));
  document.getElementById('inventorySummary').innerHTML = `<p class="stat"><span>Kitob nusxalarining o‘rtacha mavjudligi</span><b>${inventorySummary.AVERAGE_AVAILABLE_PERCENT ?? 0}%</b></p>`;
}

async function loadUsers() {
  const users = await api('/api/users');
  document.getElementById('usersTable').innerHTML = table(['Ism','Email','Rol'], users.map(r => `<tr><td>${esc(r.FULL_NAME)}</td><td>${esc(r.EMAIL)}</td><td>${r.USER_ROLE}</td></tr>`));
}

document.getElementById('borrowBtn').addEventListener('click', async () => {
  const isAdmin = state.user.role === 'ADMIN';
  try {
    const [users, books] = await Promise.all([
      isAdmin ? api('/api/users') : Promise.resolve([]),
      api('/api/books'),
    ]);
    const userField = document.getElementById('borrowUserField');
    userField.hidden = !isAdmin;
    document.getElementById('borrowUser').required = isAdmin;
    document.getElementById('borrowUser').innerHTML = users.map(u => `<option value="${u.USER_ID}">${esc(u.FULL_NAME)}</option>`).join('');
    document.getElementById('borrowBook').innerHTML = books.filter(b => b.AVAILABLE_COPIES > 0).map(b => `<option value="${b.BOOK_ID}">${esc(b.TITLE)}</option>`).join('');
    document.getElementById('borrowDialogTitle').textContent = isAdmin ? 'Kitobni ijaraga berish' : 'Kitobni ijaraga olish';
    const date = new Date(); date.setDate(date.getDate() + 14);
    document.getElementById('dueDate').value = date.toISOString().slice(0,10);
    document.getElementById('borrowDialog').showModal();
  } catch (error) {
    showAppError(error);
  }
});
document.getElementById('closeBorrowDialog').addEventListener('click', () => document.getElementById('borrowDialog').close());
document.getElementById('borrowForm').addEventListener('submit', async event => {
  event.preventDefault();
  const body = {
    book_id: Number(document.getElementById('borrowBook').value),
    due_date: document.getElementById('dueDate').value,
  };
  if (state.user.role === 'ADMIN') body.user_id = Number(document.getElementById('borrowUser').value);
  try {
    await api('/api/loans/borrow', { method:'POST', body: JSON.stringify(body) });
    document.getElementById('borrowDialog').close();
    await Promise.all([loadLoans(), loadBooks()]);
  } catch (error) { alert(error.message); }
});

async function returnLoan(id) {
  if (!confirm('Bu ijara qaytarilsinmi?')) return;
  try { await api(`/api/loans/${id}/return`, { method:'POST' }); loadLoans(); }
  catch (error) { alert(error.message); }
}

if (state.token && state.user) showApp();
