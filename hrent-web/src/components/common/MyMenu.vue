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
      { url: '/aiWorkbench', name: 'AI 工作台' }
    ]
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
      return list;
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
