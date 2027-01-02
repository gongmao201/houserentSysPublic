// The Vue build version to load with the `import` command
// (runtime-only or standalone) has been set in webpack.base.conf with an alias.
import Vue from 'vue'
import App from './App'
import router from './router'
import ElementUI from 'element-ui';
import "element-ui/lib/theme-chalk/index.css"
import "element-ui/lib/theme-chalk/reset.css"
// 主题双轨：Element UI 2.x 不消费 --el-* 变量，只能在 element css 之后用 tokens + 运行时类覆盖
import "./styles/tokens.css"
import "./styles/element-overrides.css"
// 共享 UI 层（.surface / .section-head / .filter-toolbar / .tag-chip / .chart-fill 等）
// 必须排在 element-overrides.css 之后，才能压过 Element 的同级选择器
import "./styles/ui.css"
// 全站动效规范（过渡时长/缓动/prefers-reduced-motion）
import "./styles/motion.css"
import network from "./network";
import store from "./store";
// import echarts from 'echarts'

import { VueJsonp } from 'vue-jsonp'
Vue.use(VueJsonp);
Vue.prototype.$network=network;
// [A-M2] 原来这里还有 `Vue.prototype.$http = axios` 与一段全局 axios 请求拦截器
// （往默认实例上注 token）。两处都是死代码：全站 .vue 组件零处使用 $http；而
// axios.interceptors 只作用于默认实例，network/core.js、network/v2.js 用的是
// axios.create() 出来的独立实例，注不进去。真正的 token 注入只有两处：
//   - network/core.js（存量接口，自定义 header `token`）
//   - network/v2.js（/api/v2 接口）
// 少数页面（PicManage/HouseManage 的上传）自行带 header，也不依赖它。
// 留着只会让人误以为「改这里就能全站加头」，是漏改的源头，删除。
Vue.config.productionTip = false
// 全局默认 size=small：表格/表单紧凑化一次到位，页面无需逐个加 size
Vue.use(ElementUI, { size: 'small' })
// Vue.prototype.$echarts = echarts

/* eslint-disable no-new */
// [FIX] 必须用 render 函数挂载，不能用 template 字符串：
// template 走 Vue 运行时编译器（内部 new Function），会被后端 CSP（已去掉 unsafe-eval）拦掉，
// 结果是 #app 被替换成空注释、整页白屏。render 函数由 vue-loader 预编译，不需要 eval。
new Vue({
  el: '#app',
  router,
  render: h => h(App),
  store: store,
})
