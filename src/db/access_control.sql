-- PostgreSQL rollari. Ushbu faylni DB egasi/superuser sifatida bajaring.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'library_admin_role') THEN
        CREATE ROLE library_admin_role NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'library_user_role') THEN
        CREATE ROLE library_user_role NOLOGIN;
    END IF;
END
$$;

GRANT SELECT, INSERT, UPDATE, DELETE ON
    lib_users, lib_categories, lib_authors, lib_books,
    lib_book_authors, lib_loans, lib_fines
TO library_admin_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO library_admin_role;
GRANT SELECT ON v_active_loans, v_book_inventory TO library_admin_role;

GRANT SELECT ON
    lib_books, lib_categories, lib_authors, lib_loans, lib_fines,
    v_active_loans, v_book_inventory
TO library_user_role;
