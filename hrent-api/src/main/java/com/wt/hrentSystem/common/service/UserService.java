package com.wt.hrentSystem.common.service;


import cn.hutool.core.date.DateTime;
import cn.hutool.core.date.DateUtil;
import com.wt.hrentSystem.api.dao.StatsMapper;
import com.wt.hrentSystem.common.config.ResponseCodeCanstants;
import com.wt.hrentSystem.common.dao.UserDao;
import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.entity.ResponseResult;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.util.PasswordUtils;
import com.wt.hrentSystem.common.util.UserUtils;
import com.wt.hrentSystem.hrent.config.PicType;
import com.wt.hrentSystem.hrent.dao.ApplyRentDao;
import com.wt.hrentSystem.hrent.dao.HouseRentingDao;
import com.wt.hrentSystem.hrent.entity.HouseResource;
import com.wt.hrentSystem.hrent.entity.Pic;
import com.wt.hrentSystem.hrent.service.HouseResourceService;
import com.wt.hrentSystem.hrent.service.PicService;
import org.apache.commons.lang.StringUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import java.io.UnsupportedEncodingException;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * (SysUser)表服务实现类
 *
 * @author makejava
 * @since 2021-08-19 10:52:38
 */
@Service("UserService")
public class UserService extends BaseService<UserDao, User>{
    @Resource
    private UserDao userDao;

    @Resource
    private PicService picService;

    @Autowired
    private UserUtils userUtils;

    @Autowired
    private HouseResourceService houseResourceService;

    @Autowired
    private ApplyRentDao applyRentDao;

    @Resource
    private StatsMapper statsMapper;


    /**
     * 获取登录用户的信息
     *
     * @param id 主键
     * @return 实例对象
     */

    public User get(String id) {
        return super.get(id);
//        //查询该用户的菜单
//        Menu menu = new Menu();
//        menu.setRoleId(user.getRoleId());
//        YmlUtil.loadYml("application.yml");
//        String sysId = String.valueOf(YmlUtil.getValue("sys.id"));
//        menu.setSysId(sysId);
//        List<Menu> list = menuDao.findList(menu);
//        List<Menu> treeData = TreeUtils.getTreeData(list);
//        return new LoginUserData(user,treeData);
    }

    /**
     * 获取登录用户信息
     */
//    public LoginUserData getLoginData(){
//        User user = UserUtils.getUser();
//        //查询该用户的菜单
//        Menu menu = new Menu();
//        menu.setCurrentUser(user);
//        YmlUtil.loadYml("application.yml");
//        String sysId = String.valueOf(YmlUtil.getValue("sys.id"));
//        menu.setSysId(sysId);
//        List<Menu> list = menuDao.findList(menu);
//        List<Menu> treeData = TreeUtils.getTreeData(list);
//        return new LoginUserData(user,treeData);
//    }

    /**
     * 根据实体类查询单条数据
     * @param user
     * @return
     */
    public User getByEntity(User user){
        return super.getByEntity(user);
    }


    /**
     * 查询多条数据
     * @param user 用户实例对象
     * @return 实例对象的集合
     */

    public List<User> findList(User user) {
        return super.findList(user);
    }

    /** [P2-05] 批量按 id 查用户 */
    public List<User> findByIds(List<String> ids) {
        if (ids == null || ids.isEmpty()) {
            return java.util.Collections.emptyList();
        }
        return this.dao.findByIds(ids);
    }

    public Page<User> findPage(Page page, User user){
        return super.findPage(page, user);
    }

    /**
     * 删除数据
     * @param user
     */

    public void delete(User user) {
        // [P0-09] id 为空时 mapper 会退化成 del_flag=1 全表更新，这里先拦住
        if (user == null || StringUtils.isBlank(user.getId())) {
            throw new IllegalArgumentException("删除用户必须指定 id");
        }
        super.delete(user);
    }

    /** 当前操作人是否管理员（存量 sys_user.role=2 口径） */
    private boolean isAdminOperator(User user) {
        return user != null && user.getCurrentUser() != null
                && user.getCurrentUser().getRole() != null
                && user.getCurrentUser().getRole() == 2;
    }

    /**
     * 更新或者增加用户
     * @param user
     */

    @Transactional(rollbackFor = Exception.class)
    public void save(User user){
        // [P0-02] 服务层兜底：非管理员调用一律剥离角色字段，防止绕过 Controller 直接提权
        if (!isAdminOperator(user)) {
            if (StringUtils.isBlank(user.getId())) {
                throw new IllegalArgumentException("非管理员不得新增用户");
            }
            user.setRole(null);
            user.setRoleStr(null);
        }
        String password = user.getPassword();
        //对用户密码进行加密处理（新写入统一 BCrypt，存量 MD5 由登录时静默升级）
        String s = null;
        if(StringUtils.isNotBlank(password)){
            s = PasswordUtils.encodeBcrypt(password);
            user.setPwdAlgo(PasswordUtils.ALGO_BCRYPT);
        }
        //判断是否有头像,如果有则新增一条头像数据
        if(StringUtils.isNotBlank(user.getHeadUrl())){
            Pic pic = new Pic();
            pic.setCurrentUser(user.getCurrentUser());
            pic.setType(PicType.User);
            pic.setUrl(user.getHeadUrl());
            pic.preInsert();
            picService.insert(pic);
            user.setPId(pic.getId());
        }
        user.setPassword(s);
        super.save(user);
    }


    /**
     * 通过openid查询用户
     */
    public User findUserByOpenid(String openId){
        return this.dao.findUserByOpenid(openId);
    }

    //注册用户
    @Transactional
    public void register(User user) {
        String password = user.getPassword();
        //注册密码统一 BCrypt（老用户仍是 MD5，由登录双哈希兼容）
        String s = null;
        if(StringUtils.isNotBlank(password)){
            s = PasswordUtils.encodeBcrypt(password);
            user.setPwdAlgo(PasswordUtils.ALGO_BCRYPT);
        }
        user.setPassword(s);
        user.setRole(1);
        user.setRoleStr("房东");
        user.setCurrentUser(this.dao.get("1"));
        super.save(user);
    }

    /**
     * [PERF-03] 首页统计：原来 12 区县 + 6 价格档 + 6 面积档 + 12 个月共 36 条 COUNT，
     * 改为 3 条房源 GROUP BY + 1 条月度 GROUP BY，共 4 条 SQL。
     * 输出 JSON 的字段名、层级、顺序与旧实现保持一致，旧实现只把非 0 档位放进列表。
     */
    public ResponseResult getDataCount(User user) {
        String createBy = (user != null && user.getRole() != null && user.getRole() == 1)
                ? user.getId() : null;

        //地址数据
        String[] addList = new String[]{"武侯区","高新区","锦江区","金牛区","成华区","龙泉驿区","新都区","郫都区","温江区","双流区","青白江区","天府新区"};
        Map<String, Integer> countyCount = toCountMap(statsMapper.countHouseByCounty(createBy));
        List addResultList = new ArrayList();
        for (String s : addList) {
            Integer scaleCount = countyCount.get(s);
            if (scaleCount != null && scaleCount != 0) {
                Map tempMap = new HashMap();
                tempMap.put("value", scaleCount);
                tempMap.put("name", s);
                addResultList.add(tempMap);
            }
        }

        //价格占比数据
        Integer[] minPrice = new Integer[]{0,1001,2001,3001,4001,5001};
        Integer[] maxPrice = new Integer[]{1000,2000,3000,4000,5000,10000};
        Map<String, Integer> priceCount = toCountMap(statsMapper.countHouseByPrice(createBy));
        List priceResultList = new ArrayList();
        for (int i = 0;i<minPrice.length;i++){
            String name = minPrice[i] + "-" + maxPrice[i];
            Integer scaleCount = priceCount.get(name);
            if (scaleCount != null && scaleCount != 0) {
                Map priceMap = new HashMap();
                priceMap.put("value", scaleCount);
                priceMap.put("name", name);
                priceResultList.add(priceMap);
            }
        }

        //面积占比数据
        Integer[] minArea = new Integer[]{0,31,51,71,91,101};
        Integer[] maxArea = new Integer[]{30,50,70,90,100,150};
        Map<String, Integer> areaCount = toCountMap(statsMapper.countHouseByArea(createBy));
        List areaResultList = new ArrayList();
        for (int i = 0;i<minArea.length;i++){
            String name = minArea[i] + "-" + maxArea[i];
            Integer scaleCount = areaCount.get(name);
            if (scaleCount != null && scaleCount != 0) {
                Map areaMap = new HashMap();
                areaMap.put("value", scaleCount);
                areaMap.put("name", name);
                areaResultList.add(areaMap);
            }
        }

        //过去一年交易量：月份列表的生成逻辑与原实现完全一致（ oldest -> current ）
        Calendar calendar = Calendar.getInstance();
        calendar.set(Calendar.DAY_OF_MONTH, 1);
        List<String> list = new ArrayList<>();
        Calendar cal = Calendar.getInstance();
        int month = cal.get(Calendar.MONTH) + 1;
        int year = cal.get(Calendar.YEAR);
        for (int i = 12; i > 0; i--) {
            if (month < 1) {
                year -= 1;
                month = 12;
            }
            String m = month < 10 ? "0" + month : String.valueOf(month);
            list.add(year + "-" + m);
            month--;
        }
        Collections.reverse(list);

        List<String> list1 = new ArrayList<>(list);
        List<Integer> list2 = new ArrayList<>();
        DateTime from = DateUtil.parse(list.get(0) + "-01 00:00:00");
        DateTime lastMonth = DateUtil.parse(list.get(list.size() - 1) + "-01 00:00:00");
        DateTime to = DateUtil.endOfMonth(lastMonth);
        Map<String, Integer> monthCount = toCountMap(statsMapper.countApplyRentByMonth(from, to));
        for (String monthKey : list) {
            Integer count = monthCount.get(monthKey);
            list2.add(count == null ? 0 : count);
        }

        Map resultMap = new LinkedHashMap();
        resultMap.put("addResultList",addResultList);
        resultMap.put("priceResultList",priceResultList);
        resultMap.put("areaResultList",areaResultList);
        resultMap.put("houseRentMonthList",list1);
        resultMap.put("houseRentMonthCountList",list2);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,resultMap,"成功");
    }

    /** GROUP BY 结果是 name/total 两列，统一转成 name -> int，兼容 MySQL 返回 Long/BigInteger */
    private Map<String, Integer> toCountMap(List<Map<String, Object>> rows) {
        Map<String, Integer> map = new HashMap<>();
        if (rows == null) {
            return map;
        }
        for (Map<String, Object> row : rows) {
            Object name = row.get("name");
            Object total = row.get("total");
            if (name != null && total instanceof Number) {
                map.put(String.valueOf(name), ((Number) total).intValue());
            }
        }
        return map;
    }
}
