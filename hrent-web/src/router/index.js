import Vue from 'vue'
import Router from 'vue-router'
import Init from "../view/Init";
// [P2] 首屏拆包：工作台/消息中心/房源管理都引 echarts 或 332KB 全国区划 JSON，
// 原来静态 import 会全部打进登录页 app chunk（实测 831KB）。改为按路由异步加载。
const Workbench = resolve => {
  require.ensure(['../view/Workbench'], () => {
    resolve(require('../view/Workbench'))
  }, 'workbench')
};
const MessageCenter = resolve => {
  require.ensure(['../view/MessageCenter'], () => {
    resolve(require('../view/MessageCenter'))
  }, 'message-center')
};
const HouseManage = resolve => {
  require.ensure(['../view/house/HouseManage'], () => {
    resolve(require('../view/house/HouseManage'))
  }, 'house-manage')
};
const HouseRenting = resolve => {
  require.ensure(['../view/house/HouseRenting'], () => {
    resolve(require('../view/house/HouseRenting'))
  }, 'house-renting')
};
const RentRecord = resolve => {
  require.ensure(['../view/house/RentRecord'], () => {
    resolve(require('../view/house/RentRecord'))
  }, 'rent-record')
};
// 图表页单独分包：ECharts 只在这个异步 chunk 里加载，不进首屏（webpack3 用 require.ensure，无需新增 babel 插件）
const ShowData = resolve => {
  require.ensure(['../view/ShowData'], () => {
    resolve(require('../view/ShowData'))
  })
};
// 评分管理含雷达图（ECharts），同样异步分包，避免图表库进首屏
const RatingManage = resolve => {
  require.ensure(['../view/v2/RatingManage'], () => {
    resolve(require('../view/v2/RatingManage'))
  })
};
// 低频/重表单页面异步分包：首屏只留工作台、房源列表、登录等高频页
const RepairManage = resolve => {
  require.ensure(['../view/v2/RepairManage'], () => {
    resolve(require('../view/v2/RepairManage'))
  }, 'repair')
};
const BillManage = resolve => {
  require.ensure(['../view/v2/BillManage'], () => {
    resolve(require('../view/v2/BillManage'))
  }, 'bill')
};
const AiRecommend = resolve => {
  require.ensure(['../view/v2/AiRecommend'], () => {
    resolve(require('../view/v2/AiRecommend'))
  }, 'ai')
};
const AiSettings = resolve => {
  require.ensure(['../view/v2/AiSettings'], () => {
    resolve(require('../view/v2/AiSettings'))
  }, 'ai-settings')
};
const FundManage = resolve => {
  require.ensure(['../view/v2/FundManage'], () => {
    resolve(require('../view/v2/FundManage'))
  }, 'fund')
};
const LeaseManage = resolve => {
  require.ensure(['../view/v2/LeaseManage'], () => {
    resolve(require('../view/v2/LeaseManage'))
  }, 'lease')
};
const PicManage = resolve => {
  require.ensure(['../view/PicManage'], () => {
    resolve(require('../view/PicManage'))
  }, 'pic')
};
const UserManage = resolve => {
  require.ensure(['../view/UserManage'], () => {
    resolve(require('../view/UserManage'))
  }, 'user')
};
const DictManage = resolve => {
  require.ensure(['../view/house/DictManage'], () => {
    resolve(require('../view/house/DictManage'))
  }, 'dict')
};
const RentHouseApply = resolve => {
  require.ensure(['../view/apply/RentHouseApply'], () => {
    resolve(require('../view/apply/RentHouseApply'))
  }, 'rent-apply')
};
// 我的收藏（用户端）：列表 + 取消收藏
const Collection = resolve => {
  require.ensure(['../view/Collection'], () => {
    resolve(require('../view/Collection'))
  }, 'collection')
};
// 房源热度榜（创新点）：前三名卡片 + 其余表格
const HotRank = resolve => {
  require.ensure(['../view/v2/HotRank'], () => {
    resolve(require('../view/v2/HotRank'))
  }, 'hot-rank')
};
const LookHouseApply = resolve => {
  require.ensure(['../view/apply/LookHouseApply'], () => {
    resolve(require('../view/apply/LookHouseApply'))
  }, 'look-apply')
};
// [ROUND3-A] 聊天纠纷审核：仅管理员，低频页面单独分包
const ChatModeration = resolve => {
  require.ensure(['../view/v2/ChatModeration'], () => {
    resolve(require('../view/v2/ChatModeration'))
  }, 'chat-moderation')
};
import Login from "../view/Login";
import MenuManage from "../view/MenuManage";

import { Message } from 'element-ui';

Vue.use(Router)

const router = new Router({
  routes: [
    {
      path: '/',
      redirect:'/login'
    },
    {
      path:'/login',
      name:'login',
      component:Login
    },
    {
      path: '/init',
      name: 'init',
      component: Init,
      children:[
        {
          // 工作台（首页）：待我处理 + 常用操作 + 消息趋势
          path: '/workbench',
          name: 'workbench',
          component: Workbench
        },
        {
          // 消息中心：独立页面，取代原来的铃铛弹窗
          path: '/messageCenter',
          name: 'messageCenter',
          component: MessageCenter
        },
        {
          path: '/houseManage',
          name: 'houseManage',
          component: HouseManage
        },
        {
          path: '/houseRenting',
          name: 'houseRenting',
          component: HouseRenting
        },
        {
          path: '/collection',
          name: 'collection',
          component: Collection
        },
        {
          path: '/hotRank',
          name: 'hotRank',
          component: HotRank
        },
        {
          path: '/rentRecord',
          name: 'rentRecord',
          component: RentRecord
        },
        {
          path: '/lookHouseApply',
          name: 'lookHouseApply',
          component:LookHouseApply
        },
        {
          path: '/rentHouseApply',
          name: 'rentHouseApply',
          component:RentHouseApply
        },
        {
          path: '/showData',
          name: 'showData',
          component:ShowData
        },
        {
          path: '/picManage',
          name: 'picManage',
          meta: { roles: [2] },
          component:PicManage
        },
        {
          path: '/userManage',
          name: 'userManage',
          meta: { roles: [2] },
          component: UserManage
        },
        {
          path: '/dictManage',
          name: 'dictManage',
          meta: { roles: [2] },
          component: DictManage
        },
        {
          path : '/menuManage',
          name: 'menuManage',
          meta: { roles: [2] },
          component:MenuManage
        },
        {
          path: '/ratingManage',
          name: 'ratingManage',
          component: RatingManage
        },
        {
          path: '/repairManage',
          name: 'repairManage',
          component: RepairManage
        },
        {
          path: '/billManage',
          name: 'billManage',
          component: BillManage
        },
        {
          path: '/aiRecommend',
          name: 'aiRecommend',
          component: AiRecommend
        },
        {
          // AI 配置中心（仅管理员）：连接配置 + 控制参数 + 用量数据
          path: '/aiSettings',
          name: 'aiSettings',
          meta: { roles: [2] },
          component: AiSettings
        },
        {
          // [ROUND3-A] 聊天纠纷审核（仅管理员）
          path: '/v2/chat-moderation',
          name: 'chatModeration',
          meta: { roles: [2] },
          component: ChatModeration
        },
        {
          // 旧路径兼容：AI 演示页已下线，指向 AI 配置中心
          path: '/aiWorkbench',
          name: 'aiWorkbench',
          redirect: '/aiSettings'
        },
        {
          path: '/fundManage',
          name: 'fundManage',
          component: FundManage
        },
        {
          path: '/leaseManage',
          name: 'leaseManage',
          component: LeaseManage
        }

      ]
    }

  ]
})

/**
 * 全局登录守卫：没有 token 一律回登录页。
 * 后端存量接口在无 token 时会静默回退成管理员身份（UserUtils 的既有行为，本次不改后端），
 * 所以前端必须自己拦住直接输 URL 的访问。
 */
/**
 * [P1-07] 全局守卫：登录态 + 角色。
 * 之前只判断 token 是否存在，租户手输 /userManage 就能进管理页；
 * 后端现在也会拦（/user/**、/menu/** 等 role!=2 返回 403），前端这层是为了给出明确提示而不是空白页。
 */
router.beforeEach((to, from, next) => {
  const whiteList = ['/login'];
  if (whiteList.indexOf(to.path) >= 0) {
    next();
    return;
  }
  if (!localStorage.getItem('token')) {
    next({ path: '/login' });
    return;
  }
  const need = to.meta && to.meta.roles;
  if (need && need.length) {
    let role = null;
    try {
      const cached = JSON.parse(localStorage.getItem('loginData') || '{}');
      role = cached && cached.role !== undefined && cached.role !== null ? Number(cached.role) : null;
    } catch (e) {
      role = null;
    }
    if (role === null || need.indexOf(role) < 0) {
      Message.warning('当前账号无权访问该功能');
      next({ path: '/workbench' });
      return;
    }
  }
  next();
});

export default router;
