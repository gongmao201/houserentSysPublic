-- [P2-04] 收藏唯一性：同一用户对同一房源只能有一条有效收藏
-- 实现方式：MySQL 无「部分唯一索引」，因此用生成列 + 唯一索引：
--   active_key = IF(del_flag = 0, CONCAT(user_id,':',house_id), NULL)
--   唯一索引允许多行 NULL，故「已删除的历史记录」不会互相冲突。
-- 增量安全：先清理存量重复行（保留 id 最小的一条，其余逻辑删除），再建索引。

-- 1) 清理重复收藏：同一 (user_id, house_id) 只保留一条 del_flag = 0 的记录
UPDATE hrent_collection t
JOIN (
    SELECT MIN(id) AS keep_id, user_id, house_id
    FROM hrent_collection
    WHERE del_flag = 0 AND user_id IS NOT NULL AND house_id IS NOT NULL
    GROUP BY user_id, house_id
    HAVING COUNT(1) > 1
) d ON t.user_id = d.user_id AND t.house_id = d.house_id
SET t.del_flag = 1
WHERE t.del_flag = 0 AND t.id <> d.keep_id;

-- 2) 生成列 + 唯一索引（重复执行前先删除旧列，保证幂等）
ALTER TABLE hrent_collection
    ADD COLUMN active_key VARCHAR(200)
        GENERATED ALWAYS AS (IF(del_flag = 0, CONCAT(IFNULL(user_id, ''), ':', IFNULL(house_id, '')), NULL)) STORED;

ALTER TABLE hrent_collection
    ADD UNIQUE KEY uk_collection_active (active_key);
