package com.wt.hrentSystem.common.entity;

import com.wt.hrentSystem.common.util.CookieUtils;
import com.wt.hrentSystem.common.util.YmlUtil;
import org.apache.commons.lang.StringUtils;

import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.util.ArrayList;
import java.util.List;

public class Page<T> {
    //当前页
    private int pageNo;
    //页面大小
    private int pageSize;
    //数据量
    private int count;
    //数据
    private List<T> list;
    //排序
    private String orderBy;

    public Page(){
        this.pageNo = 1;
        YmlUtil.loadYml("application.yml");
        this.pageSize = Integer.valueOf(String.valueOf(YmlUtil.getValue("pageSize")));
        this.list  = new ArrayList<>();
        this.orderBy = "";
    }

    public Page(Integer pageNo,Integer pageSize){
        this.pageNo = pageNo;
        this.pageSize = pageSize;
        this.list  = new ArrayList<>();
        this.orderBy = "";
    }

    public Page(HttpServletRequest request, HttpServletResponse response){
        this(request,response,-2);
    }

    public Page(HttpServletRequest request, HttpServletResponse response, int defaultPageSize){
        this.pageNo = 1;
        YmlUtil.loadYml("application.yml");
        this.pageSize = Integer.valueOf(String.valueOf(YmlUtil.getValue("pageSize")));
        this.list = new ArrayList<>();
        this.orderBy = "";
        String no = request.getParameter("pageNo");
        if(StringUtils.isNumeric(no)){
            CookieUtils.setCookie(response,"pageNo",no);
            this.setPageNo(Integer.parseInt(no));
        }else if(request.getParameter("repage")!=null){
            no =CookieUtils.getCookie(request,"pageNo");
            if(StringUtils.isNumeric(no)){
                this.setPageNo(Integer.valueOf(no));
            }
        }

        String size = request.getParameter("pageSize");
        if(StringUtils.isNumeric(size)){
            CookieUtils.setCookie(response,"pageSize",size);
            this.setPageSize(Integer.parseInt(size));
        }else if(request.getParameter("repage")!=null){
            size =CookieUtils.getCookie(request,"pageSize");
            if(StringUtils.isNumeric(size)){
                this.setPageSize(Integer.parseInt(size));
            }
        }else if(defaultPageSize!=-2){
            this.pageSize=defaultPageSize;
        }
        String orderBy = request.getParameter("orderBy");
        if(StringUtils.isNotBlank(orderBy)){
            this.setOrderBy(orderBy);
        }
    }

    public int getPageNo() {
        return pageNo;
    }

    public void setPageNo(int pageNo) {
        this.pageNo = pageNo;
    }

    public int getPageSize() {
        return pageSize;
    }

    /**
     * [P1-01] pageSize 上限 500：原值完全由请求体传入，
     * 一个 pageSize=100000 的请求就能把整表拉进内存。
     */
    public void setPageSize(int pageSize) {
        if (pageSize <= 0) {
            this.pageSize = 10;
        } else {
            this.pageSize = Math.min(pageSize, 500);
        }
    }

    /** [P1-01] SQL 层分页偏移量，供 mapper 的 limit #{page.start}, #{page.pageSize} 使用 */
    public int getStart() {
        int no = pageNo <= 0 ? 1 : pageNo;
        return (no - 1) * pageSize;
    }

    public int getCount() {
        return count;
    }

    public void setCount(int count) {
        this.count = count;
    }

    public List<T> getList() {
        return list;
    }

    public void setList(List<T> list) {
        this.list = list;
    }

    public String getOrderBy() {
        return orderBy;
    }

    /**
     * [P0-03] orderBy 会被 mapper 以 ${page.orderBy} 直接拼进 order by，
     * 因此在入口处做白名单校验：只允许「单列名 + 可选 asc/desc」，且列名必须是
     * 字母数字下划线；不符合时静默丢弃（回落到 mapper 的默认排序），不抛异常打断列表。
     */
    public void setOrderBy(String orderBy) {
        this.orderBy = safeOrderBy(orderBy);
    }

    private static final java.util.regex.Pattern ORDER_BY_PATTERN =
            java.util.regex.Pattern.compile("^[A-Za-z_][A-Za-z0-9_]{0,31}(\\s+(?i:asc|desc))?$");

    static String safeOrderBy(String orderBy) {
        if (orderBy == null) {
            return "";
        }
        String value = orderBy.trim();
        return ORDER_BY_PATTERN.matcher(value).matches() ? value : "";
    }
}
