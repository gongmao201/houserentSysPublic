-- [CHAT-MVP] 演示数据一键清理（house_rent_chat）
-- 用法：mysql -uroot -p house_rent_chat < docs/changes/chat-demo-cleanup.sql
-- 只删本线演示数据；不动其他线/真实用户。段落可按需注释掉。

-- 1) 聊天消息 + 会话（演示会话与全部消息，含系统通知）
DELETE FROM hrent_chat_message WHERE conversation_id IN (
    SELECT id FROM hrent_conversation WHERE house_id = 'H-CHAT-DEMO-1'
);
DELETE FROM hrent_conversation WHERE house_id = 'H-CHAT-DEMO-1';

-- 2) 演示业务关系行（bob 的看房申请）
DELETE FROM hrent_apply_view WHERE id = 'AV-CHAT-DEMO-1';

-- 3) 演示房源
DELETE FROM hrent_house_resource WHERE id = 'H-CHAT-DEMO-1';

-- 4) 演示账号（alice/bob/carol/dave；如需保留账号可注释本段）
DELETE FROM sys_user WHERE login_name IN ('alice', 'bob', 'carol', 'dave');

SELECT 'chat demo data cleaned' AS result;
