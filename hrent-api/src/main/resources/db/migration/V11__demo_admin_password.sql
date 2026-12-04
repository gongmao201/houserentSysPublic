-- V11：空库开箱可登录
--
-- 背景：V1 的 admin 口令是 32 个 0 的占位值，空库启动后永远登录不上
--       （接口返回「用户名或者密码失败」，排查者容易误判成后端连不上）。
-- 本迁移只在该值仍是占位值时，把演示口令重置为 123456 的 MD5；已经改过口令的库
-- （包括现网、同事本机）不满足 WHERE 条件，不会被动到。
--
-- 安全提示：这是演示口令，对外部署前必须改掉，见 PUBLISH_NOTES.md 第三节。
UPDATE sys_user
SET password    = 'e10adc3949ba59abbe56e057f20f883e',
    pwd_algo    = 'md5',
    update_time = NOW()
WHERE login_name = 'admin'
  AND password = '00000000000000000000000000000000';