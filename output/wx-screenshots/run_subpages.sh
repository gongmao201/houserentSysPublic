#!/bin/bash
WECHATIDE="/d/微信web开发者工具/wechatide.cmd"
PROJ="C:/Users/Administrator/Desktop/houserentSysPublicNo.85-master/houserentSysPublicNo.85-master/hrent-wechat"
SHOTDIR="C:/Users/Administrator/Desktop/houserentSysPublicNo.85-master/houserentSysPublicNo.85-master/output/wx-screenshots"
LOG="$SHOTDIR/console_errors_sub.log"

pages=(
  "pages/contract/list/list"
  "pages/contract/detail/detail"
  "pages/bill/list"
  "pages/bill/detail"
  "pages/repair/list"
  "pages/repair/submit"
  "pages/chat/list"
  "pages/chat/room"
  "pages/layout/editor/editor"
)

> "$LOG"
i=100
for pg in "${pages[@]}"; do
  name=$(echo "$pg" | tr '/' '_')
  echo "===== [$i] $pg =====" | tee -a "$LOG"
  open=$("$WECHATIDE" -c WorkBuddy simulator_open_page --project "$PROJ" --page "$pg" 2>&1)
  echo "$open" | grep -E '"success"|"error"|errorType' | head -3 | tee -a "$LOG"
  sleep 1
  shot=$("$WECHATIDE" -c WorkBuddy simulator_screenshot --project "$PROJ" --path "$SHOTDIR/${i}-${name}.png" --wait 1 2>&1)
  echo "$shot" | grep -E '"success"|imageWidth|imageHeight|"error"' | head -4 | tee -a "$LOG"
  err=$("$WECHATIDE" -c WorkBuddy get_simulator_console --project "$PROJ" --command "grep -i error" 2>&1)
  echo "CONSOLE_ERRORS: $(echo "$err" | grep -A2 '"result"' | head -3 | tr '\n' ' ')" | tee -a "$LOG"
  echo "" | tee -a "$LOG"
  i=$((i+1))
done
echo "DONE sub pages: 9" | tee -a "$LOG"
