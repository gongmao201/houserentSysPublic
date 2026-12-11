-- =====================================================================
-- V80 · 标签字典改「可验证条件」（docs/61 §2.3 标签字典地基 / §2.6 迁移项1）
-- 原则：标签必须是现场或凭证可核对的条件，禁止主观形容词。
--   改名：9001 养宠 → 可养宠；9002 近地铁 → 距地铁≤500m
--   保留：9003 有电梯（本身可验证）
--   下线：9004 采光好（主观、不可核对）→ del_flag=1，关联一并软删
--   新增：9005 押一付一 / 9006 可短租 / 9007 独立卫浴
-- =====================================================================

SET NAMES utf8mb4;

UPDATE hrent_tag
SET name = '可养宠', remake = '可验证：合同/现场允许饲养宠物', update_time = NOW()
WHERE id = '9001';

UPDATE hrent_tag
SET name = '距地铁≤500m', remake = '可验证：实测步行距离≤500米', update_time = NOW()
WHERE id = '9002';

UPDATE hrent_tag
SET remake = '可验证：楼栋配有电梯', update_time = NOW()
WHERE id = '9003';

UPDATE hrent_tag
SET del_flag = 1, update_time = NOW()
WHERE id = '9004';

UPDATE hrent_tag_and_house
SET del_flag = 1, update_time = NOW()
WHERE tag_id = '9004' AND del_flag = 0;

INSERT INTO hrent_tag (id, name, rgb, state, remake, create_by, create_time, update_by, update_time, del_flag)
VALUES
 ('9005', '押一付一', '#7C3AED', '1', '可验证：押金=1个月租金且首付=1个月租金', '2', NOW(), '2', NOW(), 0),
 ('9006', '可短租',   '#0891B1', '1', '可验证：接受租期短于12个月',             '2', NOW(), '2', NOW(), 0),
 ('9007', '独立卫浴', '#DB2777', '1', '可验证：卫生间独立、非合租共用',         '2', NOW(), '2', NOW(), 0)
ON DUPLICATE KEY UPDATE
    name = VALUES(name), rgb = VALUES(rgb), state = '1',
    remake = VALUES(remake), del_flag = 0, update_time = NOW();
