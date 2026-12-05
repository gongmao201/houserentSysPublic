package com.wt.hrentSystem.common.dao;

/**
 * [P1-01] 分页 DAO 扩展。
 *
 * 背景：存量的 BaseService.findPage 只做了 `page.setList(dao.findList(entity))`，
 * 既没有 SQL 层的 limit，也没有 setCount，导致 pageNo/pageSize 形同虚设、count 恒为 0。
 * 这里把「统计总数」补成一个显式方法，由各 mapper 提供与原 findList 同条件的 count 语句，
 * BaseService 一次调用即可拿到真实总数。
 *
 * 单列出来而非常直接加进 BaseDao：v2 的 ReviewDao / RepairOrderDao 也继承 BaseDao，
 * 不应被迫感知分页契约。
 */
public interface PagedDao<T> extends BaseDao<T> {

    /** 与 findList 同筛选条件的总数（不含分页） */
    int findCount(T entity);
}
