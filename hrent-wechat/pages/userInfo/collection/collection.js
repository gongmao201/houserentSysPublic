// pages/userInfo/collection/collection.js · 我的收藏
const app = getApp()
import api from '../../../config/api'
import path from '../../../config/path'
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
    pageNo: 1
  },

  onLoad() {
    this.fetchList(true);
  },

  onPullDownRefresh() {
    this.fetchList(true).then(() => wx.stopPullDownRefresh());
  },

  onReachBottom() {
    if (this.data.noMore || this.data.bottomLoading) return;
    this.fetchList(false);
  },

  fetchList(reset) {
    const pageNo = reset ? 1 : this.data.pageNo + 1;
    if (reset) {
      this.setData({ loading: this.data.houseList.length === 0, noMore: false });
    } else {
      this.setData({ bottomLoading: true });
    }
    return api.post(path.path.findCollectionHousePage, { pageNo, pageSize: PAGE_SIZE })
      .then(res => {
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
      .catch(() => {
        this.setData({ loading: false, bottomLoading: false });
        $Toast({ content: '加载失败，下拉重试' });
      });
  },

  toHouseInfo(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: '../../index/houseInfo/houseInfo?id=' + id });
  },

  toIndex() {
    wx.switchTab({ url: '/pages/index/index' });
  }
})
