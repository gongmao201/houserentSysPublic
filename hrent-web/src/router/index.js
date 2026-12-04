import Vue from 'vue'
import Router from 'vue-router'
import Init from "../view/Init";
import HouseManage from "../view/house/HouseManage";
import HouseRenting from "../view/house/HouseRenting";
import RentRecord from "../view/house/RentRecord";
import LookHouseApply from "../view/apply/LookHouseApply";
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
import RepairManage from "../view/v2/RepairManage";
import BillManage from "../view/v2/BillManage";
import AiRecommend from "../view/v2/AiRecommend";
import AiWorkbench from "../view/v2/AiWorkbench";
import FundManage from "../view/v2/FundManage";
import LeaseManage from "../view/v2/LeaseManage";
import PicManage from "../view/PicManage";
import UserManage from "../view/UserManage";
import DictManage from "../view/house/DictManage";
import RentHouseApply from "../view/apply/RentHouseApply";
import Login from "../view/Login";
import MenuManage from "../view/MenuManage";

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
          component:PicManage
        },
        {
          path: '/userManage',
          name: 'userManage',
          component: UserManage
        },
        {
          path: '/dictManage',
          name: 'dictManage',
          component: DictManage
        },
        {
          path : '/menuManage',
          name: 'menuManage',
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
          path: '/aiWorkbench',
          name: 'aiWorkbench',
          component: AiWorkbench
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
  next();
});

export default router;
