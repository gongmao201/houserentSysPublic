'use strict'
const merge = require('webpack-merge')
const prodEnv = require('./prod.env')

module.exports = merge(prodEnv, {
  NODE_ENV: '"development"',
  // dev 单独声明一次，便于 `set VUE_APP_QQMAP_KEY=... && npm run dev` 直接生效
  VUE_APP_QQMAP_KEY: JSON.stringify(process.env.VUE_APP_QQMAP_KEY || "")
})
