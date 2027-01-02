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
    // 主价格文案：优先 moneyFen（分）换算，避免后端只回 moneyFen 时价格区整块空白
    priceText: '--',
    // 是否有可用经纬度：没有就不渲染地图，避免 marker 落在兜底坐标（广州）上误导用户
    hasLocation: false,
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
    // 默认值必须给：默认空串会提交出 "2026-12-12 " 这类没有时间的申请，后端直接判非法
    showModal2: false,
    viewTime: '10:00',
    viewDate: '',
    startDate: '',
    endDate: '',
    // [UI-03] 日期选择器边界由 JS 动态注入：看房=今天~+90天，租期=今天~+5年
    viewDateStart: '',
    viewDateEnd: '',
    rentDateStart: '',
    rentDateEnd: '',
    // 加载失败/房源下架时的空态
    loadFailed: false,
    loadError: '',
    // [UI-14] 提交守卫，防连点重复提交
    viewSubmitting: false,
    rentSubmitting: false,
    // [D-01] 是否在地图上显示用户当前位置：默认关，授权后（或历史上已授权）再开
    showMyLocation: false,
    // [rating] 评分摘要：{ score, count, _stars, reviews[] }，未加载/失败为 null
    rating: null
  },

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad: function (options) {
    // console.log(app.globalData.picLocal)
    this.setData({
      id: options.id
    })
    // [D-01] 已授权过的用户无需再点一次，直接恢复地图定位点
    this.initLocationAuth()
    // console.log(this.data.id)
    //通过id查询出房源的全部信息
    let params = {
      id: this.data.id
    }
    api.post(path.path.getHouseById, params).then(res => {
      const h = res && res.data ? res.data : null
      if (!h || !h.id) {
        // 房源不存在/已下架：给空态，别让用户对着一片空白猜
        this.setData({ loadFailed: true, loadError: (res && res.message) || '房源不存在或已下架' })
        return
      }
      // [ROUND3-ENTRY] 判断当前登录用户是否房源房东（决定是否显示“编辑户型”）
      var login = wx.getStorageSync('loginData') || {}
      var ownerId = h.createBy ? h.createBy.id : ''
      // [docs61-2.6] 双单位价：副单位 元/㎡/月，分→元精度走 moneyFen
      var fen = h.moneyFen != null ? h.moneyFen : (h.money != null ? Math.round(h.money * 100) : null)
      // 主价格：整数元不显示 .00，有角分才留两位，避免「3200.00/月」这种报价观感
      var priceText = '--'
      if (fen != null && !isNaN(Number(fen))) {
        var yuanNum = Number(fen) / 100
        priceText = Number.isInteger(yuanNum) ? String(yuanNum) : yuanNum.toFixed(2)
      } else if (h.money != null && h.money !== '') {
        priceText = String(h.money)
      }
      var unitPriceText = ''
      if (fen != null && h.area) {
        var yuan = fen / 100 / h.area
        unitPriceText = (yuan >= 100 ? Math.round(yuan) : Math.round(yuan * 10) / 10) + ' 元/㎡/月'
      }
      // 地图：没有有效经纬度就不放 marker（原实现固定写广州坐标，房源在别的城市时点位是错的）
      var lat = Number(h.latitude)
      var lng = Number(h.longitude)
      var hasLocation = isFinite(lat) && isFinite(lng) && lat !== 0 && lng !== 0
      this.setData({
        houseReource: h,
        priceText: priceText,
        unitPriceText: unitPriceText,
        hasLocation: hasLocation,
        markers: hasLocation ? [{
          id: 1,
          latitude: lat,
          longitude: lng,
          iconPath: '../../../images/icon/location.png',
          width: 34,
          height: 34,
          callout: {
            content: h.bizArea || h.address || '房源位置',
            display: 'ALWAYS',
            padding: 8,
            borderRadius: 6,
            fontSize: 12
          }
        }] : [],
        isOwner: !!(login && login.id && ownerId && login.id === ownerId)
      })
      //根据房源信息查找房东信息
      if (ownerId) {
        api.post(path.path.getUserById, { id: ownerId }).then(r2 => {
          this.setData({
            owner: (r2 && r2.data) || {}
          })
        }).catch(err => {
          console.log(err)
        })
      }
      // 未登录时不要读 loginData.id：storage 为空串会抛 TypeError，后面整段（含收藏态）都被 catch 吃掉
      // [rating] 评分与评价对匿名也尽力展示：接口 600 时在 loadRating 内静默降级
      this.loadRating(h.id)
      let userId = login && login.id
      if (!userId) return
      //查询这个房源有没有被用户收藏
      api.post(path.path.findCollectionList, { userId: userId, houseId: h.id }).then(res2 => {
        var list = (res2 && res2.data) || []
        this.setData({
          collection: list.length > 0,
          collectionInfo: list.length > 0 ? list[0] : {}
        })
      }).catch(err => {
        console.log(err)
      })
    }).catch(err => {
      console.log(err)
      this.setData({ loadFailed: true, loadError: '房源加载失败，请下拉重试' })
    });
    // [UI-04] getMonth() 是 0 基，必须 +1；月/日补零，避免拼出 2026-12-6 这类非法日期
    var today = this.formatDate(new Date())
    // [UI-03] 看房日期：今天 ~ +90 天；租房结束日期：今天 ~ +5 年
    var plus90 = new Date()
    plus90.setDate(plus90.getDate() + 90)
    // 租房默认一年起：原来 endDate 是空串，弹窗里是空选择框，提交后变成 " 23:59:59"
    var plus1y = new Date()
    plus1y.setFullYear(plus1y.getFullYear() + 1)
    var plus5y = new Date()
    plus5y.setFullYear(plus5y.getFullYear() + 5)
    this.setData({
      startDate: today,
      viewDate: today,
      endDate: this.formatDate(plus1y),
      viewDateStart: today,
      viewDateEnd: this.formatDate(plus90),
      rentDateStart: today,
      rentDateEnd: this.formatDate(plus5y)
    })
  },

  // [rating] 房源评分与最新评价（GET /api/v2/rating/house/{id}）；接口不可用时 rating 保持 null，卡片不渲染
  loadRating(id) {
    if (!id) return
    const stars = (n) => '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n)
    api.get(path.path.ratingHousePrefix + encodeURIComponent(id), {}).then((res) => {
      const r = (res && res.data) || null
      if (!r) {
        this.setData({ rating: null })
        return
      }
      const score = Number(r.displayScore)
      const safeScore = isFinite(score) ? score : 0
      const count = Number(r.reviewCount) || 0
      const reviews = (r.reviews || []).map((rv) => {
        const s = Math.max(1, Math.min(5, Math.round(Number(rv.score) || 0)))
        return {
          _id: rv.id,
          userName: rv.userName || '匿名',
          content: rv.content || '',
          reply: rv.reply || '',
          day: String(rv.createdAt || '').slice(0, 10),
          _stars: stars(s)
        }
      })
      this.setData({
        rating: {
          score: count > 0 ? safeScore.toFixed(1) : '--',
          count: count,
          _stars: count > 0 ? stars(Math.round(safeScore)) : '',
          reviews: reviews.slice(0, 3)
        }
      })
    }).catch(() => {
      this.setData({ rating: null })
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
  // 空态回首页：首页是 tabBar 页，必须 switchTab，navigateTo 会静默失败
  onBackHome() {
    wx.switchTab({ url: '/pages/index/index' })
  },

  // [D-01] 历史上已授权的用户直接恢复定位点，不打断浏览；未授权保持关闭
  initLocationAuth() {
    wx.getSetting({
      success: (res) => {
        const auth = (res && res.authSetting) || {}
        if (auth['scope.userLocation'] === true) {
          this.setData({ showMyLocation: true })
        }
      },
      fail: () => {}
    })
  },

  // [D-01] 授权动作放到用户点击时：map 的 show-location 会在渲染瞬间申请 scope.userLocation，
  // app.json 未声明 permission 时开发版会反复弹「需要声明 scope.userLocation」并挡住整页交互。
  toggleMyLocation() {
    if (this.data.showMyLocation) {
      this.setData({ showMyLocation: false })
      return
    }
    wx.authorize({
      scope: 'scope.userLocation',
      success: () => {
        this.setData({ showMyLocation: true })
        wx.showToast({ title: '已显示你的位置', icon: 'none' })
      },
      fail: () => {
        // 拒绝过一次后 authorize 不再弹窗，只能引导去设置页开启
        wx.showModal({
          title: '需要位置权限',
          content: '开启后可在地图上标注你的位置，便于判断与房源的距离。',
          confirmText: '去设置',
          cancelText: '暂不需要',
          success: (r) => {
            if (r.confirm) wx.openSetting()
          }
        })
      }
    })
  },
  toApplyLook() {
    const login = wx.getStorageSync('loginData') || {}
    const houseId = this.data.houseReource && this.data.houseReource.id
    if (!houseId) {
      wx.showToast({ title: '房源信息未加载', icon: 'none' })
      return
    }
    if (!login.id) {
      wx.showToast({ title: '请先登录', icon: 'none' })
      wx.switchTab({ url: '/pages/userInfo/myInfo' })
      return
    }
    //查询当前登录用户是否已经有这个房源的申请，并且状态为0或者1的
    let params = {
      applyUserId: login.id,
      houseId: houseId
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
      wx.showToast({ title: '网络异常，请稍后重试', icon: 'none' })
    })
  },

  // 我 要 租 房：按钮是 open-type="getPhoneNumber"，e.detail.code 只在用户同意后才有
  toApplyRent(e) {
    const login = wx.getStorageSync('loginData') || {}
    const houseId = this.data.houseReource && this.data.houseReource.id
    if (!houseId) {
      wx.showToast({ title: '房源信息未加载', icon: 'none' })
      return
    }
    if (!login.id) {
      wx.setStorageSync('isLogin', false)
      wx.showToast({ title: '请先登录', icon: 'none' })
      wx.switchTab({ url: '/pages/userInfo/myInfo' })
      return
    }
    const detail = (e && e.detail) || {}
    const phoneCode = detail.code
    const denied = /deny|cancel/i.test(detail.errMsg || '')
    let params = {
      applyUserId: login.id,
      houseId: houseId
    }
    api.post(path.path.getRentApplyByEntity, params).then(res => {
      //如果查询出来的数据还有状态没有处理的，提示用户先处理旧申请
      if (res.data != null && (res.data.state == 0 || res.data.state == 1)) {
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
        return
      }
      // 没有手机号且用户拒绝授权：不弹空的申请框，直接说明为什么需要
      const openForm = () => this.setData({ showModal2: true })
      if (!login.mobile) {
        if (denied || !phoneCode) {
          wx.showToast({ title: '需授权手机号才能提交租房申请', icon: 'none' })
          return
        }
        // [A-C4] 原来换取失败只 console.log（生产环境还看不到），用户停在半程流程里毫无感知。
        // 现在：失败明确提示并可重试；成功才打开申请表单——表单缺手机号提交必然失败，
        // 把「打开表单」放进链路末端，避免把半截状态抛给用户。
        api.post(path.path.getUserNumber, { code: phoneCode }).then(r2 => {
          const mobile = r2 && r2.data
          if (!mobile) throw new Error('未获取到微信手机号')
          return api.post(path.path.userSave, { id: login.id, mobile: mobile }).then(() => {
            // 手机号落库后再刷新本地登录信息，避免下次进来又走一遍授权
            return api.post(path.path.getLoginData).then(r3 => {
              if (r3 && r3.data) wx.setStorageSync('loginData', r3.data)
            })
          })
        }).then(openForm).catch(err => {
          console.warn('手机号换取失败', err)
          wx.showToast({ title: '手机号获取失败，请重新授权后再申请', icon: 'none', duration: 2500 })
        })
        return
      }
      this.setData({ showModal2: true })
    }).catch(err => {
      console.log(err)
      wx.showToast({ title: '网络异常，请稍后重试', icon: 'none' })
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
    if (!this.data.endDate) {
      $Toast({ content: '请选择租房结束日期' })
      return
    }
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
      } else {
        // 后端拒绝时原来完全静默（弹窗不关、无提示），用户会以为按钮坏了
        $Toast({ content: (res && res.message) || '提交失败，请稍后重试' })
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
    // 日期/时间没选全时拼出来的是 "2026-12-12 " 这种非法时间，先拦住
    if (!this.data.viewDate || !this.data.viewTime) {
      $Toast({ content: '请选择看房日期和时间' })
      return
    }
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
      // 原来不看返回码就弹「已提交」，后端拒绝时提示与真实状态相反
      if (!res || (res.code != 200 && res.code != '200')) {
        $Toast({ content: (res && res.message) || '提交失败，请稍后重试' })
        return
      }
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
  // 点地图气泡直接调起系统地图导航（原来绑了三个不存在的方法，点了没反应）
  onMarkerTap() {
    const h = this.data.houseReource || {}
    const lat = Number(h.latitude)
    const lng = Number(h.longitude)
    if (!isFinite(lat) || !isFinite(lng)) return
    wx.openLocation({
      latitude: lat,
      longitude: lng,
      name: h.bizArea || h.address || '房源位置',
      address: [h.province, h.city, h.county, h.address].filter(Boolean).join(''),
      scale: 16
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
    // [D-02] 未登录先给明确引导：原来拿 userId=undefined 直接发收藏请求，
    // 后端拒绝后只提示「操作失败」，用户不知道是没登录还是收藏功能坏了
    const login = wx.getStorageSync('loginData') || {}
    if (!login.id) {
      wx.showToast({ title: '请先登录后再收藏', icon: 'none' })
      wx.switchTab({ url: '/pages/userInfo/myInfo' })
      return;
    }
    let userId = login.id;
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