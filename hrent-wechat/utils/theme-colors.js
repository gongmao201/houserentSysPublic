/* 由 scripts/gen-wechat-theme.py 从 design/tokens.json 生成，请勿手工修改 */
/* JS 侧色值（canvas / wx.showModal confirmColor 等用不了 CSS 变量的场景）；rgba(hex, a) 由主色派生透明色 */
function rgba(hex, alpha) {
  var h = String(hex || '').replace('#', '')
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]
  var r = parseInt(h.slice(0, 2), 16)
  var g = parseInt(h.slice(2, 4), 16)
  var b = parseInt(h.slice(4, 6), 16)
  return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + alpha + ')'
}
module.exports = {
  "brandPrimary": "#0B6EF8",
  "brandPrimaryHover": "#0958D9",
  "brandPrimarySoft": "rgba(11, 110, 248, 0.08)",
  "brandPrimaryInk": "#0958D9",
  "brandAccent": "#D97706",
  "brandAccentSoft": "rgba(217, 119, 6, 0.10)",
  "brandAccentInk": "#C2410C",
  "brandWarm": "#FF7A45",
  "brandWarmSoft": "rgba(255, 122, 69, 0.10)",
  "colorPrice": "#C2410C",
  "colorSuccess": "#22C55E",
  "colorWarning": "#F59E0B",
  "colorDanger": "#EF4444",
  "colorInfo": "#64748B",
  "colorSuccessSoft": "#F0F9EB",
  "colorSuccessBorder": "#D9F0D3",
  "colorSuccessText": "#25703A",
  "colorWarningSoftBg": "#FFF7E6",
  "colorWarningText": "#8A5200",
  "colorDangerText": "#C0392B",
  "colorDangerSoft": "#FEF0F0",
  "colorDangerBorder": "#FADBD8",
  "bgPage": "#F5F7FA",
  "bgCard": "#FFFFFF",
  "bgSunken": "#F9FAFB",
  "bgInverse": "#0F172A",
  "textPrimary": "#1F2937",
  "textSecondary": "#4B5563",
  "textMuted": "#667085",
  "textSubtle": "#6B7280",
  "textBody": "#374151",
  "textFaint": "#667085",
  "textInverse": "#FFFFFF",
  "borderBase": "#E5E7EB",
  "borderHairline": "#EDF1F7",
  "overlayMask": "rgba(15, 23, 42, 0.45)",
  "brandDanger": "#C0392B",
  "rgba": rgba
}
