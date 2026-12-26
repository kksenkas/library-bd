require('dotenv').config();
const express = require('express');
const { Pool, types } = require('pg');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// DATE отдаём строкой 'ГГГГ-ММ-ДД', иначе из-за часового пояса дата сдвигается на день назад
types.setTypeParser(1082, v => v);

const app = express();
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static('uploads'));
app.use(express.static('public')); 

// Переходы по адресам /books, /authors и т.д.: отдаём одну и ту же страницу
const PAGES = ['books', 'authors', 'genres', 'copies', 'readers', 'employees', 'checkouts', 'reports'];
app.get(PAGES.map(p => '/' + p), (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

if (!fs.existsSync('uploads')) fs.mkdirSync('uploads');

const pool = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  port: process.env.DB_PORT,
});

pool.connect()
  .then(() => console.log('✅ БД подключена'))
  .catch(err => console.error('❌ Ошибка БД:', err.message));

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname))
});
const upload = multer({ storage });


// ---------- Проверки и ошибки ----------
class AppError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const fail = (message, status) => { throw new AppError(message, status); };
const clean = v => String(v ?? '').trim().replace(/\s+/g, ' ');

function sendError(res, e) {
  if (e instanceof AppError) return res.status(e.status).json({ error: e.message });
  if (e.code === '23505') return res.status(409).json({ error: 'Такая запись уже есть' });
  if (e.code === '23503') return res.status(409).json({ error: 'Запись используется в других данных' });
  console.error(e);
  res.status(500).json({ error: 'Ошибка сервера' });
}

async function transaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally { client.release(); }
}

// Принимаем +7/8 и ещё 10 цифр; пробелы, скобки и дефисы разрешены
function normalizePhone(value) {
  const raw = clean(value);
  const digits = raw.replace(/\D/g, '');
  if (!/^(\+7|8)[\d\s()-]+$/.test(raw) || digits.length !== 11)
    fail('Телефон укажите в формате +7 900 123-45-67');
  return `+7 ${digits.slice(1, 4)} ${digits.slice(4, 7)}-${digits.slice(7, 9)}-${digits.slice(9)}`;
}

function checkReader(body) {
  const first_name = clean(body.first_name), last_name = clean(body.last_name), email = clean(body.email);
  if (!first_name || !last_name) fail('Укажите имя и фамилию');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Некорректный email');
  return [first_name, last_name, normalizePhone(body.phone), email];
}

function checkAuthor(body) {
  const first_name = clean(body.first_name), last_name = clean(body.last_name), pseudonym = clean(body.pseudonym);
  if (!(first_name && last_name) && !pseudonym) fail('Нужны имя и фамилия или псевдоним');
  return [first_name || null, last_name || null, pseudonym || null];
}

function checkBook(body) {
  const title = clean(body.title);
  const year = Number(body.publication_year);
  const total = Number(body.total);
  const authors = clean(body.authors).split(',').map(clean).filter(Boolean);
  const genres = [].concat(body.genres || []).map(Number);
  if (!title) fail('Название не может быть пустым');
  if (clean(body.publication_year) === '' || !Number.isInteger(year) || year < 0 || year > 2100) fail('Год: целое число от 0 до 2100');
  if (!authors.length) fail('Укажите хотя бы одного автора');
  if (!genres.length || genres.some(g => !Number.isInteger(g) || g < 1)) fail('Выберите хотя бы один жанр');
  if (!Number.isInteger(total) || total < 1 || total > 999) fail('Экземпляров должно быть от 1 до 999');
  return { title, year, total, authors, genres };
}

// Автор задаётся как "Фамилия Имя" или псевдонимом
async function findOrCreateAuthor(client, name) {
  let { rows } = await client.query(
    `SELECT id FROM author
      WHERE lower(concat_ws(' ', last_name, first_name)) = lower($1) OR lower(pseudonym) = lower($1)
      ORDER BY id LIMIT 1`, [name]);
  if (rows[0]) return rows[0].id;
  const [lastName, ...rest] = name.split(' ');
  if (!rest.length) {
    ({ rows } = await client.query('SELECT id FROM author WHERE lower(last_name) = lower($1)', [name]));
    if (rows.length > 1) fail(`Авторов с фамилией «${name}» несколько, укажите имя`);
    if (rows[0]) return rows[0].id;
  }
  ({ rows } = await client.query(
    'INSERT INTO author (first_name, last_name, pseudonym) VALUES ($1,$2,$3) RETURNING id',
    rest.length ? [rest.join(' '), lastName, null] : [null, null, name]));
  return rows[0].id;
}

async function saveLinks(client, bookId, { authors, genres }) {
  for (const name of authors) {
    const authorId = await findOrCreateAuthor(client, name);
    await client.query('INSERT INTO book_author (book_id, author_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [bookId, authorId]);
  }
  for (const genreId of genres) {
    await client.query('INSERT INTO book_genre (book_id, genre_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [bookId, genreId]);
  }
}

async function addCopies(client, bookId, count) {
  for (let i = 0; i < count; i++) {
    await client.query('INSERT INTO book_copy (book_id, status) VALUES ($1,$2)', [bookId, 'available']);
  }
}

app.get('/api/books', async (req, res) => {
  try {
    const { search, genre, sort } = req.query;
    let sql = `
      SELECT b.*,
        (SELECT COUNT(*) FROM book_copy bc WHERE bc.book_id = b.id AND bc.status = 'available') AS available,
        (SELECT COUNT(*) FROM book_copy bc WHERE bc.book_id = b.id) AS total,
        (SELECT string_agg(COALESCE(NULLIF(concat_ws(' ', a.last_name, a.first_name), ''), a.pseudonym), ', ')
           FROM book_author ba JOIN author a ON a.id = ba.author_id
          WHERE ba.book_id = b.id) AS authors,
        (SELECT string_agg(g.name, ', ')
           FROM book_genre bg JOIN genre g ON g.id = bg.genre_id
          WHERE bg.book_id = b.id) AS genres,
        ARRAY(SELECT bg.genre_id FROM book_genre bg WHERE bg.book_id = b.id) AS genre_ids
      FROM book b
      WHERE 1=1
    `;
    const params = [];
    if (search) { params.push(`%${search}%`); sql += ` AND b.title ILIKE $${params.length}`; }
    if (genre)  { params.push(genre); sql += ` AND EXISTS (SELECT 1 FROM book_genre bg JOIN genre g ON g.id=bg.genre_id WHERE bg.book_id=b.id AND g.name=$${params.length})`; }
    
    if (sort === 'id') sql += ' ORDER BY b.id';
    else if (sort === 'year') sql += ' ORDER BY b.publication_year';
    else if (sort === 'avail') sql += ' ORDER BY available DESC';
    else sql += ' ORDER BY b.title'; // по умолчанию (если sort пустой)

    const { rows } = await pool.query(sql, params);
    res.json(rows);
  } catch (e) { sendError(res, e); }
});

app.post('/api/books', async (req, res) => {
  try {
    const book = checkBook(req.body);
    const id = await transaction(async client => {
      const { rows } = await client.query(
        'INSERT INTO book (title, publication_year) VALUES ($1,$2) RETURNING id', [book.title, book.year]);
      await saveLinks(client, rows[0].id, book);
      await addCopies(client, rows[0].id, book.total);
      return rows[0].id;
    });
    res.json({ id });
  } catch (e) { sendError(res, e); }
});

app.put('/api/books/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const book = checkBook(req.body);
    await transaction(async client => {
      const upd = await client.query('UPDATE book SET title=$1, publication_year=$2 WHERE id=$3', [book.title, book.year, id]);
      if (!upd.rowCount) fail('Книга не найдена', 404);
      await client.query('DELETE FROM book_author WHERE book_id=$1', [id]);
      await client.query('DELETE FROM book_genre WHERE book_id=$1', [id]);
      await saveLinks(client, id, book);

      const cnt = await client.query('SELECT COUNT(*)::int AS c FROM book_copy WHERE book_id=$1', [id]);
      const diff = book.total - cnt.rows[0].c;
      if (diff > 0) await addCopies(client, id, diff);
      if (diff < 0) {
        // убираем только свободные экземпляры, которые ни разу не выдавались
        const del = await client.query(
          `DELETE FROM book_copy WHERE id IN (
             SELECT bc.id FROM book_copy bc
              WHERE bc.book_id=$1 AND bc.status='available'
                AND NOT EXISTS (SELECT 1 FROM book_checkout ch WHERE ch.copy_id=bc.id)
              ORDER BY bc.id DESC LIMIT $2)`, [id, -diff]);
        if (del.rowCount < -diff) fail('Нельзя уменьшить: остальные экземпляры выданы или есть в журнале выдач', 409);
      }
    });
    res.json({ ok: true });
  } catch (e) { sendError(res, e); }
});

app.delete('/api/books/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await transaction(async client => {
      const used = await client.query(
        'SELECT 1 FROM book_checkout ch JOIN book_copy bc ON bc.id=ch.copy_id WHERE bc.book_id=$1 LIMIT 1', [id]);
      if (used.rowCount) fail('Нельзя удалить: книга есть в журнале выдач', 409);
      await client.query('DELETE FROM book_copy WHERE book_id=$1', [id]);
      await client.query('DELETE FROM book_author WHERE book_id=$1', [id]);
      await client.query('DELETE FROM book_genre WHERE book_id=$1', [id]);
      await client.query('DELETE FROM book WHERE id=$1', [id]);
    });
    res.json({ ok: true });
  } catch (e) { sendError(res, e); }
});

app.get('/api/authors', async (req, res) => {
  try {
    const { search } = req.query;
    let sql = `SELECT a.*, (SELECT COUNT(*) FROM book_author ba WHERE ba.author_id=a.id) AS books_count FROM author a`;
    const params = [];
    if (search) { params.push(`%${search}%`); sql += ` WHERE a.last_name ILIKE $1 OR a.first_name ILIKE $1 OR a.pseudonym ILIKE $1`; }
    sql += ' ORDER BY a.id'; // <-- всегда по id
    const { rows } = await pool.query(sql, params);
    res.json(rows);
  } catch (e) { sendError(res, e); }
});

app.post('/api/authors', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'INSERT INTO author (first_name, last_name, pseudonym) VALUES ($1,$2,$3) RETURNING *', checkAuthor(req.body));
    res.json(rows[0]);
  } catch (e) { sendError(res, e); }
});

app.put('/api/authors/:id', async (req, res) => {
  try {
    await pool.query('UPDATE author SET first_name=$1, last_name=$2, pseudonym=$3 WHERE id=$4',
      [...checkAuthor(req.body), req.params.id]);
    res.json({ ok: true });
  } catch (e) { sendError(res, e); }
});

app.delete('/api/authors/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM author WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { sendError(res, e); }
});

app.get('/api/genres', async (req, res) => {
  try {
    const { search } = req.query;
    let sql = `SELECT g.*, (SELECT COUNT(*) FROM book_genre bg WHERE bg.genre_id=g.id) AS books_count FROM genre g`;
    const params = [];
    if (search) { params.push(`%${search}%`); sql += ` WHERE g.name ILIKE $1`; }
    sql += ' ORDER BY g.id'; // <-- всегда по id
    const { rows } = await pool.query(sql, params);
    res.json(rows);
  } catch (e) { sendError(res, e); }
});

async function checkGenre(body, id = 0) {
  const name = clean(body.name);
  if (!name) fail('Название жанра не может быть пустым');
  const same = await pool.query('SELECT 1 FROM genre WHERE lower(name)=lower($1) AND id<>$2', [name, id]);
  if (same.rowCount) fail('Такой жанр уже есть', 409);
  return name;
}

app.post('/api/genres', async (req, res) => {
  try {
    const { rows } = await pool.query('INSERT INTO genre (name) VALUES ($1) RETURNING *', [await checkGenre(req.body)]);
    res.json(rows[0]);
  } catch (e) { sendError(res, e); }
});

app.put('/api/genres/:id', async (req, res) => {
  try {
    await pool.query('UPDATE genre SET name=$1 WHERE id=$2', [await checkGenre(req.body, req.params.id), req.params.id]);
    res.json({ ok: true });
  } catch (e) { sendError(res, e); }
});

app.delete('/api/genres/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await transaction(async client => {
      const only = await client.query(
        `SELECT 1 FROM book_genre bg WHERE bg.genre_id=$1
           AND NOT EXISTS (SELECT 1 FROM book_genre o WHERE o.book_id=bg.book_id AND o.genre_id<>$1) LIMIT 1`, [id]);
      if (only.rowCount) fail('Нельзя удалить: есть книги, у которых это единственный жанр', 409);
      await client.query('DELETE FROM book_genre WHERE genre_id=$1', [id]);
      await client.query('DELETE FROM genre WHERE id=$1', [id]);
    });
    res.json({ ok: true });
  } catch (e) { sendError(res, e); }
});

app.get('/api/copies', async (req, res) => {
  try {
    const { search, status } = req.query;
    let sql = `SELECT bc.*, b.title AS book_title,
                 (SELECT r.last_name || ' ' || r.first_name FROM book_checkout ch
                  JOIN reader r ON r.id=ch.reader_id
                  WHERE ch.copy_id=bc.id AND ch.actual_return_date IS NULL LIMIT 1) AS reader
               FROM book_copy bc JOIN book b ON b.id=bc.book_id WHERE 1=1`;
    const params = [];
    if (search) { params.push(`%${search}%`); sql += ` AND b.title ILIKE $${params.length}`; }
    if (status) { params.push(status); sql += ` AND bc.status=$${params.length}`; }
    sql += ' ORDER BY bc.id';
    const { rows } = await pool.query(sql, params);
    res.json(rows);
  } catch (e) { sendError(res, e); }
});

app.post('/api/copies', async (req, res) => {
  try {
    // новый экземпляр всегда свободен: "выдан" он становится только через выдачу
    const { rows } = await pool.query(
      'INSERT INTO book_copy (book_id, status) VALUES ($1,$2) RETURNING *', [req.body.book_id, 'available']);
    res.json(rows[0]);
  } catch (e) { sendError(res, e); }
});

app.delete('/api/copies/:id', async (req, res) => {
  try {
    const used = await pool.query('SELECT 1 FROM book_checkout WHERE copy_id=$1 LIMIT 1', [req.params.id]);
    if (used.rowCount) fail('Нельзя удалить: экземпляр есть в журнале выдач', 409);
    await pool.query('DELETE FROM book_copy WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { sendError(res, e); }
});

app.get('/api/readers', async (req, res) => {
  try {
    const { search, sort } = req.query;
    let sql = `SELECT r.*,
      (SELECT COUNT(*) FROM book_checkout ch WHERE ch.reader_id=r.id AND ch.actual_return_date IS NULL) AS active_count
      FROM reader r WHERE 1=1`;
    const params = [];
    if (search) { params.push(`%${search}%`); sql += ` AND (r.last_name ILIKE $1 OR r.first_name ILIKE $1 OR r.phone ILIKE $1 OR r.email ILIKE $1)`; }
    sql += sort === 'id' ? ' ORDER BY r.id'
         : sort === 'active' ? ' ORDER BY active_count DESC'
         : ' ORDER BY r.last_name';
    const { rows } = await pool.query(sql, params);
    res.json(rows);
  } catch (e) { sendError(res, e); }
});

app.post('/api/readers', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'INSERT INTO reader (first_name, last_name, phone, email) VALUES ($1,$2,$3,$4) RETURNING *', checkReader(req.body));
    res.json(rows[0]);
  } catch (e) { sendError(res, e); }
});

app.put('/api/readers/:id', async (req, res) => {
  try {
    await pool.query('UPDATE reader SET first_name=$1, last_name=$2, phone=$3, email=$4 WHERE id=$5',
      [...checkReader(req.body), req.params.id]);
    res.json({ ok: true });
  } catch (e) { sendError(res, e); }
});

app.delete('/api/readers/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE book_copy SET status = 'available'
        WHERE id IN (SELECT copy_id FROM book_checkout
                      WHERE reader_id = $1 AND actual_return_date IS NULL)`,
      [req.params.id]
    );
    await client.query('DELETE FROM book_checkout WHERE reader_id = $1', [req.params.id]);
    await client.query('DELETE FROM reader WHERE id = $1', [req.params.id]);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (e) {
    await client.query('ROLLBACK');
    sendError(res, e);
  } finally {
    client.release();
  }
});

app.get('/api/employees', async (req, res) => {
  try {
    const { search } = req.query;
    let sql = `SELECT * FROM employee WHERE 1=1`;
    const params = [];
    if (search) { params.push(`%${search}%`); sql += ` AND (last_name ILIKE $1 OR first_name ILIKE $1)`; }
    sql += ' ORDER BY last_name';
    const { rows } = await pool.query(sql, params);
    res.json(rows);
  } catch (e) { sendError(res, e); }
});

app.post('/api/employees', upload.single('photo'), async (req, res) => {
  const { first_name, last_name, position } = req.body;
  const photo_path = req.file ? '/uploads/' + req.file.filename : null;
  try {
    if (![first_name, last_name, position].every(clean)) fail('Заполните имя, фамилию и должность');
    const { rows } = await pool.query(
      'INSERT INTO employee (first_name, last_name, position, photo_path) VALUES ($1,$2,$3,$4) RETURNING *',
      [first_name, last_name, position, photo_path]
    );
    res.json(rows[0]);
  } catch (e) { sendError(res, e); }
});

app.put('/api/employees/:id', upload.single('photo'), async (req, res) => {
  const { first_name, last_name, position } = req.body;
  const id = req.params.id;
  try {
    if (![first_name, last_name, position].every(clean)) fail('Заполните имя, фамилию и должность');
    let photo_path;
    if (req.file) photo_path = '/uploads/' + req.file.filename;
    else {
      const old = await pool.query('SELECT photo_path FROM employee WHERE id=$1', [id]);
      photo_path = req.body.remove_photo ? null : old.rows[0]?.photo_path;
    }
    await pool.query(
      'UPDATE employee SET first_name=$1, last_name=$2, position=$3, photo_path=$4 WHERE id=$5',
      [first_name, last_name, position, photo_path, id]
    );
    res.json({ ok: true });
  } catch (e) { sendError(res, e); }
});

app.delete('/api/employees/:id', async (req, res) => {
  try {
    const used = await pool.query('SELECT 1 FROM book_checkout WHERE employee_id=$1 LIMIT 1', [req.params.id]);
    if (used.rowCount) fail('Нельзя удалить: сотрудник оформлял выдачи', 409);
    await pool.query('DELETE FROM employee WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { sendError(res, e); }
});

app.get('/api/checkouts', async (req, res) => {
  try {
    const { search, filter } = req.query;
    let sql = `
      SELECT ch.*,
        r.last_name || ' ' || r.first_name AS reader_name,
        b.title AS book_title,
        e.last_name || ' ' || e.first_name AS employee_name,
        (ch.planned_return_date < CURRENT_DATE AND ch.actual_return_date IS NULL) AS overdue,
        GREATEST(0, COALESCE(ch.actual_return_date, CURRENT_DATE) - ch.planned_return_date) AS overdue_days
      FROM book_checkout ch
      JOIN reader r ON r.id=ch.reader_id
      JOIN book_copy bc ON bc.id=ch.copy_id
      JOIN book b ON b.id=bc.book_id
      JOIN employee e ON e.id=ch.employee_id
      WHERE 1=1
    `;
    const params = [];
    if (search) { params.push(`%${search}%`); sql += ` AND (r.last_name ILIKE $${params.length} OR b.title ILIKE $${params.length})`; }
    if (filter === 'active') sql += ` AND ch.actual_return_date IS NULL`;
    else if (filter === 'overdue') sql += ` AND ch.actual_return_date IS NULL AND ch.planned_return_date < CURRENT_DATE`;
    else if (filter === 'returned') sql += ` AND ch.actual_return_date IS NOT NULL`;
    sql += ' ORDER BY ch.id';
    const { rows } = await pool.query(sql, params);
    res.json(rows);
  } catch (e) { sendError(res, e); }
});

app.post('/api/checkouts', async (req, res) => {
  const { reader_id, copy_id, employee_id, issue_date, planned_return_date } = req.body;
  try {
    if (!reader_id || !copy_id || !employee_id || !issue_date || !planned_return_date) fail('Заполните все поля выдачи');
    if (planned_return_date < issue_date) fail('Дата возврата не может быть раньше выдачи');
    const row = await transaction(async client => {
      // занимаем экземпляр, только если он свободен
      const taken = await client.query("UPDATE book_copy SET status='issued' WHERE id=$1 AND status='available'", [copy_id]);
      if (!taken.rowCount) fail('Этот экземпляр уже выдан', 409);
      const { rows } = await client.query(`
        INSERT INTO book_checkout (reader_id, copy_id, employee_id, issue_date, planned_return_date)
        VALUES ($1,$2,$3,$4,$5) RETURNING *
      `, [reader_id, copy_id, employee_id, issue_date, planned_return_date]);
      return rows[0];
    });
    res.json(row);
  } catch (e) { sendError(res, e); }
});

app.put('/api/checkouts/:id/return', async (req, res) => {
  try {
    await transaction(async client => {
      const { rows } = await client.query(
        `UPDATE book_checkout SET actual_return_date = CURRENT_DATE
          WHERE id=$1 AND actual_return_date IS NULL RETURNING copy_id`, [req.params.id]);
      if (!rows[0]) fail('Выдача не найдена или книга уже возвращена', 409);
      await client.query("UPDATE book_copy SET status='available' WHERE id=$1", [rows[0].copy_id]);
    });
    res.json({ ok: true });
  } catch (e) { sendError(res, e); }
});

app.get('/api/reports/popular', async (req, res) => {
  const { rows } = await pool.query(`
    SELECT b.title, COUNT(ch.id)::int AS cnt
    FROM book_checkout ch
    JOIN book_copy bc ON bc.id=ch.copy_id
    JOIN book b ON b.id=bc.book_id
    GROUP BY b.id ORDER BY cnt DESC LIMIT 20
  `);
  res.json(rows);
});

app.get('/api/reports/overdue', async (req, res) => {
  const { rows } = await pool.query(`
    SELECT r.last_name || ' ' || r.first_name AS reader, b.title AS book,
      (CURRENT_DATE - ch.planned_return_date)::int AS days
    FROM book_checkout ch
    JOIN reader r ON r.id=ch.reader_id
    JOIN book_copy bc ON bc.id=ch.copy_id
    JOIN book b ON b.id=bc.book_id
    WHERE ch.actual_return_date IS NULL AND ch.planned_return_date < CURRENT_DATE
    ORDER BY days DESC
  `);
  res.json(rows);
});

app.get('/api/reports/genres', async (req, res) => {
  const { rows } = await pool.query(`
    SELECT g.name AS genre, COUNT(bg.book_id)::int AS cnt
    FROM genre g LEFT JOIN book_genre bg ON bg.genre_id=g.id
    GROUP BY g.id ORDER BY cnt DESC
  `);
  res.json(rows);
});

app.get('/api/reports/readers', async (req, res) => {
  const { rows } = await pool.query(`
    SELECT r.last_name || ' ' || r.first_name AS reader, COUNT(ch.id)::int AS cnt
    FROM reader r LEFT JOIN book_checkout ch ON ch.reader_id=r.id
    GROUP BY r.id ORDER BY cnt DESC LIMIT 20
  `);
  res.json(rows);
});

app.get('/api/reports/period', async (req, res) => {
  const { from, to } = req.query;
  if (!from || !to || from > to) return res.status(400).json({ error: 'Укажите корректный период' });
  const { rows } = await pool.query(`
    SELECT r.last_name || ' ' || r.first_name AS reader, b.title AS book, ch.issue_date
    FROM book_checkout ch
    JOIN reader r ON r.id=ch.reader_id
    JOIN book_copy bc ON bc.id=ch.copy_id
    JOIN book b ON b.id=bc.book_id
    WHERE ch.issue_date BETWEEN $1 AND $2
    ORDER BY ch.issue_date
  `, [from, to]);
  res.json(rows);
});

// ошибки отчётов и прочих обработчиков без try/catch
app.use((err, req, res, next) => sendError(res, err));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🚀 http://localhost:${PORT}`));