// userInfo/agreement.js · 隐私政策与用户协议
Page({
  data: {
    active: 'privacy',
    tabs: [
      { key: 'privacy', label: '隐私政策' },
      { key: 'terms', label: '用户协议' }
    ]
  },

  onSwitch(e) {
    this.setData({ active: e.currentTarget.dataset.k })
  }
})
