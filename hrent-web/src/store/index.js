import Vue from 'vue';
import Vuex from 'vuex';

Vue.use(Vuex);
const store = new Vuex.Store({
  state: {
    token: localStorage.getItem('token') ? localStorage.getItem('token') : '',
    /**
     * 当前登录用户。Header 拉取到 getLoginData 后 commit 进来；
     * 页面用 computed/method 读它来判断角色，才能做到「Header 异步拿到用户后按钮自动出现」。
     * 同时保留 localStorage 作为刷新后的兜底。
     */
    user: {}
  },
  getters: {
    role: state => (state.user && state.user.role !== undefined && state.user.role !== null
      ? Number(state.user.role)
      : null)
  },
  mutations: {
    setUser (state, user) {
      state.user = user || {};
    },
    /**
     * 兼容两种提交方式：commit('setToken', 'jwt字符串') 或 commit('setToken', {token:'jwt'})。
     * 原实现 state 存整个对象、localStorage 存 token.token，两种写法必然有一边是错的。
     */
    setToken (state, token) {
      const value = typeof token === 'string' ? token : ((token && token.token) || '');
      state.token = value;
      if (value) {
        localStorage.setItem("token", value);     //存储token
      } else {
        localStorage.removeItem("token");
      }
    },
    delToken (state) {
      state.token = '';
      state.user = {};
      localStorage.removeItem("token");    //删除token
      localStorage.removeItem("loginData");
    }
  }
});

export default store;
