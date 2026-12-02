import argparse
import datetime
import http.server
from pathlib import Path
import time
from urllib.parse import urlsplit


class EnvironmentServer(http.server.HTTPServer):
    stopping = False

    def get_request(self):
        connection, address = super().get_request()
        connection.settimeout(5)
        return connection, address


class EnvironmentHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        # 由响应入口统一记录，请求参数和请求体不进入日志。
        pass

    def reply(self, status, body, content_type="text/plain"):
        payload = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", f"{content_type}; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Content-Security-Policy", "frame-ancestors http://127.0.0.1:*")
        self.end_headers()
        self.wfile.write(payload)

    def respond(self):
        started = time.monotonic()
        path = urlsplit(self.path).path
        address = f"127.0.0.1:{self.server.server_port}"
        status, body, content_type = 404, "路径不存在。", "text/plain"
        if self.headers.get("Host") != address:
            status, body = 403, "请求地址无效。"
        elif self.command == "GET" and path == "/":
            status, body, content_type = 200, self.server.page, "text/html"
        elif self.command == "GET" and path == "/health":
            status, body = 200, "ok"
        elif self.command == "POST" and path == "/api/shutdown":
            if self.headers.get("Origin") == f"http://{address}":
                status, body = 200, "环境恢复工作台已退出。"
                self.server.stopping = True
            else:
                status, body = 403, "请求来源无效。"
        try:
            self.reply(status, body, content_type)
        finally:
            stamp = datetime.datetime.now().astimezone().isoformat()
            elapsed = (time.monotonic() - started) * 1000
            print(f"[请求] {stamp} {self.command} {path!r} → {status} · {elapsed:.1f} ms")

    do_GET = respond
    do_POST = respond


def main():
    parser = argparse.ArgumentParser(description="启动环境备份与恢复工作台")
    parser.add_argument("host", choices=["127.0.0.1"])
    parser.add_argument("port", type=int)
    args = parser.parse_args()
    try:
        server = EnvironmentServer((args.host, args.port), EnvironmentHandler)
    except OSError as exc:
        if getattr(exc, "winerror", None) == 10048:
            print(f"[启动] 监听端口 {args.port} 已被占用。")
            return 98
        raise
    with server:
        server.page = Path(__file__).with_name("index.html").read_text(encoding="utf-8")
        print(f"[服务] 环境备份与恢复工作台已就绪：http://{args.host}:{args.port}/")
        while not server.stopping:
            server.handle_request()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
