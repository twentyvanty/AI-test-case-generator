#!/bin/bash
# Runs once, when the MySQL volume is first created: a separate database for Keycloak,
# owned by the same "app" user as the application database.
set -e
mysql --protocol=socket -uroot -p"$MYSQL_ROOT_PASSWORD" <<SQL
CREATE DATABASE IF NOT EXISTS keycloak CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT ALL PRIVILEGES ON keycloak.* TO '$MYSQL_USER'@'%';
FLUSH PRIVILEGES;
SQL
