"""仅本机访问的 WebUI 与任务 API。"""

import secrets
import socket
import threading
import time
import webbrowser
from pathlib import Path

from flask import Flask, jsonify, render_template, request, send_file
from werkzeug.serving import ThreadedWSGIServer, WSGIRequestHandler

from src.operations import TaskRequest, preview_links


WEB_HOST = '127.0.0.1'
WEB_PORT = 8765
WEB_URL = f'http://{WEB_HOST}:{WEB_PORT}'


def web_authority(port):
    return WEB_HOST if port == 80 else f'{WEB_HOST}:{port}'


class WebRequestHandler(WSGIRequestHandler):
    def log_request(self, code='-', size='-'):
        # 健康轮询频繁，保留失败请求即可。
        if getattr(self, 'path', '').partition('?')[0] != '/api/health' or str(code) != '200':
            super().log_request(code, size)


class LoopbackServer(ThreadedWSGIServer):
    allow_reuse_address = False

    def server_bind(self):
        # Windows 的地址复用允许两个程序绑定同一个端口。
        if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def create_app(manager, login, store, instance=None, schedule_shutdown=None):
    root = Path(__file__).resolve().parent.parent
    app = Flask(__name__, template_folder=str(root / 'web' / 'templates'),
                static_folder=str(root / 'web' / 'static'))
    csrf_token = secrets.token_urlsafe(32)
    app.config['WEB_PORT'] = WEB_PORT

    @app.before_request
    def check_local_request():
        authority = web_authority(app.config['WEB_PORT'])
        if request.host not in {authority, f"{WEB_HOST}:{app.config['WEB_PORT']}"}:
            return jsonify(error='请求地址无效'), 403
        if request.endpoint == 'workbench_shutdown':
            # 网页保留 Origin / CSRF 检查。控制接口单独验证启动时生成的令牌。
            supplied = request.headers.get('Authorization', '')
            if (not instance or not instance.token or request.headers.get('Origin') or
                    not secrets.compare_digest(supplied.encode(), f'Bearer {instance.token}'.encode())):
                return jsonify(error='工作台身份验证失败'), 403
            return
        if request.method != 'GET':
            if request.headers.get('Origin') != f'http://{authority}' or request.headers.get('X-CSRF-Token') != csrf_token:
                return jsonify(error='请求未通过本地来源验证'), 403

    @app.after_request
    def protect_response(response):
        response.headers['Cache-Control'] = 'no-store'
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['Content-Security-Policy'] = "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors http://127.0.0.1:1421"
        return response

    @app.get('/')
    def index():
        return render_template('index.html', csrf_token=csrf_token)

    @app.get('/api/health')
    def health():
        if not instance:
            return jsonify(error='未登记运行实例'), 404
        task_status, stopping = manager.lifecycle()
        return jsonify(**instance.descriptor(app.config['WEB_PORT']),
                       task_status=task_status, stopping=stopping)

    @app.post('/api/workbench/shutdown')
    def workbench_shutdown():
        return jsonify(waiting=schedule_shutdown()), 202

    @app.post('/api/shutdown')
    def browser_shutdown():
        return jsonify(waiting=schedule_shutdown()), 202

    @app.get('/help')
    def help_page():
        return render_template('help.html')

    @app.get('/favicon.ico')
    def favicon():
        return send_file(root / 'BaiduPanFilesTransfers.ico', mimetype='image/x-icon')

    @app.get('/api/session')
    def session():
        return jsonify(login=login.status(), chrome=login.chrome_status(), folder=store.folder,
                       folders=store.folders)

    @app.post('/api/login/browser')
    def browser_login():
        try:
            login.start_browser()
            return jsonify(login=login.status())
        except ValueError as error:
            return jsonify(error=str(error)), 409

    @app.post('/api/login/chrome')
    def existing_chrome_login():
        try:
            login.start_existing_browser()
            return jsonify(login=login.status())
        except ValueError as error:
            return jsonify(error=str(error)), 409

    @app.post('/api/login/chrome/check')
    def check_existing_chrome_login():
        try:
            login.check_existing_browser()
            return jsonify(chrome=login.chrome_status())
        except ValueError as error:
            return jsonify(error=str(error)), 409

    @app.post('/api/login/chrome/authorization')
    def open_chrome_authorization():
        try:
            login.open_existing_authorization_page()
            return jsonify(message='已在 Chrome 打开远程调试授权页')
        except RuntimeError as error:
            return jsonify(error=str(error)), 400

    @app.post('/api/login/cancel')
    def cancel_login():
        login.cancel()
        return jsonify(login=login.status())

    @app.post('/api/login/manual')
    def manual_login():
        try:
            login.set_manual((request.get_json(silent=True) or {}).get('cookie', ''))
            return jsonify(login=login.status())
        except ValueError as error:
            return jsonify(error=str(error)), 400

    @app.post('/api/login/logout')
    def logout():
        login.logout()
        return jsonify(login=login.status())

    @app.post('/api/links/preview')
    def preview():
        result = preview_links((request.get_json(silent=True) or {}).get('links', ''))
        return jsonify(count=result['count'], invalid=result['invalid'], duplicates=result['duplicates'])

    @app.get('/api/tasks/current')
    def current_task():
        return jsonify(task=manager.snapshot())

    @app.post('/api/tasks')
    def create_task():
        data = request.get_json(silent=True) or {}
        try:
            task_id = manager.start(TaskRequest(
                mode=data.get('mode', 'transfer'), folder=data.get('folder', ''),
                links=data.get('links', ''), trust_env=bool(data.get('trust_env')),
                custom_mode=bool(data.get('custom_mode')), expiry=data.get('expiry', '7 天'),
                password=data.get('password', '1234'),
                random_password=bool(data.get('random_password'))
            ))
            return jsonify(id=task_id), 202
        except RuntimeError as error:
            return jsonify(error=str(error)), 409
        except (ValueError, TypeError) as error:
            return jsonify(error=str(error)), 400

    @app.get('/api/tasks/<task_id>')
    def task_detail(task_id):
        task = manager.snapshot()
        return (jsonify(task=task) if task and task['id'] == task_id
                else (jsonify(error='任务不存在'), 404))

    @app.post('/api/tasks/<task_id>/<action>')
    def change_task(task_id, action):
        try:
            if action == 'pause':
                manager.pause(task_id)
            elif action == 'resume':
                manager.resume(task_id)
            else:
                return jsonify(error='不支持的操作'), 404
            return jsonify(task=manager.snapshot())
        except ValueError as error:
            return jsonify(error=str(error)), 409

    return app


class WebServer:
    """桌面端后台启动，Web 模式可直接阻塞运行。"""

    def __init__(self, manager, login, store, instance=None):
        self.manager = manager
        self.login = login
        self.instance = instance
        self.app = create_app(manager, login, store, instance, self.schedule_shutdown)
        self.server = None
        self.thread = None
        self.shutdown_thread = None
        self.shutdown_lock = threading.Lock()

    def bind(self, port):
        try:
            self.server = LoopbackServer(WEB_HOST, port, self.app, handler=WebRequestHandler)
        except SystemExit as error:
            # Werkzeug 将绑定失败转换成 SystemExit，入口使用统一的错误状态。
            raise OSError(f'无法绑定 WebUI 端口 {port}') from error
        bound_port = self.server.server_port
        self.app.config['WEB_PORT'] = bound_port
        if self.instance:
            self.instance.publish(bound_port)
        return f'http://{web_authority(bound_port)}'

    def start(self):
        self.bind(WEB_PORT)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def run(self, open_browser=False, port=None):
        url = self.bind(WEB_PORT if port is None else port)
        # 端口绑定成功后再开浏览器，避免启动失败时打开无效页面
        if open_browser:
            webbrowser.open(url)
        try:
            self.server.serve_forever()
        finally:
            self.server.server_close()

    def schedule_shutdown(self):
        with self.shutdown_lock:
            waiting = self.manager.request_shutdown()
            if not self.shutdown_thread:
                self.shutdown_thread = threading.Thread(target=self.stop_when_idle, daemon=True)
                self.shutdown_thread.start()
            return waiting

    def stop_when_idle(self):
        while self.manager.lifecycle()[0] in {'running', 'paused'}:
            time.sleep(0.25)
        self.login.cancel()
        self.stop()

    def stop(self):
        if self.server:
            self.server.shutdown()
