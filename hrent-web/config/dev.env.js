'use strict'
const merge = require('webpack-merge')
const prodEnv = require('./prod.env')
const env = require('./load-env')

module.exports = merge(prodEnv, {
  NODE_ENV: '"development"',
  // dev 单独声明一次，便于 `set VUE_APP_QQMAP_KEY=... && npm run dev` 直接生效；
  // 没有进程变量时读取项目根目录 .env，避免本地开发地图一直加载失败
  VUE_APP_QQMAP_KEY: JSON.stringify(env.get('VUE_APP_QQMAP_KEY'))
})
