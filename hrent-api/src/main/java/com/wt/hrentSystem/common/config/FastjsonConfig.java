package com.wt.hrentSystem.common.config;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.parser.ParserConfig;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import javax.annotation.PostConstruct;

/**
 * fastjson 安全基线（docs/46 P0-4）。
 *
 * 风险：1.2.71 及更早版本存在多条 autoType 反序列化利用链；本项目只用 JSON.parseObject
 * 解析 token payload 与微信返回，但仍必须关闭 autoType，避免将来有人调用 parseObject(str, Class)。
 *
 * 措施：
 *   1. 依赖升到 1.2.83（修复已知利用链）；
 *   2. 全局 safeMode=true —— 所有 @type 一律拒绝，且不再依赖 denyList 维护；
 *   3. autoTypeSupport=false 作为二次显式声明。
 * 新代码统一用 Jackson（Spring MVC 默认），不要再引入 fastjson 做请求体绑定。
 */
@Component
public class FastjsonConfig {

    private static final Logger log = LoggerFactory.getLogger(FastjsonConfig.class);

    @PostConstruct
    public void harden() {
        ParserConfig global = ParserConfig.getGlobalInstance();
        global.setSafeMode(true);
        global.setAutoTypeSupport(false);
        log.info("fastjson {} 已开启 safeMode：autoType 全部拒绝", JSON.VERSION);
    }
}
