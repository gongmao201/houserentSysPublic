<template>
  <div class="myMenu">
    <el-menu
      class="sidebar-el-menu"
      :default-active="$route.path"
      :collapse="collapse"
      background-color="var(--bg-card)"
      text-color="var(--text-secondary)"
      active-text-color="var(--brand-primary)"
      unique-opened
      :router="true"
      :collapse-transition="false"
    >
      <template v-for="item in menuList">
        <template v-if="item.children && item.children.length > 0">
          <el-submenu :index="indexOf(item)" :key="indexOf(item)">
            <template slot="title">
              <i :class="item.icon"></i><span slot="title">{{ item.name }}</span>
            </template>
            <el-menu-item v-for="child in item.children" :index="child.url" :key="child.url">
              <span slot="title">{{ child.name }}</span>
            </el-menu-item>
          </el-submenu>
        </template>
        <template v-else>
          <el-menu-item :index="item.url" :key="indexOf(item)">
            <i :class="item.icon"></i><span slot="title">{{ item.name }}</span>
          </el-menu-item>
        </template>
      </template>
    </el-menu>
  </div>
</template>

<script>
/**
 * 侧边菜单。
 *
 * 数据来源：后端 `menu/getLoginMenu` 按角色返回 sys_menu（树形，字段 children）。
 * 但 v2 页面（租约/评分/报修/账单/AI 推荐）在存量库里没有对应的 sys_menu 记录，
 * 后端与数据库都不允许改动，所以这里做「服务端菜单 + 本地补充菜单」合并：
 *   - 服务端已有的菜单原样保留（名称、图标、顺序都不动）；
 *   - 本地只补缺失的 url，按 url 去重，不会出现重复项；
 *   - 本地补充项受角色限制（0=租客，1=房东，2=超管）。
 */
const LOCAL_MENUS = [
  {
    url: '/house',
    name: '房源管理',
    icon: 'el-icon-house',
    roles: [1, 2],
    children: [
      { url: '/houseManage', name: '房源列表' },
      { url: '/houseRenting', name: '在租列表' },
      { url: '/rentRecord', name: '租金记录' }
    ]
  },
  {
    url: '/v2',
    name: '新功能 v2',
    icon: 'el-icon-s-operation',
    roles: [0, 1, 2],
    children: [
      { url: '/leaseManage', name: '租约管理' },
      { url: '/ratingManage', name: '评分管理' },
      { url: '/repairManage', name: '报修工单' },
      { url: '/billManage', name: '账单管理' },
      { url: '/fundManage', name: '押金与支付' },
      { url: '/aiRecommend', name: 'AI 推荐' },
      { url: '/aiSettings', name: 'AI 配置中心' }
    ]
  }
];

/**
 * 任务视角的导航分组（侧边栏的唯一组织方式）。
 *
 * 原来的菜单是「按技术模块」堆的（房源管理 / 申请管理 / 新功能 v2），
 * 用户看不出自己该去哪里。新结构按「要做什么」分组：
 *   工作台 → 找房租房 → 房源与租约 → 账单与资金 → 工单与评价 → 数据与系统。
 * 服务端返回的菜单项按 url 归入对应分组，服务端没有的（v2 页面）由本地补齐，
 * 分组里没匹配到的统一放到「更多」，保证不丢任何入口。
 */
const TASK_GROUPS = [
  {
    key: 'work',
    name: '工作台',
    icon: 'el-icon-s-home',
    roles: [0, 1, 2],
    standalone: true,
    items: [{ url: '/workbench', name: '我的工作台' }, { url: '/messageCenter', name: '消息中心' }]
  },
  {
    key: 'rent',
    name: '找房租房',
    icon: 'el-icon-search',
    roles: [0, 1, 2],
    items: [
      { url: '/houseManage', name: '房源列表' },
      { url: '/hotRank', name: '房源热度榜' },
      { url: '/aiRecommend', name: '智能推荐找房' },
      { url: '/collection', name: '我的收藏' },
      { url: '/lookHouseApply', name: '我的看房申请' },
      { url: '/rentHouseApply', name: '我的租房申请' }
    ]
  },
  {
    key: 'asset',
    name: '房源与租约',
    icon: 'el-icon-house',
    roles: [0, 1, 2],
    items: [
      { url: '/houseRenting', name: '在租列表' },
      { url: '/rentRecord', name: '租金记录' },
      { url: '/leaseManage', name: '租约管理' }
    ]
  },
  {
    key: 'money',
    name: '账单与资金',
    icon: 'el-icon-wallet',
    roles: [0, 1, 2],
    items: [
      { url: '/billManage', name: '账单管理' },
      { url: '/fundManage', name: '押金与支付' }
    ]
  },
  {
    key: 'service',
    name: '工单与评价',
    icon: 'el-icon-s-tools',
    roles: [0, 1, 2],
    items: [
      { url: '/repairManage', name: '报修工单' },
      { url: '/ratingManage', name: '评分管理' }
    ]
  },
  {
    key: 'content',
    name: '内容审核',
    icon: 'el-icon-s-comment',
    roles: [2],
    items: [
      { url: '/v2/chat-moderation', name: '聊天纠纷审核', roles: [2] }
    ]
  },
  {
    key: 'system',
    name: '数据与系统',
    icon: 'el-icon-setting',
    roles: [0, 1, 2],
    items: [
      { url: '/showData', name: '数据洞察' },
      { url: '/aiSettings', name: 'AI 配置中心', roles: [2] }
    ]
  },
  {
    key: 'more',
    name: '更多',
    icon: 'el-icon-more',
    roles: [0, 1, 2],
    items: []
  }
];

/**后端没有返回菜单（空库 / 接口异常）时的兜底，与 V1 基线菜单一致 */
const FALLBACK_MENUS = [
  { sort: 1, url: '/showData', name: '数据展示', icon: 'el-icon-monitor' },
  {
    sort: 2,
    url: '/house',
    name: '房源管理',
    icon: 'el-icon-house',
    children: [
      { url: '/houseManage', name: '房源列表' },
      { url: '/houseRenting', name: '在租列表' },
      { url: '/rentRecord', name: '租金记录' }
    ]
  },
  {
    sort: 3,
    url: '/apply',
    name: '申请管理',
    icon: 'el-icon-message',
    children: [
      { url: '/lookHouseApply', name: '看房申请' },
      { url: '/rentHouseApply', name: '租房申请' }
    ]
  }
];

export default {
  name: 'MyMenu',
  props: {
    /** 1024 及以下由 Init 传入 true，侧栏收成 64px 图标栏 */
    collapse: {
      type: Boolean,
      default: false
    }
  },
  data() {
    return {
      role: null,
      menuList: []
    };
  },
  methods: {
    indexOf(item) {
      return String((item && (item.url || item.id || item.sort)) || '');
    },
    /**从登录信息读角色：0 租客 / 1 房东 / 2 超管 */
    readRole() {
      try {
        const user = JSON.parse(localStorage.getItem('loginData') || '{}');
        if (user && user.id !== undefined && user.role !== undefined && user.role !== null) {
          return Number(user.role);
        }
      } catch (e) {
        // 本地缓存损坏按“未知角色”处理，下面会重新拉一次登录信息
      }
      return null;
    },
    loadMenu() {
      if (this.readRole() === null) {
        // 首次进入/缓存被清时先取登录信息再取菜单，否则本地补充菜单无法按角色过滤
        this.$network.getLoginData().then(function (res) {
          const user = res && res.data && res.data.data;
          if (user) {
            localStorage.setItem('loginData', JSON.stringify(user));
          }
          this.fetchMenu();
        }.bind(this)).catch(function () {
          this.fetchMenu();
        }.bind(this));
        return;
      }
      this.fetchMenu();
    },
    fetchMenu() {
      this.role = this.readRole();
      this.$network.getLoginMenu().then(function (res) {
        const server = (res && res.data && res.data.data) || [];
        this.menuList = this.mergeMenus(server);
      }.bind(this)).catch(function (err) {
        console.log(err);
        this.menuList = this.mergeMenus([]);
      }.bind(this));
    },
    mergeMenus(server) {
      const role = this.role;
      const list = (server || []).map(function (item) {
        const copy = Object.assign({}, item);
        copy.children = Array.isArray(item.children) ? item.children.slice() : [];
        return copy;
      });
      if (!list.length) {
        FALLBACK_MENUS.forEach(function (item) {
          list.push(Object.assign({}, item, {
            children: (item.children || []).map(function (c) { return Object.assign({}, c); })
          }));
        });
      }
      LOCAL_MENUS.forEach(function (group, gi) {
        if (role === null || group.roles.indexOf(role) < 0) {
          return;
        }
        const existed = list.filter(function (item) { return item.url === group.url; })[0];
        if (existed) {
          const children = Array.isArray(existed.children) ? existed.children : [];
          existed.children = children;
          group.children.forEach(function (child) {
            const hit = children.filter(function (c) { return c && c.url === child.url; })[0];
            if (!hit) {
              children.push(Object.assign({}, child));
            }
          });
          return;
        }
        list.push({
          url: group.url,
          name: group.name,
          icon: group.icon,
          sort: 90 + gi,
          children: group.children.map(function (c) { return Object.assign({}, c); })
        });
      });
      return this.groupByTask(list);
    },
    /**
     * 把扁平的菜单项按「用户任务」重新分组。
     * 入口不丢：服务端与本地补充的所有 url 都会落到某个分组；
     * 只有 TASK_GROUPS 里没覆盖到的才进「更多」。
     */
    groupByTask(list) {
      const role = this.role;
      const groups = TASK_GROUPS.filter(function (g) {
        return role === null || g.roles.indexOf(role) >= 0;
      }).map(function (g) {
        return {
          key: g.key,
          url: '/group/' + g.key,
          name: g.name,
          icon: g.icon,
          sort: TASK_GROUPS.indexOf(g),
          standalone: !!g.standalone,
          items: g.items.map(function (it) { return Object.assign({}, it); }),
          children: []
        };
      });
      const more = groups.filter(function (g) { return g.key === 'more'; })[0];
      const used = {};

      // 1) 先铺本地定义的任务项（保证 v2 页面一定出现在导航里）
      groups.forEach(function (g) {
        if (g.key === 'more') { return; }
        g.items.forEach(function (it) {
          if (it.roles && role !== null && it.roles.indexOf(role) < 0) { return; }
          if (used[it.url]) { return; }
          used[it.url] = true;
          g.children.push({ url: it.url, name: it.name });
        });
      });

      // 2) 再把服务端 / 本地补充但未覆盖的 url 归入匹配分组，其余进「更多」
      const self = this;
      list.forEach(function (item) {
        const children = item.children && item.children.length ? item.children : [item];
        children.forEach(function (child) {
          if (!child || !child.url || used[child.url]) { return; }
          const target = self.findGroup(groups, more, child.url);
          if (target === more) {
            more.children.push({ url: child.url, name: child.name });
          } else {
            target.children.push({ url: child.url, name: child.name });
          }
          used[child.url] = true;
        });
      });

      // 3) 「更多」为空就不展示；单页分组（如工作台）不套子菜单
      return groups
        .filter(function (g) { return g.key !== 'more' || g.children.length > 0; })
        .filter(function (g) { return g.children.length > 0; })
        .map(function (g) {
          if (g.children.length === 1) {
            // 单项分组直接给一个可点的菜单项，避免多一次无意义的展开
            return {
              url: g.children[0].url,
              name: g.children[0].name,
              icon: g.icon,
              sort: g.sort
            };
          }
          return {
            url: g.url,
            name: g.name,
            icon: g.icon,
            sort: g.sort,
            children: g.children
          };
        });
    },
    /**按 url 找归属分组：先按分组自身 items 的 url 匹配，再按关键词兜底 */
    findGroup(groups, more, url) {
      for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
        if (g.key === 'more') { continue; }
        for (let j = 0; j < g.items.length; j++) {
          if (g.items[j].url === url) {
            return g;
          }
        }
      }
      const rules = [
        { key: 'rent', words: ['houseManage', 'lookHouseApply', 'rentHouseApply', 'aiRecommend'] },
        { key: 'asset', words: ['houseRenting', 'rentRecord', 'leaseManage'] },
        { key: 'money', words: ['billManage', 'fundManage', 'deposit'] },
        { key: 'service', words: ['repairManage', 'ratingManage'] },
        { key: 'system', words: ['showData', 'aiSettings', 'aiWorkbench', 'userManage', 'menuManage', 'dictManage', 'picManage'] }
      ];
      for (let i = 0; i < rules.length; i++) {
        for (let j = 0; j < rules[i].words.length; j++) {
          if (url.indexOf(rules[i].words[j]) >= 0) {
            const hit = groups.filter(function (g) { return g.key === rules[i].key; })[0];
            if (hit) { return hit; }
          }
        }
      }
      return more;
    }
  },
  mounted() {
    this.loadMenu();
  }
};
</script>

<style scoped>
.myMenu {
  height: 100%;
  background-color: var(--bg-card);
}

.sidebar-el-menu {
  width: var(--sidebar-width);
}

.sidebar-el-menu.el-menu--collapse {
  width: var(--sidebar-collapsed-width);
}

ul {
  height: 100%;
}

.sidebar-el-menu:not(.el-menu--collapse) {
  width: var(--sidebar-width);
}

.sidebar > ul {
  height: 100%;
}

.el-submenu .el-menu-item {
  height: 48px;
  line-height: 48px;
  padding: 0;
  min-width: 170px;
  margin-left: 30px;
}

.el-menu {
  border: 0;
}

.el-container {
  height: 100%;
}
</style>
