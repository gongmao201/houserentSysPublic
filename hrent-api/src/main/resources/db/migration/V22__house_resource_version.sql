-- [CONC-01] 一房两租：hrent_house_resource 乐观锁版本列
-- 用途：tryMarkRented 以 version 作 CAS，防止并发把同一房源置为已租。
-- 回滚：ALTER TABLE hrent_house_resource DROP COLUMN version;
ALTER TABLE hrent_house_resource
    ADD COLUMN version INT NOT NULL DEFAULT 0;
