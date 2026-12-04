import Vue from 'vue';
import Vuex from 'vuex';
import { v2 } from '../network/v2';

Vue.use(Vuex);

/**评分快照缓存 TTL：5 分钟内同房源不重复请求（列表页 N+1 兜底，裁决 §3.0-B） */
const RATING_TTL = 5 * 60 * 1000;

/**
 * 房源评分快照缓存（houseId → { data, at }）。
 * 不引 Pinia：Vuex 3 的 module 已满足「跨页共享 + TTL」需求。
 */
const rating = {
  namespaced: true,
  state: {
    map: {}
  },
  getters: {
    /**取缓存里的评分快照；过期或不存在返回 null */
    get: function (state) {
      return function (houseId) {
        const hit = state.map[houseId];
        if (!hit || Date.now() - hit.at >= RATING_TTL) { return null; }
        return hit.data;
      };
    }
  },
  mutations: {
    setRating: function (state, payload) {
      Vue.set(state.map, payload.houseId, { data: payload.data, at: Date.now() });
    }
  },
  actions: {
    /**命中未过期缓存直接返回，否则请求后写入缓存 */
    fetch: function (ctx, houseId) {
      const hit = ctx.state.map[houseId];
      if (hit && Date.now() - hit.at < RATING_TTL) {
        return Promise.resolve(hit.data);
      }
      return v2.houseRating(houseId).then(function (res) {
        ctx.commit('setRating', { houseId: houseId, data: res });
        return res;
      });
    }
  }
};

const store = new Vuex.Store({
  modules: { rating: rating },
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
