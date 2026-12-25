// pages/userInfo/collection/collection.js · 我的收藏
const app = getApp()
import api from '../../../config/api'
import path from '../../../config/path'
const auth = require('../../../utils/auth')
const { $Toast } = require('../../../dist/base/index');

const PAGE_SIZE = 10;

Page({
  data: {
    picLocal: app.globalData.picLocal,
    houseList: [],
    total: 0,
    loading: true,
    bottomLoading: false,
    noMore: false,
    // [D-02] 未登录单独成态，不再显示「还没有收藏的房源」
    needLogin: false,
    pageNo: 1
  },

  onLoad() {
    this.fetchList(true);
  },

  onShow() {
    // [D-02] 在「我的」页登录后返回，收藏列表要立刻按登录态重算
    if (!this.data.needLogin) return;
    this.setData({ needLogin: false });
    this.fetchList(true);
  },

  onPullDownRefresh() {
    // [D-04] fetchList 内部已 catch，这里再兜一层保证下拉动画一定停
    this.fetchList(true).then(
      () => wx.stopPullDownRefresh(),
      () => wx.stopPullDownRefresh()
    );
  },

  onReachBottom() {
    if (this.data.noMore || this.data.bottomLoading || this.data.needLogin) return;
    this.fetchList(false);
  },

  goLogin() {
    auth.goLogin();
  },

  fetchList(reset) {
    const pageNo = reset ? 1 : this.data.pageNo + 1;
    // [D-02] 未登录不发请求，直接进引导态
    if (!auth.hasLogin()) {
      this.setData({ houseList: [], total: 0, loading: false, bottomLoading: false, noMore: true, needLogin: true });
      return Promise.resolve();
    }
    if (reset) {
      this.setData({ loading: this.data.houseList.length === 0, noMore: false, needLogin: false });
    } else {
      this.setData({ bottomLoading: true });
    }
    return api.post(path.path.findCollectionHousePage, { pageNo, pageSize: PAGE_SIZE })
      .then(res => {
        // [D-02] 请求层鉴权失效时是 resolve 业务体，必须先于空列表判定
        if (auth.isAuthFail(res)) {
          this.setData({ houseList: [], total: 0, loading: false, bottomLoading: false, noMore: true, needLogin: true });
          return;
        }
        const body = res.data || {};
        const list = body.list || [];
        const merged = reset ? list : this.data.houseList.concat(list);
        const total = body.count || merged.length;
        this.setData({
          houseList: merged,
          total,
          pageNo,
          loading: false,
          bottomLoading: false,
          noMore: merged.length >= total || list.length === 0
        });
      })
      .catch((err) => {
        // [A-C3] 登录态失效进 needLogin，不再只弹「加载失败」
        const needLogin = auth.isAuthError(err);
        this.setData({ loading: false, bottomLoading: false, needLogin });
        $Toast({ content: needLogin ? '请先登录' : '加载失败，下拉重试' });
      });
  },

  toHouseInfo(e) {
    // [docs61-card] house-card 通过 triggerEvent('house', { id }) 抛事件
    const id = (e.detail && e.detail.id) || e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: '../../index/houseInfo/houseInfo?id=' + id });
  },

  toIndex() {
    wx.switchTab({ url: '/pages/index/index' });
  }
})
