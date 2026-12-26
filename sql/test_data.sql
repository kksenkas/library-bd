INSERT INTO genre (name) VALUES ('Роман'), ('Сатира'), ('Поэзия');
INSERT INTO author (first_name, last_name, pseudonym) VALUES
 ('Лев','Толстой',NULL), ('Илья','Ильф',NULL), ('Евгений','Петров',NULL), ('Александр','Пушкин',NULL);
INSERT INTO book (title, publication_year) VALUES ('Война и мир',1869), ('Двенадцать стульев',1928), ('Евгений Онегин',1833);
INSERT INTO book_author VALUES (1,1), (2,2), (2,3), (3,4);
INSERT INTO book_genre VALUES (1,1), (2,1), (2,2), (3,3);
INSERT INTO book_copy (book_id, status) VALUES (1,'issued'), (1,'available'), (2,'issued'), (3,'available');
INSERT INTO reader (first_name, last_name, phone, email) VALUES
 ('Анна','Смирнова','+7 900 111-22-33','anna@example.com'),
 ('Павел','Орлов','+7 900 444-55-66','pavel@example.com');
INSERT INTO employee (first_name, last_name, position) VALUES ('Мария','Иванова','Библиотекарь');
INSERT INTO book_checkout (reader_id, copy_id, employee_id, issue_date, planned_return_date) VALUES
 (1,1,1,CURRENT_DATE-30,CURRENT_DATE-16), (2,3,1,CURRENT_DATE-3,CURRENT_DATE+11);
