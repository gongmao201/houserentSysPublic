package com.wt.hrentSystem;

import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.hrent.entity.HouseResource;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.io.Resources;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.MappedStatement;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

import java.io.InputStream;

import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 只解析 mapper XML，不连数据库。
 *
 * 目的：&lt;include refid&gt; 写错、动态标签不配对这类问题只在启动或首次调用时暴露，
 * 单元测试阶段先把 XML 解析一遍，避免改 SQL 片段后才在运行期炸。
 */
public class MapperXmlParseTest {

    @Test
    public void parseChangedMappers() throws Exception {
        Configuration configuration = new Configuration();
        String[] mappers = {
                "mapper/hrent/HouseResourceDao.xml",
                "mapper/api/V2Mapper.xml"
        };
        for (String mapper : mappers) {
            try (InputStream in = Resources.getResourceAsStream(mapper)) {
                new XMLMapperBuilder(in, configuration, mapper, configuration.getSqlFragments()).parse();
            }
        }
        assertTrue(configuration.hasStatement(
                "com.wt.hrentSystem.hrent.dao.HouseResourceDao.findCollectionHouseCount"),
                "收藏总数语句未注册");
        assertTrue(configuration.hasStatement(
                "com.wt.hrentSystem.hrent.dao.HouseResourceDao.findCollectionHousePage"),
                "收藏列表语句未注册");
        assertTrue(configuration.hasStatement(
                "com.wt.hrentSystem.api.dao.V2Mapper.findHotHouses"),
                "热度榜语句未注册");

        // 动态 SQL 实拼：确认列表与总数共用同一段条件，且分页参数仍在
        HouseResource param = new HouseResource();
        User user = new User();
        user.setId("u-1");
        param.setCurrentUser(user);
        param.setPage(new Page<>(2, 12));

        String pageSql = normalize(configuration
                .getMappedStatement("com.wt.hrentSystem.hrent.dao.HouseResourceDao.findCollectionHousePage")
                .getBoundSql(param).getSql());
        String countSql = normalize(configuration
                .getMappedStatement("com.wt.hrentSystem.hrent.dao.HouseResourceDao.findCollectionHouseCount")
                .getBoundSql(param).getSql());

        assertTrue(pageSql.contains("b.user_id = ?"), "收藏列表缺少本人过滤：" + pageSql);
        assertTrue(pageSql.contains("limit ?, ?"), "收藏列表缺少分页：" + pageSql);
        assertTrue(countSql.contains("b.user_id = ?"), "收藏总数缺少本人过滤：" + countSql);
        assertTrue(!countSql.contains("limit"), "总数不应带分页：" + countSql);
    }

    private String normalize(String sql) {
        return sql == null ? "" : sql.replaceAll("\\s+", " ").toLowerCase();
    }
}
