-- =============================================================================
-- 演示数据增量补全（幂等，可重复执行）
--
-- 背景：seed_dev.sql 已覆盖 60 房源 / 41 租约 / 90 租金 / 360 账单明细，
-- 但以下页面进去是空的，演示效果差：
--   报修管理 0 条、我的收藏 0 条、看房申请 1 条、租房申请 2 条、
--   消息中心 1 条、电子合同 0 条、账单流水 1 条。
--
-- 本文件只补这些缺口，全部使用固定前缀 ID（SEEDX*）+ 幂等写法，
-- 重复执行不会产生重复行，也不会覆盖用户自己造的数据。
--
-- 依赖：must run AFTER seed_dev.sql（依赖 SEEDH*/SEEDG*/SEEDL*/SEEDT* 数据）
-- 用法：mysql -u.. -p.. house_rent < seed_demo_extra.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. 看房申请（12 条：待处理 / 已通过 / 已拒绝 三种状态都有）
-- -----------------------------------------------------------------------------
INSERT INTO hrent_apply_view
    (id, apply_user_id, house_id, view_time, view_time_re, state, create_by, create_time, update_by, update_time, del_flag)
SELECT CONCAT('SEEDXV', LPAD(n, 3, '0')),
       ELT(1 + ((n - 1) % 8), 'SEEDT1','SEEDT2','SEEDT3','SEEDT4','SEEDT5','SEEDT6','SEEDT7','SEEDT8'),
       CONCAT('SEEDH', LPAD(40 + n, 4, '0')),
       CONCAT(DATE_FORMAT(DATE_ADD(CURDATE(), INTERVAL ((n % 6) + 1) DAY), '%Y-%m-%d'),
              ' ', LPAD(9 + (n % 8), 2, '0'), ':00:00'),
       NULL,
       -- 0 待处理、1 已通过、2 已拒绝
       CASE WHEN n % 4 = 1 THEN 0 WHEN n % 4 = 2 THEN 1 WHEN n % 4 = 3 THEN 1 ELSE 2 END,
       ELT(1 + ((n - 1) % 8), 'SEEDT1','SEEDT2','SEEDT3','SEEDT4','SEEDT5','SEEDT6','SEEDT7','SEEDT8'),
       DATE_SUB(NOW(), INTERVAL n HOUR),
       'SEEDL1', NOW(), 0
FROM (SELECT 1 AS n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
      UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8
      UNION ALL SELECT 9 UNION ALL SELECT 10 UNION ALL SELECT 11 UNION ALL SELECT 12) seq
ON DUPLICATE KEY UPDATE
    view_time = VALUES(view_time), state = VALUES(state), update_time = NOW(), del_flag = 0;

-- -----------------------------------------------------------------------------
-- 2. 租房申请（15 条：待审核 7 + 已通过 5 + 已拒绝 3）
--    deposit_fen 由「月租 × 1」口径给出，与房源 money_fen 一致
-- -----------------------------------------------------------------------------
INSERT INTO hrent_apply_rent
    (id, apply_user_id, house_id, start_time, end_time, state, deposit, deposit_fen,
     contract_url, create_by, create_time, update_by, update_time, del_flag)
SELECT CONCAT('SEEDXR', LPAD(n, 3, '0')),
       ELT(1 + ((n - 1) % 8), 'SEEDT1','SEEDT2','SEEDT3','SEEDT4','SEEDT5','SEEDT6','SEEDT7','SEEDT8'),
       CONCAT('SEEDH', LPAD(n, 4, '0')),
       DATE_ADD(CURDATE(), INTERVAL ((n % 10) + 1) DAY),
       DATE_ADD(CURDATE(), INTERVAL (365 + (n % 10)) DAY),
       CASE WHEN n <= 7 THEN 0 WHEN n <= 12 THEN 1 ELSE 2 END,
       (1200 + (n % 12) * 200),
       (1200 + (n % 12) * 200) * 100,
       NULL,
       ELT(1 + ((n - 1) % 8), 'SEEDT1','SEEDT2','SEEDT3','SEEDT4','SEEDT5','SEEDT6','SEEDT7','SEEDT8'),
       DATE_SUB(NOW(), INTERVAL (n * 2) HOUR),
       'SEEDL1', NOW(), 0
FROM (SELECT 1 AS n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
      UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8
      UNION ALL SELECT 9 UNION ALL SELECT 10 UNION ALL SELECT 11 UNION ALL SELECT 12
      UNION ALL SELECT 13 UNION ALL SELECT 14 UNION ALL SELECT 15) seq
ON DUPLICATE KEY UPDATE
    state = VALUES(state), deposit_fen = VALUES(deposit_fen), update_time = NOW(), del_flag = 0;

-- -----------------------------------------------------------------------------
-- 3. 收藏（20 条：8 个租客收藏不同房源）
--    注意 V21 的唯一索引建在生成列 active_key 上，(user_id, house_id) 不能重复，
--    这里用 n 与 user 的错位保证组合唯一。
-- -----------------------------------------------------------------------------
INSERT INTO hrent_collection (id, house_id, user_id, create_by, create_time, update_by, update_time, del_flag)
SELECT CONCAT('SEEDC', LPAD(n, 3, '0')),
       CONCAT('SEEDH', LPAD(n * 2, 4, '0')),
       ELT(1 + ((n - 1) % 8), 'SEEDT1','SEEDT2','SEEDT3','SEEDT4','SEEDT5','SEEDT6','SEEDT7','SEEDT8'),
       ELT(1 + ((n - 1) % 8), 'SEEDT1','SEEDT2','SEEDT3','SEEDT4','SEEDT5','SEEDT6','SEEDT7','SEEDT8'),
       DATE_SUB(NOW(), INTERVAL (n * 3) DAY),
       NULL, NULL, 0
FROM (SELECT 1 AS n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
      UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8
      UNION ALL SELECT 9 UNION ALL SELECT 10 UNION ALL SELECT 11 UNION ALL SELECT 12
      UNION ALL SELECT 13 UNION ALL SELECT 14 UNION ALL SELECT 15 UNION ALL SELECT 16
      UNION ALL SELECT 17 UNION ALL SELECT 18 UNION ALL SELECT 19 UNION ALL SELECT 20) seq
ON DUPLICATE KEY UPDATE del_flag = 0, update_time = NOW();

-- -----------------------------------------------------------------------------
-- 4. 报修单（18 条，覆盖状态机各阶段 + 日志 + 图片）
--    状态机：CREATED → ACCEPTED → ON_SITE → COMPLETED → ACCEPTED_BY_TENANT
-- -----------------------------------------------------------------------------
INSERT INTO repair_order
    (id, house_id, lease_id, tenant_id, landlord_id, type, description, expect_time,
     status, accepted_by, accepted_at, arrived_at, completed_at, confirmed_at,
     cancel_reason, tenant_score, tenant_comment, version, idem_key,
     create_time, update_time, del_flag)
SELECT CONCAT('SEEDRP', LPAD(n, 3, '0')),
       g.house_id, g.id, g.tenant_id, g.create_by,
       ELT(1 + ((n - 1) % 5), 'WATER', 'ELECTRIC', 'DOOR_WINDOW', 'APPLIANCE', 'OTHER'),
       ELT(1 + ((n - 1) % 6),
           '卫生间下水道返味，水封可能损坏，麻烦安排师傅上门看看。',
           '客厅插座跳闸，换了空开也不行，怀疑线路有问题。',
           '卧室推拉门滑轮卡死，推不动，需要更换滑轮。',
           '空调制冷效果差，滤网已清洗仍不凉，可能需要加氟。',
           '厨房水龙头滴水，关不紧，一直在渗水。',
           '阳台地漏堵塞，下雨天积水严重，希望尽快处理。'),
       DATE_ADD(NOW(), INTERVAL ((n % 3) + 1) DAY),
       CASE
           WHEN n % 6 = 1 THEN 'CREATED'
           WHEN n % 6 = 2 THEN 'ACCEPTED'
           WHEN n % 6 = 3 THEN 'ON_SITE'
           WHEN n % 6 = 4 THEN 'COMPLETED'
           WHEN n % 6 = 5 THEN 'ACCEPTED_BY_TENANT'
           ELSE 'CANCELLED'
       END,
       IF(n % 6 IN (2,3,4,5), g.create_by, NULL),
       IF(n % 6 IN (2,3,4,5), DATE_SUB(NOW(), INTERVAL (n * 6) HOUR), NULL),
       IF(n % 6 IN (3,4,5), DATE_SUB(NOW(), INTERVAL (n * 4) HOUR), NULL),
       IF(n % 6 IN (4,5), DATE_SUB(NOW(), INTERVAL (n * 2) HOUR), NULL),
       IF(n % 6 = 5, DATE_SUB(NOW(), INTERVAL n HOUR), NULL),
       IF(n % 6 = 0, '租客自行解决，申请取消', NULL),
       IF(n % 6 = 5, 4 + (n % 2), IF(n % 6 = 5, '师傅上门很快，修得也不错。', NULL)),
       IF(n % 6 = 5, '师傅上门很快，修得也不错。', NULL),
       0, CONCAT('seed-rp-', n),
       DATE_SUB(NOW(), INTERVAL (n * 3) DAY), NOW(), 0
FROM (SELECT 1 AS n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
      UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8
      UNION ALL SELECT 9 UNION ALL SELECT 10 UNION ALL SELECT 11 UNION ALL SELECT 12
      UNION ALL SELECT 13 UNION ALL SELECT 14 UNION ALL SELECT 15 UNION ALL SELECT 16
      UNION ALL SELECT 17 UNION ALL SELECT 18) seq
JOIN (SELECT g.*, CAST(SUBSTRING(g.id, 6) AS UNSIGNED) AS gn
      FROM hrent_house_renting g
      WHERE g.id LIKE 'SEEDG%' AND g.status = 0) g
  ON g.gn = ((seq.n - 1) % 10) + 26
ON DUPLICATE KEY UPDATE status = VALUES(status), update_time = NOW(), del_flag = 0;

-- 4.1 报修流转日志（按状态补时间线）
INSERT INTO repair_log (id, repair_id, from_status, to_status, operator_id, operator_role, remark, create_time)
SELECT CONCAT('SEEDRPL', LPAD(n, 3, '0'), '-', k.k),
       CONCAT('SEEDRP', LPAD(n, 3, '0')),
       ELT(k.k, NULL, 'CREATED', 'ACCEPTED', 'ON_SITE', 'COMPLETED'),
       ELT(k.k, 'CREATED', 'ACCEPTED', 'ON_SITE', 'COMPLETED', 'ACCEPTED_BY_TENANT'),
       IF(k.k = 1, t.tenant_id, t.landlord_id),
       IF(k.k = 1, 'TENANT', 'LANDLORD'),
       ELT(k.k, '租客提交报修', '房东已接单', '师傅已上门', '维修完成待确认', '租客确认完成'),
       DATE_SUB(t.create_time, INTERVAL (6 - k.k) HOUR)
FROM (SELECT r.id, r.tenant_id, r.landlord_id, r.create_time,
             CAST(SUBSTRING(r.id, 7) AS UNSIGNED) AS n,
             r.status
      FROM repair_order r WHERE r.id LIKE 'SEEDRP%') t
CROSS JOIN (SELECT 1 AS k UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5) k
WHERE (t.status = 'CREATED'   AND k.k <= 1)
   OR (t.status = 'ACCEPTED'  AND k.k <= 2)
   OR (t.status = 'ON_SITE'   AND k.k <= 3)
   OR (t.status = 'COMPLETED' AND k.k <= 4)
   OR (t.status = 'ACCEPTED_BY_TENANT' AND k.k <= 5)
ON DUPLICATE KEY UPDATE remark = VALUES(remark);

-- 4.2 报修图片（提交时 1 张）
INSERT INTO repair_image (id, repair_id, url, stage, sort, create_time)
SELECT CONCAT('SEEDRPI', LPAD(n, 3, '0')),
       CONCAT('SEEDRP', LPAD(n, 3, '0')),
       CONCAT('/default/house/house', LPAD(1 + ((n - 1) % 25), 2, '0'), '.jpg'),
       'SUBMIT', 0, DATE_SUB(NOW(), INTERVAL (n * 3) DAY)
FROM (SELECT 1 AS n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
      UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8
      UNION ALL SELECT 9 UNION ALL SELECT 10 UNION ALL SELECT 11 UNION ALL SELECT 12) seq
ON DUPLICATE KEY UPDATE url = VALUES(url);

-- -----------------------------------------------------------------------------
-- 5. 站内消息（30 条，覆盖租客/房东/管理员三种接收者，含已读未读）
-- -----------------------------------------------------------------------------
INSERT INTO sys_message
    (id, receiver_type, receiver_id, message_name, text, title, state,
     `system`, create_by, create_time, update_by, update_time, del_flag)
SELECT CONCAT('SEEDM', LPAD(n, 3, '0')),
       ELT(1 + ((n - 1) % 3), 0, 0, 1),
       ELT(1 + ((n - 1) % 3),
           ELT(1 + ((n - 1) % 8), 'SEEDT1','SEEDT2','SEEDT3','SEEDT4','SEEDT5','SEEDT6','SEEDT7','SEEDT8'),
           ELT(1 + ((n - 1) % 8), 'SEEDT1','SEEDT2','SEEDT3','SEEDT4','SEEDT5','SEEDT6','SEEDT7','SEEDT8'),
           '1'),
       ELT(1 + ((n - 1) % 6), 'RENT_APPLY','VIEW_APPLY','BILL_DUE','REPAIR','SYSTEM','REVIEW'),
       ELT(1 + ((n - 1) % 6),
           '您的租房申请已通过，请尽快与房东确认入住时间。',
           '您有一条看房申请待处理，请及时回复租客。',
           '本月租金已到缴费日，请及时完成支付以免产生逾期。',
           '您的报修单已被接单，师傅将在约定时间上门。',
           '系统将于本周日凌晨 2:00-4:00 进行维护，期间可能短暂不可用。',
           '租客已对本次租约完成评价，可在评分管理中查看。'),
       ELT(1 + ((n - 1) % 6), '租房申请通过','看房申请待处理','租金缴费提醒','报修已接单','系统维护通知','收到新评价'),
       IF(n % 3 = 0, 1, 0),
       '1',
       ELT(1 + ((n - 1) % 5), 'SEEDL1','SEEDL2','SEEDL3','SEEDL4','SEEDL5'),
       DATE_SUB(NOW(), INTERVAL (n * 5) HOUR),
       NULL, NULL, 0
FROM (SELECT 1 AS n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
      UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8
      UNION ALL SELECT 9 UNION ALL SELECT 10 UNION ALL SELECT 11 UNION ALL SELECT 12
      UNION ALL SELECT 13 UNION ALL SELECT 14 UNION ALL SELECT 15 UNION ALL SELECT 16
      UNION ALL SELECT 17 UNION ALL SELECT 18 UNION ALL SELECT 19 UNION ALL SELECT 20
      UNION ALL SELECT 21 UNION ALL SELECT 22 UNION ALL SELECT 23 UNION ALL SELECT 24
      UNION ALL SELECT 25 UNION ALL SELECT 26 UNION ALL SELECT 27 UNION ALL SELECT 28
      UNION ALL SELECT 29 UNION ALL SELECT 30) seq
ON DUPLICATE KEY UPDATE title = VALUES(title), text = VALUES(text), del_flag = 0;

-- -----------------------------------------------------------------------------
-- 6. 账单流水（把已有账单补齐状态流转记录，账单详情页的时间线才有内容）
-- -----------------------------------------------------------------------------
INSERT INTO bill_log (id, bill_id, action, from_status, to_status, amount_fen, operator_id, remark, create_time)
SELECT CONCAT('SEEDBL', REPLACE(r.id, 'SEEDR', ''), '-', k.k),
       r.id,
       ELT(k.k, 'CREATE', 'MARK_PAID', 'CONFIRM'),
       ELT(k.k, NULL, 'UNPAID', 'MARKED'),
       ELT(k.k, 'UNPAID', 'MARKED', 'PAID'),
       r.amount_fen,
       IF(k.k = 2, r.tenant_id, IF(k.k = 3, r.create_by, '1')),
       ELT(k.k, '系统生成账单', '租客标记已缴', '房东确认到账'),
       DATE_ADD(r.create_time, INTERVAL k.k DAY)
FROM hrent_rent r
CROSS JOIN (SELECT 1 AS k UNION ALL SELECT 2 UNION ALL SELECT 3) k
WHERE r.id LIKE 'SEEDR%' AND r.bill_status IN ('PAID', 'MARKED')
ON DUPLICATE KEY UPDATE remark = VALUES(remark);

-- -----------------------------------------------------------------------------
-- 7. 电子合同（12 份：已签署 8 + 待签 4，挂在生效中的租约上）
-- -----------------------------------------------------------------------------
INSERT INTO lease_contract
    (id, contract_no, house_id, landlord_id, tenant_id, start_date, end_date,
     rent_fen, deposit_fen, pay_day, status, renewal_of, lease_id,
     template_version, remark, version, create_by, create_time, update_time)
SELECT CONCAT('SEEDCT', LPAD(n, 3, '0')),
       CONCAT('HT-', DATE_FORMAT(CURDATE(), '%Y%m%d'), '-', LPAD(n, 4, '0')),
       g.house_id, g.create_by, g.tenant_id, g.start_date, g.end_date,
       g.money_fen, g.money_fen * 2, 5,
       IF(n <= 8, 'SIGNED', 'PENDING_TENANT'),
       NULL, g.id, 'v1',
       ELT(1 + ((n - 1) % 3), '标准整租合同（押二付一）', '标准整租合同（押一付三）', '标准整租合同（押一付一）'),
       0, '1', DATE_SUB(NOW(), INTERVAL (n * 10) DAY), NOW()
FROM (SELECT 1 AS n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
      UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8
      UNION ALL SELECT 9 UNION ALL SELECT 10 UNION ALL SELECT 11 UNION ALL SELECT 12) seq
JOIN (SELECT g.*, CAST(SUBSTRING(g.id, 6) AS UNSIGNED) AS gn
      FROM hrent_house_renting g
      WHERE g.id LIKE 'SEEDG%' AND g.status = 0) g
  ON g.gn = ((seq.n - 1) % 10) + 26
ON DUPLICATE KEY UPDATE status = VALUES(status), update_time = NOW();

-- -----------------------------------------------------------------------------
-- 8. 执行结果自检（应输出：看房 12 / 租房 15 / 收藏 20 / 报修 18 / 消息 30 / 合同 12）
-- -----------------------------------------------------------------------------
SELECT '看房申请' AS 对象, COUNT(*) AS 条数 FROM hrent_apply_view WHERE id LIKE 'SEEDXV%'
UNION ALL SELECT '租房申请', COUNT(*) FROM hrent_apply_rent WHERE id LIKE 'SEEDXR%'
UNION ALL SELECT '收藏', COUNT(*) FROM hrent_collection WHERE id LIKE 'SEEDC%'
UNION ALL SELECT '报修单', COUNT(*) FROM repair_order WHERE id LIKE 'SEEDRP%'
UNION ALL SELECT '报修日志', COUNT(*) FROM repair_log WHERE id LIKE 'SEEDRPL%'
UNION ALL SELECT '站内消息', COUNT(*) FROM sys_message WHERE id LIKE 'SEEDM%'
UNION ALL SELECT '电子合同', COUNT(*) FROM lease_contract WHERE id LIKE 'SEEDCT%'
UNION ALL SELECT '账单流水', COUNT(*) FROM bill_log WHERE id LIKE 'SEEDBL%';
