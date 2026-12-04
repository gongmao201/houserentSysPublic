'use strict'
const fs = require('fs')
const path = require('path')

/**
 * 读取项目根目录的 .env / .env.local。
 * 这个项目的前端在 hrent-web/ 下，但环境变量文件放在仓库根目录；
 * webpack 不会自动加载它，所以这里手动解析，避免地图 Key 打包成占位符。
 */
const candidates = [
  path.resolve(__dirname, '../../.env'),
  path.resolve(__dirname, '../../.env.local'),
  path.resolve(__dirname, '../.env'),
  path.resolve(__dirname, '../.env.local')
]

function parseEnv(content) {
  const result = {}
  String(content || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .forEach(line => {
      const text = line.trim()
      if (!text || text.charAt(0) === '#') return
      const normalized = text.indexOf('export ') === 0 ? text.slice(7).trim() : text
      const index = normalized.indexOf('=')
      if (index <= 0) return
      const key = normalized.slice(0, index).trim()
      let value = normalized.slice(index + 1).trim()
      if (
        (value.charAt(0) === '"' && value.charAt(value.length - 1) === '"') ||
        (value.charAt(0) === "'" && value.charAt(value.length - 1) === "'")
      ) {
        value = value.slice(1, -1)
      }
      result[key] = value
    })
  return result
}

const fileValues = {}
candidates.forEach(file => {
  if (!fs.existsSync(file)) return
  Object.assign(fileValues, parseEnv(fs.readFileSync(file, 'utf8')))
})

module.exports = {
  values: fileValues,
  get(name) {
    if (process.env[name] != null && process.env[name] !== '') {
      return process.env[name]
    }
    return fileValues[name] || ''
  }
}
