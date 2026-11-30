#!/bin/sh
# 小小棋手一键启动脚本
# ./start.sh        启动页面服务器，浏览器打开 http://localhost:8000
# ./start.sh relay  启动双人联机转发服务（默认 ws://localhost:8080）
set -e
cd "$(dirname "$0")"

if [ ! -d node_modules ]; then
  echo "首次运行，先安装依赖……"
  npm ci
fi

case "${1:-}" in
  '')
    echo "启动本地服务器……"
    echo "浏览器打开 http://localhost:8000（按 Ctrl+C 停止）"
    exec npm start
    ;;
  relay)
    echo "启动双人联机转发服务……"
    echo "页面里使用 ws://localhost:8080（按 Ctrl+C 停止）"
    exec npm run relay
    ;;
  *)
    echo "用法：./start.sh [relay]"
    echo "  ./start.sh        启动页面服务器"
    echo "  ./start.sh relay  启动联机转发服务"
    exit 1
    ;;
esac
