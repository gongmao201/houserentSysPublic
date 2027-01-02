#!/bin/bash
# 逐页打开 + 截图 + 抓 console error
WECHATIDE="/d/微信web开发者工具/wechatide.cmd"
PROJ="C:/Users/Administrator/Desktop/houserentSysPublicNo.85-master/houserentSysPublicNo.85-master/hrent-wechat"
SHOTDIR="C:/Users/Administrator/Desktop/houserentSysPublicNo.85-master/houserentSysPublicNo.85-master/output/wx-screenshots"
LOG="$SHOTDIR/console_errors.log"

pages=(
  "pages/index/index"
  "pages/ai/recommend"
  "pages/userInfo/myInfo"
  "pages/index/search/search"
  "pages/index/houseInfo/houseInfo"
  "pages/apply/apply"
  "pages/userInfo/changeMyInfo"
  "pages/apply/handle/handleViewApply"
  "pages/userInfo/message/message"
  "pages/userInfo/manageLogin/login"
  "pages/apply/handle/handleRentApply"
  "pages/userInfo/collection/collection"
  "pages/userInfo/renting/renting"
  "pages/userInfo/viewed/viewed"
  "pages/index/hotRank/hotRank"
  "pages/userInfo/agreement"
  "pages/preview3d/webview"
)

> "$LOG"
i=0
for pg in "${pages[@]}"; do
  name=$(echo "$pg" | tr '/' '_')
  echo "===== [$i] $pg =====" | tee -a "$LOG"
  open=$("$WECHATIDE" -c WorkBuddy simulator_open_page --project "$PROJ" --page "$pg" 2>&1)
  echo "$open" | grep -E '"success"|"error"|errorType' | head -3 | tee -a "$LOG"
  sleep 1
  shot=$("$WECHATIDE" -c WorkBuddy simulator_screenshot --project "$PROJ" --path "$SHOTDIR/${i}-${name}.png" --wait 1 2>&1)
  echo "$shot" | grep -E '"success"|imageWidth|imageHeight|"error"' | head -4 | tee -a "$LOG"
  err=$("$WECHATIDE" -c WorkBuddy get_simulator_console --project "$PROJ" --command "grep -i error" 2>&1)
  # 提取 result 字符串（可能为 ""）
  echo "CONSOLE_ERRORS: $(echo "$err" | grep -A2 '"result"' | head -3 | tr '\n' ' ')" | tee -a "$LOG"
  echo "" | tee -a "$LOG"
  i=$((i+1))
done
echo "DONE main pages: $i" | tee -a "$LOG"
