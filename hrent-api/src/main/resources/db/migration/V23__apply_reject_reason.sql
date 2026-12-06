-- [UI-08] 拒绝原因（跨线契约字段名 rejectReason，列名 reject_reason）
-- 字符串 1-100 字，拒绝时必填；历史数据为 NULL 不报错。
-- 回滚：ALTER TABLE hrent_apply_view DROP COLUMN reject_reason;
--       ALTER TABLE hrent_apply_rent DROP COLUMN reject_reason;
ALTER TABLE hrent_apply_view
    ADD COLUMN reject_reason VARCHAR(200) NULL;

ALTER TABLE hrent_apply_rent
    ADD COLUMN reject_reason VARCHAR(200) NULL;
