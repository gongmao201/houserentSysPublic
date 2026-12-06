// components/empty-state · [UI-D8] 统一空态组件：插画 + 标题 + 说明 + 行动按钮
Component({
  properties: {
    // 插画 key：house | collection | message | bill
    image: { type: String, value: 'house' },
    title: { type: String, value: '暂无内容' },
    desc: { type: String, value: '' },
    actionText: { type: String, value: '' }
  },
  methods: {
    onAction() {
      this.triggerEvent('action')
    }
  }
})
