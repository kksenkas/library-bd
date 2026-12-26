CREATE TABLE book (
  id SERIAL PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  cover_path VARCHAR(500),
  publication_year INT NOT NULL CHECK (publication_year BETWEEN 0 AND 2100)
);
CREATE TABLE author (
  id SERIAL PRIMARY KEY,
  first_name VARCHAR(100),
  last_name VARCHAR(100),
  pseudonym VARCHAR(100)
);
CREATE TABLE genre (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE
);
CREATE TABLE book_author (
  book_id INT NOT NULL,
  author_id INT NOT NULL,
  PRIMARY KEY (book_id, author_id),
  CONSTRAINT fk_book_author_book FOREIGN KEY (book_id) REFERENCES book(id),
  CONSTRAINT fk_book_author_author FOREIGN KEY (author_id) REFERENCES author(id)
);
CREATE TABLE book_genre (
  book_id INT NOT NULL,
  genre_id INT NOT NULL,
  PRIMARY KEY (book_id, genre_id),
  CONSTRAINT fk_book_genre_book FOREIGN KEY (book_id) REFERENCES book(id),
  CONSTRAINT fk_book_genre_genre FOREIGN KEY (genre_id) REFERENCES genre(id)
);
CREATE TABLE book_copy (
  id SERIAL PRIMARY KEY,
  book_id INT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'available' CHECK (status IN ('available','issued')),
  CONSTRAINT fk_book_copy_book FOREIGN KEY (book_id) REFERENCES book(id)
);
CREATE TABLE reader (
  id SERIAL PRIMARY KEY,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  registration_date DATE NOT NULL DEFAULT CURRENT_DATE
);
CREATE TABLE employee (
  id SERIAL PRIMARY KEY,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  position VARCHAR(100) NOT NULL,
  photo_path VARCHAR(500)
);
CREATE TABLE book_checkout (
  id SERIAL PRIMARY KEY,
  reader_id INT NOT NULL,
  copy_id INT NOT NULL,
  employee_id INT NOT NULL,
  issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
  planned_return_date DATE,
  actual_return_date DATE,
  CONSTRAINT fk_book_checkout_reader FOREIGN KEY (reader_id) REFERENCES reader(id),
  CONSTRAINT fk_book_checkout_copy FOREIGN KEY (copy_id) REFERENCES book_copy(id),
  CONSTRAINT fk_book_checkout_employee FOREIGN KEY (employee_id) REFERENCES employee(id)
);
