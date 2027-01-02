// components/house-card/index.js · 房源卡单一实现
// 兼容两种入参：首页装饰后的对象（_cover/_address/_sub/_tags/_isNew）
// 与接口原始对象（picList/rentType/houseType/area/province.../tagList/money）。
// 页面只负责传 item 与图片前缀，不再各自拼标题、单价与核验徽章。
Component({
  properties: {
    item: { type: Object, value: null },
    // 图片前缀：接口只回相对路径，由页面注入 app.globalData.picLocal
    picBase: { type: String, value: '' },
    // list：搜索 / 收藏；home：首页（大封面 + 两行标题 + 新上角标）
    variant: { type: String, value: 'list' }
  },

  data: {
    vm: null
  },

  observers: {
    'item, picBase, variant': function () {
      this.build()
    }
  },

  lifetimes: {
    attached() {
      // 兜底：部分基础库首帧只赋值不触发 properties observer
      this.build()
    }
  },

  methods: {
    build() {
      const h = this.data.item
      if (!h || !h.id) {
        this.setData({ vm: null })
        return
      }

      const base = this.data.picBase || ''
      const picList = h.picList || []
      const cover = h._cover || (picList.length && picList[0].url ? base + picList[0].url : '')

      const rentType = Number(h.rentType)
      const typeText = rentType === 0 ? '整租' : (rentType === 1 ? '合租' : '')
      const spec = []
      if (h.houseType) {
        spec.push(String(h.houseType).indexOf('室') > -1 ? h.houseType : h.houseType + '室')
      }
      if (h.area) spec.push(h.area + '㎡')

      // 首页给的是装饰后的短标题；其余页面按「租法 · 户型 · 面积」拼
      // 三项都缺时标题会是空串，卡片顶部留一条空白，用地址/「房源」兜底
      const title = h._address || [typeText].concat(spec).filter(Boolean).join(' · ') || h.address || '房源'
      const sub = h._sub || [h.province, h.city, h.county, h.address].filter(Boolean).join('')

      let tags = h._tags
      if (!Array.isArray(tags)) {
        tags = (h.tagList || []).map((t) => t && t.name).filter(Boolean)
      }
      tags = Array.isArray(tags) ? tags.slice(0, 3) : []

      const fen = h.moneyFen != null ? h.moneyFen : (h.money != null ? Math.round(h.money * 100) : null)
      // 主价格只回 moneyFen 时原来显示「¥/月」，价格区等于空着；统一从分换算并去掉多余的 .00
      let money = ''
      if (fen != null && !isNaN(Number(fen))) {
        const yuan = Number(fen) / 100
        money = Number.isInteger(yuan) ? String(yuan) : yuan.toFixed(2)
      } else if (h.money != null) {
        money = String(h.money)
      } else if (h.rentPrice != null) {
        money = String(h.rentPrice)
      }
      let unit = ''
      if (fen != null && h.area) {
        const per = Number(fen) / 100 / h.area
        unit = (per >= 100 ? Math.round(per) : Math.round(per * 10) / 10) + ' 元/㎡/月'
      }

      this.setData({
        vm: {
          id: h.id,
          cover,
          title,
          sub,
          tags,
          money,
          unit,
          verified: h.officialScore != null,
          // 评分徽章：首页/搜索批量回填 _rating = { score:'4.6', count:12 }
          rating: h._rating || null,
          buildTime: h.buildTime || '',
          isNew: !!h._isNew
        }
      })
    },

    onTap() {
      const vm = this.data.vm
      if (!vm) return
      this.triggerEvent('house', { id: vm.id })
    }
  }
})
