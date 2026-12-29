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

lan_ip() {
  node -e "
    const os = require('node:os');
    for (const list of Object.values(os.networkInterfaces())) {
      for (const item of list || []) {
        if (item.family === 'IPv4' && !item.internal) {
          console.log(item.address);
          process.exit(0);
        }
      }
    }
  " 2>/dev/null || true
}

LAN_IP="$(lan_ip)"

case "${1:-}" in
  '')
    echo "启动本地服务器……"
    echo "本机打开：http://localhost:8000（按 Ctrl+C 停止）"
    if [ -n "$LAN_IP" ]; then
      echo "同 Wi-Fi 手机/平板打开：http://${LAN_IP}:8000"
    fi
    exec npm start
    ;;
  relay)
    echo "启动双人联机转发服务……"
    echo "本机地址：ws://localhost:8080（按 Ctrl+C 停止）"
    if [ -n "$LAN_IP" ]; then
      echo "同 Wi-Fi 设备将自动连向：ws://${LAN_IP}:8080"
    fi
    exec npm run relay
    ;;
  *)
    echo "用法：./start.sh [relay]"
    echo "  ./start.sh        启动页面服务器"
    echo "  ./start.sh relay  启动联机转发服务"
    exit 1
    ;;
esac
