import api from '../../../config/api'
import path from '../../../config/path'

Page({
  data: {
    loginName: '',
    password: '',
    saving: false
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field
    this.setData({ [field]: e.detail.value })
  },

  submit() {
    if (!this.data.loginName.trim() || !this.data.password) {
      wx.showToast({ title: '请输入账号和密码', icon: 'none' })
      return
    }
    if (this.data.saving) return
    this.setData({ saving: true })
    api.post(path.path.login, {
      loginName: this.data.loginName.trim(),
      password: this.data.password
    }).then(res => {
      const token = res && res.data
      if (!(res.code === '200' || res.code === 200) || !token) {
        throw new Error((res && res.message) || '账号或密码错误')
      }
      wx.setStorageSync('token', token)
      return api.post(path.path.getLoginData, {})
    }).then(res => {
      const user = res && res.data
      if (!(res.code === '200' || res.code === 200) || !user) {
        throw new Error((res && res.message) || '获取用户信息失败')
      }
      wx.setStorageSync('loginData', user)
      wx.setStorageSync('isLogin', true)
      wx.showToast({ title: '登录成功', icon: 'success' })
      setTimeout(() => {
        wx.switchTab({ url: '/pages/userInfo/myInfo' })
      }, 600)
    }).catch(err => {
      console.log(err)
      wx.showToast({ title: (err && err.message) || '登录失败', icon: 'none' })
      this.setData({ saving: false })
    })
  }
})
