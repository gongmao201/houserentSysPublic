-- [P1-08] 首次登录强制改密标记
-- 说明：V11 把空库的 admin 口令重置为 123456，种子数据也统一 123456。
-- 这里只给「仍是默认口令」的账号打标记，已经改过密码的账号不受影响。
ALTER TABLE sys_user
    ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1=首次登录需改密';

UPDATE sys_user
SET must_change_password = 1
WHERE password = 'e10adc3949ba59abbe56e057f20f883e'   -- MD5('123456')
   OR password = '00000000000000000000000000000000';   -- V1 的占位口令
