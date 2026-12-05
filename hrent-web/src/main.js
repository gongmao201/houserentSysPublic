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
// 全站动效规范（过渡时长/缓动/prefers-reduced-motion）
import "./styles/motion.css"
import network from "./network";
import store from "./store";
import axios from 'axios';
import {base} from "./config";
// import echarts from 'echarts'

import { VueJsonp } from 'vue-jsonp'
Vue.use(VueJsonp);
Vue.prototype.$network=network;
Vue.prototype.$http= axios
Vue.config.productionTip = false
// 全局默认 size=small：表格/表单紧凑化一次到位，页面无需逐个加 size
Vue.use(ElementUI, { size: 'small' })
// Vue.prototype.$echarts = echarts

/* eslint-disable no-new */
new Vue({
  el: '#app',
  router,
  components: { App },
  template: '<App/>',
  store: store,
})

// 添加请求拦截器，在请求头中加token
axios.interceptors.request.use(
  config => {
    if (localStorage.getItem('token')) {
      config.headers.token = localStorage.getItem('token');
    }
    return config;
  },
  error => {
    return Promise.reject(error);
  });
