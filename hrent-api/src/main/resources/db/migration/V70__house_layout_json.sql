-- V70：2D 户型最小切片
-- 1) layout_json：整包 JSON（TEXT，服务端限制 <= 64KB/深度/数量）
-- 2) version：V22 已存在；这里做幂等兜底，避免从更老基线导入时缺列。
-- 注意：Flyway 只执行一次，但 DDL 在 MySQL 会隐式提交；用 information_schema 判断保证可重试。

SET @db_name = DATABASE();

SET @has_version = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = @db_name
      AND TABLE_NAME = 'hrent_house_resource'
      AND COLUMN_NAME = 'version'
);
SET @add_version_sql = IF(
    @has_version = 0,
    'ALTER TABLE hrent_house_resource ADD COLUMN version INT NOT NULL DEFAULT 0',
    'SELECT 1'
);
PREPARE add_version_stmt FROM @add_version_sql;
EXECUTE add_version_stmt;
DEALLOCATE PREPARE add_version_stmt;

SET @has_layout = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = @db_name
      AND TABLE_NAME = 'hrent_house_resource'
      AND COLUMN_NAME = 'layout_json'
);
SET @add_layout_sql = IF(
    @has_layout = 0,
    'ALTER TABLE hrent_house_resource ADD COLUMN layout_json TEXT NULL',
    'SELECT 1'
);
PREPARE add_layout_stmt FROM @add_layout_sql;
EXECUTE add_layout_stmt;
DEALLOCATE PREPARE add_layout_stmt;
