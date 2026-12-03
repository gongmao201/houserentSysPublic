'use strict'
module.exports = {
  NODE_ENV: '"production"',
  // 腾讯地图 key：构建时由进程环境注入，未设置则为空串（config.js 回退到占位符）
  VUE_APP_QQMAP_KEY: JSON.stringify(process.env.VUE_APP_QQMAP_KEY || "")
}
