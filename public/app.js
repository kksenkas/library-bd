const API = ''; 

const loaders = {
  books: () => loadBooks(), authors: () => loadAuthors(), genres: () => loadGenres(),
  copies: () => loadCopies(), readers: () => loadReaders(), employees: () => loadEmployees(),
  checkouts: () => loadCheckouts(), reports: () => {}
};

// Показывает страницу по адресу: /books, /authors, ...
function showPage() {
  const path = location.pathname.replace(/^\/|\/$/g, '');
  const page = Object.hasOwn(loaders, path) ? path : 'books';
  if (page !== path) history.replaceState(null, '', '/' + page);
  document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.page === page));
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + page));
  document.querySelectorAll('.modal.show').forEach(m => m.classList.remove('show'));
  window.scrollTo(0, 0);
  if (page === 'books') loadGenreFilter();
  loaders[page]();
}

document.querySelectorAll('.nav-item').forEach(btn => {
  btn.addEventListener('click', () => {
    history.pushState(null, '', '/' + btn.dataset.page);
    showPage();
  });
});
window.addEventListener('popstate', showPage); // кнопки «назад» и «вперёд»

async function showError(res) {
  const err = await res.json().catch(() => ({}));
  showToast(err.error || 'Ошибка');
}

function openModal(id) { document.getElementById(id).classList.add('show'); }
function closeModal(id) { document.getElementById(id).classList.remove('show'); }
document.querySelectorAll('.modal').forEach(m => {
  m.addEventListener('click', e => { if (e.target === m) m.classList.remove('show'); });
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') document.querySelectorAll('.modal.show').forEach(m => m.classList.remove('show'));
});
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 2200);
}
function fmtDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('T')[0].split('-');
  return `${d}.${m}.${y}`;
}

async function loadGenreFilter() {
  const res = await fetch(`${API}/api/genres`);
  const genres = await res.json();
  const sel = document.querySelector('[data-filter="books"]');
  const current = sel.value; // запоминаем выбранный жанр

  sel.innerHTML = '<option value="">Жанр: все</option>';
  genres.forEach(g => sel.add(new Option(g.name, g.name)));

  if (genres.some(g => g.name === current)) sel.value = current;
}

async function loadBooks() {
  const search = document.querySelector('[data-search="books"]').value;
  const genre = document.querySelector('[data-filter="books"]').value;
  const sort = document.querySelector('[data-sort="books"]').value;
  const res = await fetch(`${API}/api/books?search=${encodeURIComponent(search)}&genre=${encodeURIComponent(genre)}&sort=${sort}`);
  const data = await res.json();
  const tbody = document.querySelector('[data-table="books"] tbody');
  tbody.innerHTML = '';
  data.forEach(b => {
    const avail = b.available, total = b.total;
    const tr = document.createElement('tr');
    tr.dataset.id = b.id;
    tr.innerHTML = `
      <td><div class="thumb thumb-1"></div></td>
      <td>${b.id}</td><td>${b.title}</td><td>${b.publication_year}</td>
      <td>${b.authors || '—'}</td><td>${b.genres || '—'}</td>
      <td><span class="badge ${avail === 0 ? 'badge-warning' : 'badge-success'}">${avail} / ${total}</span></td>
      <td class="actions">
        <button class="icon-btn" onclick="editBook(${b.id})"><svg width="15" height="15"><use href="#i-edit"/></svg></button>
        <button class="icon-btn danger" onclick="deleteBook(${b.id})"><svg width="15" height="15"><use href="#i-trash"/></svg></button>
      </td>`;
    tbody.appendChild(tr);
  });
}

async function fillGenreSelect(selectedIds = []) {
  const res = await fetch(`${API}/api/genres`);
  const genres = await res.json();
  const sel = document.getElementById('book-genre');
  sel.innerHTML = '';
  genres.forEach(g => sel.add(new Option(g.name, g.id, false, selectedIds.includes(g.id))));
}
async function openBookModal() {
  document.getElementById('book-title').textContent = 'Добавить книгу';
  document.getElementById('book-row-id').value = '';
  ['book-name','book-year','book-authors','book-total'].forEach(id => document.getElementById(id).value = '');
  
  await fillGenreSelect();
  
  openModal('modal-book');
}

async function editBook(id) {
  const res = await fetch(`${API}/api/books?search=`); 
  const all = await res.json();
  const b = all.find(x => +x.id === +id);
  if (!b) return;
  
  document.getElementById('book-title').textContent = 'Редактировать книгу';
  document.getElementById('book-row-id').value = b.id;
  document.getElementById('book-name').value = b.title;
  document.getElementById('book-year').value = b.publication_year;
  document.getElementById('book-authors').value = b.authors || '';
  document.getElementById('book-total').value = b.total;

  await fillGenreSelect(b.genre_ids);

  openModal('modal-book');
}

async function saveBook(e) {
  e.preventDefault();
  const id = document.getElementById('book-row-id').value;
  const payload = {
    title: document.getElementById('book-name').value,
    publication_year: +document.getElementById('book-year').value,
    authors: document.getElementById('book-authors').value,
    genres: [...document.getElementById('book-genre').selectedOptions].map(o => +o.value),
    total: +document.getElementById('book-total').value,
  };
  const url = id ? `${API}/api/books/${id}` : `${API}/api/books`;
  const method = id ? 'PUT' : 'POST';
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  if (res.ok) {
    closeModal('modal-book');
    showToast(id ? 'Книга обновлена' : 'Книга добавлена');
    loadBooks();
  } else showError(res);
  return false;
}

async function deleteBook(id) {
  if (!confirm('Удалить книгу?')) return;
  const res = await fetch(`${API}/api/books/${id}`, { method: 'DELETE' });
  if (!res.ok) return showError(res);
  showToast('Удалено'); loadBooks();
}

async function loadAuthors() {
  const search = document.querySelector('[data-search="authors"]').value;
  const res = await fetch(`${API}/api/authors?search=${encodeURIComponent(search)}`);
  const data = await res.json();
  const tbody = document.querySelector('[data-table="authors"] tbody');
  tbody.innerHTML = '';
  data.forEach(a => {
    const tr = document.createElement('tr');
    tr.dataset.id = a.id;
    tr.innerHTML = `
      <td>${a.id}</td><td>${a.first_name || ''}</td><td>${a.last_name || ''}</td>
      <td class="${a.pseudonym ? '' : 'muted'}">${a.pseudonym || '—'}</td>
      <td>${a.books_count}</td>
      <td class="actions">
        <button class="icon-btn" onclick="editAuthor(${a.id})"><svg width="15" height="15"><use href="#i-edit"/></svg></button>
        <button class="icon-btn danger" onclick="deleteAuthor(${a.id})"><svg width="15" height="15"><use href="#i-trash"/></svg></button>
      </td>`;
    tbody.appendChild(tr);
  });
}

function openAuthorModal() {
  document.getElementById('author-title').textContent = 'Добавить автора';
  document.getElementById('author-row-id').value = '';
  ['author-first','author-last','author-alias'].forEach(id => document.getElementById(id).value = '');
  openModal('modal-author');
}

async function editAuthor(id) {
  const res = await fetch(`${API}/api/authors`);
  const all = await res.json();
  const a = all.find(x => +x.id === +id);
  if (!a) return;
  document.getElementById('author-title').textContent = 'Редактировать автора';
  document.getElementById('author-row-id').value = a.id;
  document.getElementById('author-first').value = a.first_name || '';
  document.getElementById('author-last').value = a.last_name || '';
  document.getElementById('author-alias').value = a.pseudonym || '';
  openModal('modal-author');
}

async function saveAuthor(e) {
  e.preventDefault();
  const id = document.getElementById('author-row-id').value;
  const payload = {
    first_name: document.getElementById('author-first').value,
    last_name: document.getElementById('author-last').value,
    pseudonym: document.getElementById('author-alias').value,
  };
  const url = id ? `${API}/api/authors/${id}` : `${API}/api/authors`;
  const method = id ? 'PUT' : 'POST';
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  if (res.ok) {
    closeModal('modal-author'); showToast(id ? 'Обновлён' : 'Добавлен'); loadAuthors();
  } else showError(res);
  return false;
}

async function deleteAuthor(id) {
  if (!confirm('Удалить автора?')) return;
  const res = await fetch(`${API}/api/authors/${id}`, { method: 'DELETE' });
  if (!res.ok) return showError(res);
  showToast('Удалено'); loadAuthors();
}

async function loadGenres() {
  const search = document.querySelector('[data-search="genres"]').value;
  const res = await fetch(`${API}/api/genres?search=${encodeURIComponent(search)}`);
  const data = await res.json();
  const tbody = document.querySelector('[data-table="genres"] tbody');
  tbody.innerHTML = '';
  data.forEach(g => {
    const tr = document.createElement('tr');
    tr.dataset.id = g.id;
    tr.innerHTML = `
      <td>${g.id}</td><td>${g.name}</td><td>${g.books_count}</td>
      <td class="actions">
        <button class="icon-btn" onclick="editGenre(${g.id})"><svg width="15" height="15"><use href="#i-edit"/></svg></button>
        <button class="icon-btn danger" onclick="deleteGenre(${g.id})"><svg width="15" height="15"><use href="#i-trash"/></svg></button>
      </td>`;
    tbody.appendChild(tr);
  });
}

function openGenreModal() {
  document.getElementById('genre-title').textContent = 'Добавить жанр';
  document.getElementById('genre-row-id').value = '';
  document.getElementById('genre-name').value = '';
  openModal('modal-genre');
}

async function editGenre(id) {
  const res = await fetch(`${API}/api/genres`);
  const all = await res.json();
  const g = all.find(x => +x.id === +id);
  if (!g) return;
  document.getElementById('genre-title').textContent = 'Редактировать жанр';
  document.getElementById('genre-row-id').value = g.id;
  document.getElementById('genre-name').value = g.name;
  openModal('modal-genre');
}

async function saveGenre(e) {
  e.preventDefault();
  const id = document.getElementById('genre-row-id').value;
  const payload = { name: document.getElementById('genre-name').value };
  const url = id ? `${API}/api/genres/${id}` : `${API}/api/genres`;
  const method = id ? 'PUT' : 'POST';
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  if (res.ok) 
    { 
      closeModal('modal-genre'); 
      showToast(id ? 'Обновлён' : 'Добавлен'); 
      loadGenres(); 
      loadGenreFilter();
    }
  else 
    showError(res);
  return false;
}

async function deleteGenre(id) {
  if (!confirm('Удалить жанр?')) return;
  const res = await fetch(`${API}/api/genres/${id}`, { method: 'DELETE' });
  if (!res.ok) return showError(res);
  showToast('Удалено'); loadGenres();
}

async function loadCopies() {
  const search = document.querySelector('[data-search="copies"]').value;
  const status = document.querySelector('[data-filter="copies"]').value === 'Доступен' ? 'available'
              : document.querySelector('[data-filter="copies"]').value === 'Выдан' ? 'issued' : '';
  const res = await fetch(`${API}/api/copies?search=${encodeURIComponent(search)}&status=${status}`);
  const data = await res.json();
  const tbody = document.querySelector('[data-table="copies"] tbody');
  tbody.innerHTML = '';
  data.forEach(c => {
    const cls = c.status === 'available' ? 'badge-success' : 'badge-danger';
    const label = c.status === 'available' ? 'Доступен' : 'Выдан';
    const tr = document.createElement('tr');
    tr.dataset.id = c.id;
    tr.innerHTML = `
      <td>${c.id}</td><td>${c.book_title}</td>
      <td><span class="badge ${cls}">${label}</span></td>
      <td class="${c.reader ? '' : 'muted'}">${c.reader || '—'}</td>
      <td class="actions"><button class="icon-btn danger" onclick="deleteCopy(${c.id})"><svg width="15" height="15"><use href="#i-trash"/></svg></button></td>`;
    tbody.appendChild(tr);
  });
}

async function openCopyModal() {
  const res = await fetch(`${API}/api/books`);
  const books = await res.json();
  const sel = document.getElementById('copy-book');
  sel.innerHTML = '<option value="">— выбрать —</option>' +
    books.map(b => `<option value="${b.id}">${b.title}</option>`).join('');
  document.getElementById('copy-status').value = 'available';
  openModal('modal-copy');
}

async function saveCopy(e) {
  e.preventDefault();
  const book_id = document.getElementById('copy-book').value;
  const status = document.getElementById('copy-status').value;
  const res = await fetch(`${API}/api/copies`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ book_id, status })
  });
  if (res.ok) { closeModal('modal-copy'); showToast('Экземпляр добавлен'); loadCopies(); }
  else showError(res);
  return false;
}

async function deleteCopy(id) {
  if (!confirm('Удалить экземпляр?')) return;
  const res = await fetch(`${API}/api/copies/${id}`, { method: 'DELETE' });
  if (!res.ok) return showError(res);
  showToast('Удалено'); loadCopies();
}

async function loadReaders() {
  const search = document.querySelector('[data-search="readers"]').value;
  const sort = document.querySelector('[data-sort="readers"]').value;
  const res = await fetch(`${API}/api/readers?search=${encodeURIComponent(search)}&sort=${sort}`);
  const data = await res.json();
  const tbody = document.querySelector('[data-table="readers"] tbody');
  tbody.innerHTML = '';
  data.forEach(r => {
    const tr = document.createElement('tr');
    tr.dataset.id = r.id;
    tr.innerHTML = `
      <td>${r.id}</td><td>${r.last_name}</td><td>${r.first_name}</td>
      <td>${r.phone}</td><td>${r.email}</td><td>${fmtDate(r.registration_date)}</td>
      <td><span class="badge badge-info">${r.active_count}</span></td>
      <td class="actions">
        <button class="icon-btn" onclick="editReader(${r.id})"><svg width="15" height="15"><use href="#i-edit"/></svg></button>
        <button class="icon-btn danger" onclick="deleteReader(${r.id})"><svg width="15" height="15"><use href="#i-trash"/></svg></button>
      </td>`;
    tbody.appendChild(tr);
  });
}

function openReaderModal() {
  document.getElementById('reader-title').textContent = 'Добавить читателя';
  document.getElementById('reader-row-id').value = '';
  ['reader-last','reader-first','reader-phone','reader-email'].forEach(id => document.getElementById(id).value = '');
  openModal('modal-reader');
}

async function editReader(id) {
  const res = await fetch(`${API}/api/readers`);
  const all = await res.json();
  const r = all.find(x => +x.id === +id);
  if (!r) return;
  document.getElementById('reader-title').textContent = 'Редактировать читателя';
  document.getElementById('reader-row-id').value = r.id;
  document.getElementById('reader-last').value = r.last_name;
  document.getElementById('reader-first').value = r.first_name;
  document.getElementById('reader-phone').value = r.phone;
  document.getElementById('reader-email').value = r.email;
  openModal('modal-reader');
}

async function saveReader(e) {
  e.preventDefault();
  const id = document.getElementById('reader-row-id').value;
  const payload = {
    last_name: document.getElementById('reader-last').value,
    first_name: document.getElementById('reader-first').value,
    phone: document.getElementById('reader-phone').value,
    email: document.getElementById('reader-email').value,
  };
  const phone = payload.phone.trim();
  if (!/^(\+7|8)[\d\s()-]+$/.test(phone) || phone.replace(/\D/g, '').length !== 11) {
    showToast('Телефон укажите в формате +7 900 123-45-67');
    return false;
  }
  const url = id ? `${API}/api/readers/${id}` : `${API}/api/readers`;
  const method = id ? 'PUT' : 'POST';
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  if (res.ok) { closeModal('modal-reader'); showToast(id ? 'Обновлён' : 'Добавлен'); loadReaders(); }
  else showError(res);
  return false;
}

async function deleteReader(id) {
  if (!confirm('Удалить читателя?')) return;
  const res = await fetch(`${API}/api/readers/${id}`, { method: 'DELETE' });
  if (res.ok) {
    showToast('Удалено');
    loadReaders();
  } else {
    const err = await res.json().catch(() => ({}));
    showToast(err.error || 'Не удалось удалить');
  }
}

async function loadEmployees() {
  const search = document.querySelector('[data-search="employees"]').value;
  const res = await fetch(`${API}/api/employees?search=${encodeURIComponent(search)}`);
  const data = await res.json();
  const tbody = document.querySelector('[data-table="employees"] tbody');
  tbody.innerHTML = '';
  data.forEach(e => {
    const avatarHTML = e.photo_path
      ? `<div class="avatar emp-photo"><img src="${e.photo_path}" alt=""/></div>`
      : `<div class="avatar emp-photo">${(e.last_name || '?')[0]}</div>`;
    const tr = document.createElement('tr');
    tr.dataset.id = e.id;
    tr.innerHTML = `
      <td>${avatarHTML}</td><td>${e.id}</td>
      <td>${e.last_name}</td><td>${e.first_name}</td><td>${e.position}</td>
      <td class="actions">
        <button class="icon-btn" onclick="editEmployee(${e.id})"><svg width="15" height="15"><use href="#i-edit"/></svg></button>
        <button class="icon-btn danger" onclick="deleteEmployee(${e.id})"><svg width="15" height="15"><use href="#i-trash"/></svg></button>
      </td>`;
    tbody.appendChild(tr);
  });
}

let currentPhotoFile = null;
let removePhoto = false; // пользователь нажал «удалить фото»

function openEmployeeModal() {
  document.getElementById('employee-title').textContent = 'Добавить сотрудника';
  document.getElementById('employee-row-id').value = '';
  ['employee-last','employee-first','employee-pos'].forEach(id => document.getElementById(id).value = '');
  currentPhotoFile = null;
  document.getElementById('employee-photo-preview').innerHTML = '—';
  document.getElementById('employee-photo').value = '';
  openModal('modal-employee');
}

async function editEmployee(id) {
  const res = await fetch(`${API}/api/employees`);
  const all = await res.json();
  const e = all.find(x => +x.id === +id);
  if (!e) return;
  document.getElementById('employee-title').textContent = 'Редактировать сотрудника';
  document.getElementById('employee-row-id').value = e.id;
  document.getElementById('employee-last').value = e.last_name;
  document.getElementById('employee-first').value = e.first_name;
  document.getElementById('employee-pos').value = e.position;
  removePhoto = false;
  const prev = document.getElementById('employee-photo-preview');
  prev.innerHTML = e.photo_path ? `<img src="${e.photo_path}" alt=""/>` : '—';
  currentPhotoFile = null;
  openModal('modal-employee');
}

document.addEventListener('change', e => {
  if (e.target.id === 'employee-photo' && e.target.files[0]) {
    currentPhotoFile = e.target.files[0];
    const fr = new FileReader();
    fr.onload = ev => {
      document.getElementById('employee-photo-preview').innerHTML = `<img src="${ev.target.result}" alt=""/>`;
    };
    fr.readAsDataURL(e.target.files[0]);
  }
});

function removeEmployeePhoto() {
  removePhoto = true;
  currentPhotoFile = null;
  document.getElementById('employee-photo-preview').innerHTML = '—';
  document.getElementById('employee-photo').value = '';
}

async function saveEmployee(e) {
  e.preventDefault();
  const id = document.getElementById('employee-row-id').value;
  const fd = new FormData();
  fd.append('last_name', document.getElementById('employee-last').value);
  fd.append('first_name', document.getElementById('employee-first').value);
  fd.append('position', document.getElementById('employee-pos').value);
  if (currentPhotoFile) fd.append('photo', currentPhotoFile);
  else if (removePhoto) fd.append('remove_photo', '1');

  const url = id ? `${API}/api/employees/${id}` : `${API}/api/employees`;
  const method = id ? 'PUT' : 'POST';
  const res = await fetch(url, { method, body: fd });
  if (res.ok) { closeModal('modal-employee'); showToast(id ? 'Обновлён' : 'Добавлен'); loadEmployees(); }
  else showError(res);
  return false;
}

async function deleteEmployee(id) {
  if (!confirm('Удалить сотрудника?')) return;
  const res = await fetch(`${API}/api/employees/${id}`, { method: 'DELETE' });
  if (!res.ok) return showError(res);
  showToast('Удалено'); loadEmployees();
}

async function loadCheckouts() {
  const search = document.querySelector('[data-search="checkouts"]').value;
  const filterVal = document.querySelector('[data-filter="checkouts"]').value;
  const filter = filterVal || '';
  const res = await fetch(`${API}/api/checkouts?search=${encodeURIComponent(search)}&filter=${filter}`);
  const data = await res.json();
  const tbody = document.querySelector('[data-table="checkouts"] tbody');
  tbody.innerHTML = '';
  data.forEach(c => {
    const overdueCls = c.overdue ? 'badge-danger' : 'badge-success';
    const tr = document.createElement('tr');
    tr.dataset.id = c.id;
    tr.innerHTML = `
      <td>${c.id}</td><td>${c.reader_name}</td>
      <td>${c.book_title}</td><td>${c.employee_name}</td>
      <td>${fmtDate(c.issue_date)}</td><td>${fmtDate(c.planned_return_date)}</td>
      <td class="${c.actual_return_date ? '' : 'muted'} fact">${c.actual_return_date ? fmtDate(c.actual_return_date) : '—'}</td>
      <td><span class="badge ${overdueCls}">${c.overdue_days} дн.</span></td>
      <td class="actions">${c.actual_return_date
        ? '<span class="muted">—</span>'
        : `<button class="btn btn-small" onclick="returnBook(${c.id})">Вернуть</button>`}</td>`;
    tbody.appendChild(tr);
  });
}

async function openCheckoutModal() {
  const [readers, books, employees] = await Promise.all([
    fetch(`${API}/api/readers`).then(r => r.json()),
    fetch(`${API}/api/copies?status=available`).then(r => r.json()),
    fetch(`${API}/api/employees`).then(r => r.json()),
  ]);
  document.getElementById('co-reader').innerHTML = '<option value="">— выбрать —</option>' +
    readers.map(r => `<option value="${r.id}">${r.last_name} ${r.first_name}</option>`).join('');
  document.getElementById('co-book').innerHTML = '<option value="">— выбрать —</option>' +
    books.map(c => `<option value="${c.id}">${c.book_title} (экз. ${c.id})</option>`).join('');
  document.getElementById('co-emp').innerHTML = '<option value="">— выбрать —</option>' +
    employees.map(e => `<option value="${e.id}">${e.last_name} ${e.first_name}</option>`).join('');
  document.getElementById('issue-date').value = new Date().toLocaleDateString('sv-SE'); // местная дата ГГГГ-ММ-ДД
  document.getElementById('planned-date').value = '';
  openModal('modal-checkout');
}

async function saveCheckout(e) {
  e.preventDefault();
  const payload = {
    reader_id: +document.getElementById('co-reader').value,
    copy_id: +document.getElementById('co-book').value,
    employee_id: +document.getElementById('co-emp').value,
    issue_date: document.getElementById('issue-date').value,
    planned_return_date: document.getElementById('planned-date').value,
  };
  if (payload.planned_return_date < payload.issue_date) {
    showToast('Дата возврата не может быть раньше выдачи');
    return false;
  }
  const res = await fetch(`${API}/api/checkouts`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
  });
  if (res.ok) { closeModal('modal-checkout'); showToast('Выдача оформлена'); loadCheckouts(); }
  else showError(res);
  return false;
}

async function returnBook(id) {
  const res = await fetch(`${API}/api/checkouts/${id}/return`, { method: 'PUT' });
  if (res.ok) { showToast('Книга возвращена'); loadCheckouts(); }
  else showError(res);
}

async function buildReport(type) {
  const title = document.getElementById('report-title');
  const body = document.getElementById('report-body');
  if (type === 'period') {
    title.textContent = 'Выдачи за период';
    body.innerHTML = `
      <div class="toolbar" style="margin-bottom:12px">
        <input type="date" class="input" id="rep-from" />
        <input type="date" class="input" id="rep-to" />
        <button class="btn btn-primary" onclick="applyPeriodReport()">Применить</button>
      </div>
      <div id="rep-period-body"></div>`;
    openModal('modal-report');
    return;
  }
  const titles = { popular: 'Популярные книги', overdue: 'Задолженности', genres: 'Статистика по жанрам', readers: 'Активность читателей' };
  title.textContent = titles[type];
  const res = await fetch(`${API}/api/reports/${type}`);
  const rows = await res.json();
  const headers = {
    popular: ['Книга', 'Выдач'], overdue: ['Читатель', 'Книга', 'Просрочка (дн.)'],
    genres: ['Жанр', 'Книг'], readers: ['Читатель', 'Выдач']
  }[type];
  body.innerHTML = renderTable(headers, rows.map(r => Object.values(r)));
  openModal('modal-report');
}

async function applyPeriodReport() {
  const from = document.getElementById('rep-from').value;
  const to = document.getElementById('rep-to').value;
  const res = await fetch(`${API}/api/reports/period?from=${from}&to=${to}`);
  if (!res.ok) return showError(res);
  const rows = await res.json();
  document.getElementById('rep-period-body').innerHTML =
    rows.length ? renderTable(['Читатель','Книга','Дата'], rows.map(r => [r.reader, r.book, fmtDate(r.issue_date)]))
                : '<p class="muted">Нет выдач за период</p>';
}

function renderTable(headers, rows) {
  return `<table class="table"><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

document.querySelectorAll('[data-search]').forEach(input => {
  input.addEventListener('input', () => {
    const name = input.dataset.search;
    const fn = { books: loadBooks, authors: loadAuthors, genres: loadGenres, copies: loadCopies, readers: loadReaders, employees: loadEmployees, checkouts: loadCheckouts }[name];
    if (fn) fn();
  });
});
document.querySelectorAll('[data-sort]').forEach(sel => {
  sel.addEventListener('change', () => {
    const name = sel.dataset.sort;
    const fn = { books: loadBooks, readers: loadReaders }[name];
    if (fn) fn();
  });
});
document.querySelectorAll('[data-filter]').forEach(sel => {
  sel.addEventListener('change', () => {
    const name = sel.dataset.filter;
    const fn = { books: loadBooks, copies: loadCopies, checkouts: loadCheckouts }[name];
    if (fn) fn();
  });
});

showPage();