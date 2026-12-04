// custom-tab-bar/index.js · 自定义 tabBar（房东/管理员不显示「AI 选房」）
const TABS = [
  { pagePath: '/pages/index/index', text: '首页', icon: 'icon_home', iconOn: 'icon_home_select' },
  { pagePath: '/pages/ai/recommend', text: 'AI 选房', icon: 'icon_ai', iconOn: 'icon_ai_select', tenantOnly: true },
  { pagePath: '/pages/userInfo/message/message', text: '消息', icon: 'icon_message', iconOn: 'icon_message_select' },
  { pagePath: '/pages/userInfo/myInfo', text: '我的', icon: 'icon_my', iconOn: 'icon_my_select' }
]

Component({
  data: {
    list: [],
    current: ''
  },

  lifetimes: {
    attached() {
      this.sync(this.data.current || '/pages/index/index')
    }
  },

  pageLifetimes: {
    show() {
      // 每次回到 tab 页时重算，保证切换账号后立即生效
      this.sync(this.data.current)
    }
  },

  methods: {
    // 租客角色 0 能看到 AI 选房；房东 1 / 管理员 2 不显示
    isTenant() {
      const user = wx.getStorageSync('loginData') || {}
      return Number(user.role) !== 1 && Number(user.role) !== 2
    },

    // path：当前页路径；不传则沿用上一次
    sync(path) {
      const current = path || this.data.current || '/pages/index/index'
      const tenant = this.isTenant()
      const list = TABS
        .filter((t) => !(t.tenantOnly && !tenant))
        .map((t) => Object.assign({}, t, {
          src: (t.pagePath === current ? t.iconOn : t.icon) + '.png'
        }))
      this.setData({ list, current })
    },

    switchTab(e) {
      const path = e.currentTarget.dataset.path
      if (!path || path === this.data.current) return
      wx.switchTab({ url: path })
    }
  }
})
