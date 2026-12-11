// pages/index/houseInfo/houseInfo.js
import api from '../../../config/api'
import path from '../../../config/path'
import baseMessage from '../../../config/message'
const host = require('../../../config/host')
const app = getApp()
const {
  $Message
} = require('../../../dist/base/index');
const { $Toast } = require('../../../dist/base/index');
Page({

  /**
   * 页面的初始数据
   */
  data: {
    collectionInfo:{},
    collection:false,
    markers: [{
      id: 1,
      iconPath: "../../../images/icon/location.png",
      width: 34,
      height: 34,
      latitude: 23.099994,
      longitude: 113.324520,
    }],
    picLocal: app.globalData.picLocal,
    id: '',
    imageSetting: {
      indicatorDots: true,
      autoplay: true,
      interval: 5000,
      duration: 500
    },
    houseReource: {

    },
    // [docs61-2.6] 双单位价副单位文案（元/㎡/月）
    unitPriceText: '',
    owner: {

    },
    baseHeadPic: app.globalData.picLocal + "/default/head/head.png",
    picLocal: app.globalData.picLocal,
    // [ROUND3-ENTRY] 户型 / 3D 入口状态
    isOwner: false,
    preview3dEnabled: !!(host.features && host.features.preview3dEnabled),
    showModal: false,
    viewTime: '',
    viewDate: '',
    startDate: '',
    endDate: '',
    // [UI-03] 日期选择器边界由 JS 动态注入：看房=今天~+90天，租期=今天~+5年
    viewDateStart: '',
    viewDateEnd: '',
    rentDateStart: '',
    rentDateEnd: '',
    // [UI-14] 提交守卫，防连点重复提交
    viewSubmitting: false,
    rentSubmitting: false
  },

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad: function (options) {
    // console.log(app.globalData.picLocal)
    this.setData({
      id: options.id
    })
    // console.log(this.data.id)
    //通过id查询出房源的全部信息
    let params = {
      id: this.data.id
    }
    api.post(path.path.getHouseById, params).then(res => {
      // [ROUND3-ENTRY] 判断当前登录用户是否房源房东（决定是否显示“编辑户型”）
      var login = wx.getStorageSync('loginData') || {}
      var ownerId = res.data && res.data.createBy ? res.data.createBy.id : ''
      // [docs61-2.6] 双单位价：副单位 元/㎡/月，分→元精度走 moneyFen
      var h = res.data || {}
      var fen = h.moneyFen != null ? h.moneyFen : (h.money != null ? Math.round(h.money * 100) : null)
      var unitPriceText = ''
      if (fen != null && h.area) {
        var yuan = fen / 100 / h.area
        unitPriceText = (yuan >= 100 ? Math.round(yuan) : Math.round(yuan * 10) / 10) + ' 元/㎡/月'
      }
      this.setData({
        houseReource: res.data,
        unitPriceText: unitPriceText,
        isOwner: !!(login && login.id && ownerId && login.id === ownerId)
      })
      //console.log(this.data.houseReource)
      //根据房源信息查找房东信息
      // console.log(this.data.houseReource.createBy.id)
      let params = {
        id: this.data.houseReource.createBy.id
      }
      api.post(path.path.getUserById, params).then(res => {
        // console.log(res)
        this.setData({
          owner: res.data
        })
      }).catch(err => {
        console.log(err)
      })
      //设置地图上的指示标
      this.data.markers[0].latitude = this.data.houseReource.latitude;
      this.data.markers[0].longitude = this.data.houseReource.longitude;
      this.setData({
        markers: this.data.markers
      })

      let userId = wx.getStorageSync('loginData').id;
      //查询这个房源有没有被用户收藏
      params = {
        userId:userId,
        houseId:this.data.houseReource.id
      }
      api.post(path.path.findCollectionList,params).then(res=>{
        // console.log(res.data)
        var collection = false;
        var collectionInfo = {};
        if(res.data.length>0){
          collection = true
          collectionInfo = res.data[0]
        }
        this.setData({
          collection:collection,
          collectionInfo:collectionInfo
        })
      }).catch(err=>{
        console.log(err)
      })
    }).catch(err => {
      console.log(err)
    });
    // [UI-04] getMonth() 是 0 基，必须 +1；月/日补零，避免拼出 2026-12-6 这类非法日期
    var today = this.formatDate(new Date())
    // [UI-03] 看房日期：今天 ~ +90 天；租房结束日期：今天 ~ +5 年
    var plus90 = new Date()
    plus90.setDate(plus90.getDate() + 90)
    var plus5y = new Date()
    plus5y.setFullYear(plus5y.getFullYear() + 5)
    this.setData({
      startDate: today,
      viewDateStart: today,
      viewDateEnd: this.formatDate(plus90),
      rentDateStart: today,
      rentDateEnd: this.formatDate(plus5y)
    })
  },

  // 统一 yyyy-MM-dd 格式化
  formatDate: function (d) {
    var m = d.getMonth() + 1
    var day = d.getDate()
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day)
  },

  /**
   * 生命周期函数--监听页面初次渲染完成
   */
  onReady: function () {

  },

  /**
   * 生命周期函数--监听页面显示
   */
  onShow: function () {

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
  toApplyLook(e) {
    console.log(this.data.houseReource)
    let userId = wx.getStorageSync('loginData').id;
    //查询当前登录用户是否已经有这个房源的申请，并且状态为0或者1的
    let params = {
      applyUserId:userId,
      houseId:this.data.houseReource.id
    }
    api.post(path.path.getViewApplyByEntity,params).then(res=>{
      //如果查询出来的数据还有状态没有处理的，提示用户先取消旧申请
      if(res.data!=null){
        if(res.data.state==0||res.data.state==2){
          // [UI-05] 病句改写 + 「去取消」直达申请页
          wx.showModal({
            title: '已有进行中的申请',
            content: '你已有一个进行中的看房申请（申请中/待改约确认）。可先取消旧申请，再来预约',
            confirmText: '去取消',
            cancelText: '知道了',
            success: r => {
              if (r.confirm) wx.navigateTo({ url: '/pages/apply/apply' })
            }
          })
          return;
        }
      }
      this.setData({
        showModal: true
      })
    }).catch(err=>{
      console.log(err)
    })
    
  },
  toApplyRent(e) {
    console.log(this.data.houseReource)
    let userId = wx.getStorageSync('loginData').id;
    //查询当前登录用户是否已经有这个房源的申请，并且状态为0或者1的
    let params = {
      applyUserId:userId,
      houseId:this.data.houseReource.id
    }
    api.post(path.path.getRentApplyByEntity,params).then(res=>{
      //如果查询出来的数据还有状态没有处理的，提示用户先处理旧申请
      if(res.data!=null){
        if(res.data.state==0||res.data.state==1){
          // [UI-05] 病句改写 + 「去查看」直达申请页
          wx.showModal({
            title: '已有进行中的申请',
            content: '你已有一个进行中的租房申请（待审批/已通过待付押金）。可先在【我的-租房申请】处理，再来申请',
            confirmText: '去查看',
            cancelText: '知道了',
            success: r => {
              if (r.confirm) wx.navigateTo({ url: '/pages/apply/apply' })
            }
          })
          return;
        }
      }
      //继续流程
      //判断用户是否已经登录
    if (wx.getStorageSync('isLogin') == true) {
      //判断当前登录用户有没有手机号，如果没有手机号，那么就获取用户的手机号
      if (wx.getStorageSync('loginData').mobile == null) {
        //获取code，向后台发送获取手机号
        // console.log(e.detail.code)
        let params = {
          code: e.detail.code
        }
        api.post(path.path.getUserNumber, params).then(res => {
          // console.log(res.data)
          //储存用户信息，将用户的手机号储存起来
          let userId = wx.getStorageSync('loginData').id;
          let params = {
            id: userId,
            mobile: res.data
          }
          api.post(path.path.userSave, params).then(res => {

          }).catch(err => {
            console.log(err)
          })
        }).catch(err => {
          console.log(err)
        });
        //更新完成用户信息之后重新查询登录用户的信息
        api.post(path.path.getLoginData).then(res => {
          // console.log(res);
          wx.setStorageSync('loginData', res.data);
        }).catch(err => {
          console.log(err)
        })
      }
      this.setData({
        showModal2: true
      })
    } else {
      //跳转到个人信息页面进行登录操作
      wx.setStorageSync('isLogin', false)
      wx.switchTab({
        url: '/pages/userInfo/myInfo',
      })
    }
    }).catch(err=>{
      console.log(err)
    })
  },
  // [ROUND3-ENTRY] 咨询房东：POST /chat/conversations get-or-create，再进聊天室
  onConsult() {
    const login = wx.getStorageSync('loginData') || {}
    if (!login.id) {
      wx.showToast({ title: '请先登录', icon: 'none' })
      return
    }
    if (this.data.isOwner) {
      wx.showToast({ title: '这是您自己的房源', icon: 'none' })
      return
    }
    const houseId = this.data.houseReource && this.data.houseReource.id
    if (!houseId) {
      wx.showToast({ title: '房源信息未加载', icon: 'none' })
      return
    }
    wx.showLoading({ title: '正在进入…', mask: true })
    api.post(path.path.v2ChatConversations, { houseId: houseId }).then(res => {
      wx.hideLoading()
      const code = res && String(res.code)
      if (code === '200' && res.data && res.data.id) {
        const c = res.data
        wx.navigateTo({
          url: '/pages/chat/room?convId=' + encodeURIComponent(c.id) +
            '&houseId=' + encodeURIComponent(houseId) +
            '&landlordId=' + encodeURIComponent(c.landlordId || '') +
            '&status=' + (c.status == null ? 0 : c.status)
        })
      } else {
        // 后端要求「先有看房/租房关系」才允许建会话（防骚扰）；给出可执行下一步
        if (code === '403') {
          wx.showModal({
            title: '还不能发起咨询',
            content: (res && res.message) || '请先预约看房或提交租房申请，再联系房东。',
            confirmText: '去预约',
            cancelText: '知道了',
            success: r => { if (r.confirm) this.toApplyLook() }
          })
        } else {
          wx.showToast({ title: (res && res.message) || '暂时无法发起会话', icon: 'none' })
        }
      }
    }).catch(() => {
      wx.hideLoading()
      wx.showToast({ title: '网络异常，请稍后重试', icon: 'none' })
    })
  },

  // [ROUND3-ENTRY] 3D 户型预览（web-view 容器页会带 houseId）
  onPreview3d() {
    const houseId = this.data.houseReource && this.data.houseReource.id
    if (!houseId) return
    wx.navigateTo({
      url: '/pages/preview3d/webview?houseId=' + encodeURIComponent(houseId)
    })
  },

  // [ROUND3-ENTRY] 房东编辑户型
  onEditLayout() {
    const houseId = this.data.houseReource && this.data.houseReource.id
    if (!houseId) return
    wx.navigateTo({
      url: '/pages/layout/editor/editor?houseId=' + encodeURIComponent(houseId)
    })
  },

  modal_click_Hidden() {
    //弹出自定义弹出框，选择时间
    this.setData({
      showModal: false
    })
  },
  modal_click_Hidden2() {
    //弹出自定义弹出框，选择时间
    this.setData({
      showModal2: false
    })
  },
  bindDateChange2(e) {
    this.setData({
      endDate: e.detail.value
    })
  },
  bindDateChange(e) {
    this.setData({
      viewDate: e.detail.value
    })
  },
  bindTimeChange(e) {
    this.setData({
      viewTime: e.detail.value
    })
  },
  //增加一个租房申请
  Sure2() {
    // [UI-14] 提交守卫：请求未返回前禁止重复点击
    if (this.data.rentSubmitting) {
      return
    }
    let houseId = this.data.houseReource.id
    let endDate = this.data.endDate + " 23:59:59"
    let userId = wx.getStorageSync('loginData').id;
    this.setData({ rentSubmitting: true })
    let params = {
      applyUserId: userId,
      houseId: houseId,
      state: 0,
      endTime: endDate
    }
    //生成租房申请
    api.post(path.path.addRentApply, params).then(res => {
      this.setData({ rentSubmitting: false })
      if (res.code == "200") {
        $Message({
          content: '租房申请已提交，请前往申请详情页面查看',
          type: 'success'
        })
        this.setData({
          showModal2: false
        })
        //向房东发送新增租房申请的消息
        // [UI-02] this.$network 未定义必抛异常，改走项目已有封装 message/save
        this.sendOwnerMessage({
          receiverType: '0',
          receiverId: this.data.houseReource.createBy.id,
          title: '新增租房申请',
          text: baseMessage.addRentApply(),
          state: 0
        })
      }
    }).catch(err => {
      this.setData({ rentSubmitting: false })
      console.log('租房申请提交失败', err)
      $Toast({ content: '提交失败，请稍后重试' })
    })
  },
  //增加一个看房申请
  Sure() {
    // [UI-14] 提交守卫：请求未返回前禁止重复点击
    if (this.data.viewSubmitting) {
      return
    }
    let userId = wx.getStorageSync('loginData').id;
    //处理看房时间
    let params = {
      applyUserId: userId,
      houseId: this.data.houseReource.id,
      viewTime: this.data.viewDate + " " + this.data.viewTime,
      state: 0,
    }
    this.setData({ viewSubmitting: true })
    //向后端发送请求
    api.post(path.path.addViewApply, params).then(res => {
      this.setData({ viewSubmitting: false })
      $Message({
        content: '看房申请已提交，请前往申请页面查看详情',
        type: 'success'
      })
      //关闭弹框
      this.setData({
        showModal: false
      })
      //向房东发送看房申请的消息
      // [UI-02] this.$network 未定义必抛异常，改走项目已有封装 message/save
      this.sendOwnerMessage({
        receiverType: '0',
        receiverId: this.data.houseReource.createBy.id,
        title: '新增看房申请',
        text: baseMessage.addViewApply(),
        state: 0
      })
    }).catch(err => {
      this.setData({ viewSubmitting: false })
      console.log('看房申请提交失败', err)
      $Toast({ content: '提交失败，请稍后重试' })
    })
  },
  // [UI-02] 统一站内信发送：走 message/save，失败打日志不吞错
  sendOwnerMessage(params) {
    api.post(path.path.changeMessage, params).then(res => {
      if (!res || res.code != 200) {
        console.log('站内信发送失败', res)
      }
    }).catch(err => {
      console.log('站内信发送异常', err)
    })
  },
  collectionChange(){
    // [P2-07] 请求成功后再改本地状态：原来先 setData 再发请求，
    // 请求失败时界面仍显示「已收藏」，与后端实际状态不一致。
    // [P1-09] 同步加请求中标记，避免连点产生重复请求。
    if (this.data.collecting) {
      return;
    }
    let userId = wx.getStorageSync('loginData').id;
    const wasCollected = !!this.data.collection;
    this.setData({ collecting: true });
    const done = (ok, tip) => {
      this.setData({ collecting: false });
      if (ok) {
        // 只有成功才翻转收藏状态
        this.setData({ collection: !wasCollected });
        $Toast({ content: tip });
      } else {
        $Toast({ content: '操作失败，请稍后重试' });
      }
    };
    if(wasCollected){
      //取消收藏
      api.post(path.path.deleteCollection,{ id:this.data.collectionInfo.id })
        .then(res => done(res && res.code == 200, '已取消收藏'))
        .catch(err => { console.log(err); done(false); });
    }else{
      //添加收藏
      api.post(path.path.saveCollection,{ houseId:this.data.houseReource.id, userId:userId })
        .then(res => done(res && res.code == 200, '已成功收藏'))
        .catch(err => { console.log(err); done(false); });
    }
  }
})