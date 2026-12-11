-- =====================================================================
-- V81 · 房源加 biz_area（商圈/小区）列（docs/61 §2.6 迁移项4）
-- 用途：区位两级展示（区·小区）与小区维度热度榜 GROUP BY biz_area。
-- 回填：种子数据 address 首段即小区名（"云栖花园 1栋101室"），按首个空格截取；
--       不符合该形态的地址留 NULL，由后续逆地理编码写入路径补齐。
-- =====================================================================

SET NAMES utf8mb4;

ALTER TABLE hrent_house_resource
    ADD COLUMN biz_area VARCHAR(64) DEFAULT NULL COMMENT '商圈/小区（区位第二级）' AFTER county,
    ADD KEY idx_biz_area (biz_area);

UPDATE hrent_house_resource
SET biz_area = TRIM(SUBSTRING_INDEX(address, ' ', 1))
WHERE biz_area IS NULL
  AND del_flag = 0
  AND address LIKE '% %'
  AND CHAR_LENGTH(TRIM(SUBSTRING_INDEX(address, ' ', 1))) BETWEEN 2 AND 16;
