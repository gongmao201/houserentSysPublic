-- =====================================================================
-- V82 · 令牌吊销 DB 兜底列（docs/61 §2.2：吊销不能 100% 依赖 Redis）
-- 语义：token_revoked_at = 该用户「全部令牌作废」的时刻；
--       任何签发时间(iat) <= 该时刻的令牌一律拒绝，Redis 键只当加速缓存。
-- 停 Redis 后吊销仍生效的验收依赖本列（配合 TokenBlacklistService 改造）。
-- =====================================================================

SET NAMES utf8mb4;

ALTER TABLE sys_user
    ADD COLUMN token_revoked_at DATETIME DEFAULT NULL COMMENT '全量令牌吊销时刻；iat 早于此时间的令牌一律拒绝' AFTER login_time;
