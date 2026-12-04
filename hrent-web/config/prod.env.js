'use strict'
const env = require('./load-env')

module.exports = {
  NODE_ENV: '"production"',
  // 腾讯地图 key：优先进程环境，其次项目根目录 .env；构建后不再回退到占位符
  VUE_APP_QQMAP_KEY: JSON.stringify(env.get('VUE_APP_QQMAP_KEY'))
}
