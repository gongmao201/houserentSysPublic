package com.wt.hrentSystem.hrent.entity;

/**
 * [CONC-01] 房源出租状态快照（只含锁所需字段，不扩展 HouseResource 实体）。
 */
public class HouseRentLockDto {

    private String id;
    private Integer state;
    private Integer version;

    public String getId() {
        return id;
    }

    public void setId(String id) {
        this.id = id;
    }

    public Integer getState() {
        return state;
    }

    public void setState(Integer state) {
        this.state = state;
    }

    public Integer getVersion() {
        return version;
    }

    public void setVersion(Integer version) {
        this.version = version;
    }
}
