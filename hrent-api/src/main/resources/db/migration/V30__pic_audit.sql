-- [CMP-02] 图片内容安全审核记录
-- 设计要点：
--   1) 以落盘文件名（不含目录）为唯一键：hrent_pic.url 可能是 /images/xxx.jpg，
--      也可能是存量口径 /xxx.jpg，按文件名匹配最稳。
--   2) 上传成功即写 PENDING（fail-open），微信回调后更新 PASS/REVIEW/REJECT。
--   3) trace_id 由 mediaCheckAsync 返回，回调按它反查；需建索引。
--   4) retry_count 供定时补偿使用，超过上限不再自动提交（保留 PENDING，人工可查）。
CREATE TABLE IF NOT EXISTS pic_audit (
    id          VARCHAR(32)  NOT NULL COMMENT '主键',
    file_name   VARCHAR(200) NOT NULL COMMENT '落盘文件名（不含目录）',
    pic_url     VARCHAR(500) DEFAULT NULL COMMENT '上传接口返回的访问路径',
    scene       INT          NOT NULL DEFAULT 2 COMMENT '微信内容安全场景 1资料 2评论 3论坛 4社交日志',
    ref_id      VARCHAR(64)  DEFAULT NULL COMMENT '业务关联 id（房源/用户/账单）',
    status      VARCHAR(16)  NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING/PASS/REVIEW/REJECT/ERROR',
    suggest     VARCHAR(16)  DEFAULT NULL COMMENT '微信 suggest：pass/review/risky',
    label       INT          DEFAULT NULL COMMENT '微信违规标签',
    errcode     INT          DEFAULT NULL COMMENT '最近一次微信返回码',
    trace_id    VARCHAR(128) DEFAULT NULL COMMENT 'mediaCheckAsync 任务 id',
    retry_count INT          NOT NULL DEFAULT 0 COMMENT '提交重试次数',
    create_time DATETIME     DEFAULT NULL,
    update_time DATETIME     DEFAULT NULL,
    del_flag    INT          NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    UNIQUE KEY uk_pic_audit_file (file_name),
    KEY idx_pic_audit_status (status),
    KEY idx_pic_audit_trace (trace_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '图片内容安全审核';
