import api from '../../config/api'
import path from '../../config/path'

Page({
  data: {
    id: '',
    name: '',
    mobile: '',
    sex: '0',
    saving: false
  },

  onLoad() {
    const user = wx.getStorageSync('loginData') || {}
    this.setData({
      id: user.id || '',
      name: user.name || '',
      mobile: user.mobile || '',
      sex: user.sex || '0'
    })
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field
    this.setData({ [field]: e.detail.value })
  },

  onSexChange(e) {
    this.setData({ sex: e.detail.value })
  },

  save() {
    if (!this.data.id) {
      wx.showToast({ title: '登录状态失效，请重新登录', icon: 'none' })
      return
    }
    if (!this.data.name.trim()) {
      wx.showToast({ title: '请填写姓名', icon: 'none' })
      return
    }
    if (this.data.mobile && !/^1\d{10}$/.test(this.data.mobile)) {
      wx.showToast({ title: '手机号格式不正确', icon: 'none' })
      return
    }
    if (this.data.saving) return
    this.setData({ saving: true })
    api.post(path.path.userSave, {
      id: this.data.id,
      name: this.data.name.trim(),
      mobile: this.data.mobile,
      sex: this.data.sex
    }).then(res => {
      if (!(res.code === '200' || res.code === 200)) {
        throw new Error((res && res.message) || '保存失败')
      }
      const user = Object.assign({}, wx.getStorageSync('loginData') || {}, {
        name: this.data.name.trim(),
        mobile: this.data.mobile,
        sex: this.data.sex
      })
      wx.setStorageSync('loginData', user)
      // [D-04] 解锁写在两个分支里，不再拖一条没有兜底的 .then
      this.setData({ saving: false })
      wx.showToast({ title: '保存成功', icon: 'success' })
      setTimeout(() => wx.navigateBack(), 600)
    }).catch(err => {
      console.log(err)
      wx.showToast({ title: (err && err.message) || '保存失败', icon: 'none' })
      // [D-04] 解锁写在 catch 里，不再拖一条没有兜底的 .then
      this.setData({ saving: false })
    })
  }
})
