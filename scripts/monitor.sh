#!/bin/bash
# Sales Agent Monitor — 启动/停止脚本
PROJECT_DIR="/Volumes/文档/githubProject/sales-agent"
CHECK_INTERVAL_MIN="${CHECK_INTERVAL_MIN:-20}"
PLATFORMS="${PLATFORMS:-xianyu}"

start() {
  echo "🚀 启动监控守护进程..."
  cd "$PROJECT_DIR"
  CHECK_INTERVAL_MIN=$CHECK_INTERVAL_MIN PLATFORMS=$PLATFORMS \
    nohup node actions/monitor.js > logs/monitor.log 2>&1 &
  echo $! > "$PROJECT_DIR/session/monitor.pid"
  echo "   PID: $(cat $PROJECT_DIR/session/monitor.pid)"
  echo "   日志: $PROJECT_DIR/logs/monitor.log"
  echo "   消息: $PROJECT_DIR/logs/"
}

stop() {
  if [ -f "$PROJECT_DIR/session/monitor.pid" ]; then
    PID=$(cat "$PROJECT_DIR/session/monitor.pid")
    if kill -0 "$PID" 2>/dev/null; then
      kill "$PID" && echo "✅ 已停止 (PID: $PID)"
      rm "$PROJECT_DIR/session/monitor.pid"
    else
      echo "⚠️ 进程不存在 (PID: $PID)"
      rm "$PROJECT_DIR/session/monitor.pid"
    fi
  else
    echo "⚠️ 未找到运行中的监控进程"
  fi
}

status() {
  if [ -f "$PROJECT_DIR/session/monitor.pid" ]; then
    PID=$(cat "$PROJECT_DIR/session/monitor.pid")
    if kill -0 "$PID" 2>/dev/null; then
      echo "✅ 监控运行中 (PID: $PID)"
      echo "   最新日志:"
      tail -5 "$PROJECT_DIR/logs/monitor.log" 2>/dev/null
    else
      echo "❌ 进程已停止"
    fi
  else
    echo "❌ 未在运行"
  fi
}

case "${1:-status}" in
  start)  start ;;
  stop)   stop ;;
  status) status ;;
  restart) stop; sleep 1; start ;;
  *) echo "用法: $0 {start|stop|status|restart}" ;;
esac
