// pages/userInfo/myInfo.js
// 获取应用实例
const app = getApp()
import api from '../../config/api'
import path from '../../config/path'
const auth = require('../../utils/auth')
const { $Message } = require('../../dist/base/index');
const { $Toast } = require('../../dist/base/index');

Page({

  /**
   * 页面的初始数据
   */
  data: {
    picLocal:app.globalData.picLocal,
    baseHeadPic:app.globalData.picLocal+"/default/head/head.png",
    user:{
    },
    isLogin:'',
    isLandlord:false,
    // [P3-05] 头像（chooseAvatar 临时路径）与昵称（手填）
    avatarUrl:'',
    nickname:'',
    loggingIn:false,
    count:{
      visited:0,
      collection:0,
      myHouse:0,
      myRent:1,
      messageCount:0,
    }
  },

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad: function (options) {
    //判断有没有登录
    let isLogin = wx.getStorageSync('isLogin');
    //判断本地有没有用户信息
    if(wx.getStorageSync('loginData')!=null){
      this.setData({
        user:wx.getStorageSync('loginData')
      })
    }
    
  },

  /**
   * 生命周期函数--监听页面初次渲染完成
   */
  onReady: function () {
    // [UI-05] 未登录不再弹错：页面内已有登录引导卡（login-bar），保持安静
  },

  /**
   * 生命周期函数--监听页面显示
   */
  onShow: function () {
    // 自定义 tabBar：同步选中态（房东看不到 AI 选房）
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().sync('/pages/userInfo/myInfo')
    }

    //每次进入这个页面，就刷新用户的数据
    //获取登录用户信息
    this.loadLoginData()
    //获取我的基本信息的数量
    this.loadCount()
  },

  loadLoginData() {
    return api.post(path.path.getLoginData,{

    }).then(res=>{
      // [D-04] 鉴权失效时请求层返回的是 600/401 业务体，不能把 undefined 写进 loginData，
      // 否则「我的」页顶部会渲染成一个没有名字的已登录用户
      if (auth.isAuthFail(res) || !res || !(res.code === '200' || res.code === 200) || !res.data) {
        return
      }
      wx.setStorageSync('loginData', res.data);
      this.setData({
        user:res.data,
        isLandlord: Number(res.data && res.data.role) === 1
      })
      wx.setStorageSync("isLogin",true)
      // 角色可能刚变（切换账号），tabBar 要跟着重算
      if (typeof this.getTabBar === 'function' && this.getTabBar()) {
        this.getTabBar().sync('/pages/userInfo/myInfo')
      }
    }).catch(err=>{
      console.log(err)
    })
  },

  loadCount() {
    //获取我看过的，我收藏的，我的房源的数量
    // [D-04] 原来没有 .catch：接口异常时抛 onUnhandledRejection；且不看返回码，
    // 失败时 res.data 为 undefined 会把已有统计数字清空
    return api.post(path.path.getBaseInfoCount).then(res=>{
      if (res && (res.code === '200' || res.code === 200) && res.data) {
        this.setData({
          count:res.data
        })
      }
    }).catch(err=>{
      console.log('[myInfo] 统计数量加载失败', err)
    })
  },
  /**
   * 生命周期函数--监听页面隐藏
   */
  onHide: function () {

  },

  /**
   * 生命周期函数--监听页面卸载
   */
  onUnload: function () {

  },

  /**
   * 页面相关事件处理函数--监听用户下拉动作
   */
  onPullDownRefresh: function () {

  },

  /**
   * 页面上拉触底事件的处理函数
   */
  onReachBottom: function () {

  },

  /**
   * 用户点击右上角分享
   */
  onShareAppMessage: function () {

  },

  handleLogin:function(){
    // [P3-05] wx.getUserProfile 已废弃：改为昵称手填 + wx.login(code) 换 token
    if (this.data.loggingIn) {
      return;
    }
    const nickname = (this.data.nickname || '').trim();
    if (!nickname) {
      wx.showToast({ title: '请先填写昵称', icon: 'none' });
      return;
    }
    this.setData({ loggingIn: true });
    this.login({ nickName: nickname, avatarUrl: this.data.avatarUrl });
  },

  onNicknameInput(e){
    this.setData({ nickname: e.detail.value });
  },

  onChooseAvatar(e){
    // [P3-05] chooseAvatar 返回临时文件路径，落地前先展示，登录时随昵称一起提交
    const avatarUrl = e.detail && e.detail.avatarUrl;
    if (avatarUrl) {
      this.setData({ avatarUrl: avatarUrl });
    }
  },

  login: function(userInfo){
    var that = this;
    wx.login({
      success(res){
        if(res.code){
          // console.log(res)
          api.post(path.path.wechatLogin,{
              code:res.code,
              name:userInfo.nickName,
              gender:userInfo.gender,
              // [P3-05] 未选头像时不下传 headUrl，避免写入无效临时路径
              headUrl:userInfo.avatarUrl || ''
          }).then(res => {
            const token = res && res.data
            if (!(res && (res.code === '200' || res.code === 200)) || !token) {
              throw new Error((res && res.message) || '登录失败')
            }
            wx.setStorageSync('token', token);
            // [D-04] 必须 return：不 return 时内层请求的 reject 冒泡不到外层 .catch，
            // 现象是「按钮一直转圈、既没成功提示也没失败提示」
            return api.post(path.path.getLoginData,{

            })
          }).then(res=>{
            if (auth.isAuthFail(res) || !res || !(res.code === '200' || res.code === 200) || !res.data) {
              throw new Error((res && res.message) || '获取用户信息失败')
            }
            wx.setStorageSync('loginData', res.data);
            that.setData({
              user:res.data,
              isLandlord: Number(res.data.role) === 1
            })
            //提示
            $Message({
              content:'登录成功',
              type:'success'
            });
            wx.setStorageSync("isLogin",true)
            that.setData({ loggingIn: false })
            // [D-04] 登录成功后统计要立刻重算，否则「我看过的/收藏的」仍停在 0
            that.loadCount()
            if (typeof that.getTabBar === 'function' && that.getTabBar()) {
              that.getTabBar().sync('/pages/userInfo/myInfo')
            }
          }).catch(err => {
            console.log(err)
            // 登录没成功就不能留下半截 token
            wx.removeStorageSync('token')
            wx.setStorageSync("isLogin", false)
            that.setData({ loggingIn: false })
            wx.showToast({ title: (err && err.message) || '登录失败，请重试', icon: 'none' })
          })
        } else {
          // [D-04] wx.login 没拿到 code：原来静默返回，按钮永远停在「登录中」
          that.setData({ loggingIn: false })
          wx.showToast({ title: '微信登录失败，请重试', icon: 'none' })
        }
      },
      fail: (err) => {
        // [D-04] wx.login 本身失败（断网/未就绪）同样要解锁按钮
        console.log('[myInfo] wx.login fail', err)
        that.setData({ loggingIn: false })
        wx.showToast({ title: '微信登录失败，请重试', icon: 'none' })
      }
    })
  },
  toChangeInfo(){
    //获取当前登录的用户信息，将用户的id传给新页面
    wx.navigateTo({
      url: './changeMyInfo?id='+this.data.user.id,
    })
  },
  notReady(e){
    const name = (e.currentTarget.dataset && e.currentTarget.dataset.name) || '该功能'
    $Toast({
      content: name + '暂未开放',
      icon: 'warning_fill'
    })
  },
  // 统一跳转：失败时把原因弹出来，避免"点了没反应"查不到线索
  nav(url){
    console.log('[myInfo] nav ->', url)
    wx.navigateTo({
      url: url,
      success: () => console.log('[myInfo] nav ok', url),
      fail: (err) => {
        console.log('[myInfo] nav fail', url, err)
        $Toast({
          icon: 'warning_fill',
          content: (err && err.errMsg) || '页面打不开'
        })
      }
    })
  },
  toBill(){
    this.nav('/pages/bill/list')
  },
  // 合同：签约前 4 态 + 已签署，列表按角色分「待我确认」
  toContract(){
    this.nav('/pages/contract/list/list')
  },
  // [rating] 我的评价：已退租租约列表，租客可评价房源/房东
  toRating(){
    this.nav('/pages/rating/list/list')
  },
  toRepair(){
    this.nav('/pages/repair/list')
  },
  toAgreement(){
    this.nav('/pages/userInfo/agreement')
  },
  // 房东：看房 / 租房申请统一审批入口
  toApplyManage(){
    this.nav('/pages/apply/apply')
  },
  toMessage(){
    wx.switchTab({
      url: '/pages/userInfo/message/message',
    })
  },
  // [ROUND3-ENTRY] 聊天会话列表入口（此前该页面无任何 UI 入口）
  toChatList(){
    this.nav('/pages/chat/list')
  },
  changeLogin(){
    //切换登录方式，使用管理系统的账号登录
    wx.navigateTo({
      url: './manageLogin/login',
    })
  },
  // [UI-05] 退出登录：清 token 与本地登录态，回首页
  logout(){
    wx.showModal({
      title: '退出登录',
      content: '退出后需重新登录才能提交申请、查看账单',
      confirmText: '退出',
      success: res => {
        if (!res.confirm) return
        wx.removeStorageSync('token')
        wx.removeStorageSync('loginData')
        wx.setStorageSync('isLogin', false)
        this.setData({ user: {}, isLandlord: false, nickname: '', avatarUrl: '' })
        if (typeof this.getTabBar === 'function' && this.getTabBar()) {
          this.getTabBar().sync('/pages/userInfo/myInfo')
        }
        wx.switchTab({ url: '/pages/index/index' })
      }
    })
  },
  wechatLogin(){
  },

  //点击已看过的
  toVisited(){
    //判断已看过的数量是否为0
    if(this.data.count.visited==0){
      $Toast({
        content:'您没有看过的房源',
        icon: 'warning_fill'
      })
    }else{
      //跳转到我看过的页面
      wx.navigateTo({
        url: './viewed/viewed',
      })
    }
  },

  //点击我收藏的
  toCollection(){
    //判断我收藏的数量是否为0
    if(this.data.count.collection==0){
      $Toast({
        content:'您没有收藏的房源',
        icon: 'warning_fill'
      })
    }else{
      //跳转到我的收藏的页面
      wx.navigateTo({
        url: './collection/collection',
      })
    }
  },

  //点击我正在租
  toMyRent(){
    //判断我正在租的数量是否为0
    if(this.data.count.myRent==0){
      $Toast({
        content: '您没有正在租的房源',
        icon: 'warning_fill'
      })
    }else{
      wx.navigateTo({
        url: './renting/renting',
      })
    }
  },

  //点击我的房源
  toMyHouse(){
    //跳转到我的房源列表页面
    $Toast({
      content: '该功能暂未开放',
      icon: 'warning_fill'
    });
  },
  rentManage(){
    $Toast({
      content:'该功能暂未开放',
      icon:'warning_fill'
    })
  }
})