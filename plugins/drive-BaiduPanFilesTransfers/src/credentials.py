"""本地登录凭证与旧配置迁移。"""

import os
import re
import shutil
import socket
import subprocess
import tempfile
from pathlib import Path
from threading import Event, RLock, Thread
import time

import keyring

from src.constants import CONFIG_PATH


SERVICE_NAME = 'BaiduPanFilesTransfers'
ACCOUNT_NAME = 'baidu-pan-cookie'
# 目标目录历史的最大保存条数
MAX_FOLDERS = 10
CHROME_AUTHORIZATION_URL = 'chrome://inspect/#remote-debugging'
BAIDU_DISK_URL = 'https://pan.baidu.com/disk/main'


class ChromeAuthorizationError(RuntimeError):
    """已有 Chrome 未授权或授权连接不可用。"""


def existing_chrome_endpoint(port_file=None):
    """读取用户在 Chrome 授权页启用的本机 DevTools 连接。"""
    if port_file is None:
        local_app_data = Path(os.environ.get('LOCALAPPDATA', Path.home() / 'AppData' / 'Local'))
        port_file = local_app_data / 'Google' / 'Chrome' / 'User Data' / 'DevToolsActivePort'
    try:
        port_text, path = Path(port_file).read_text(encoding='utf-8').splitlines()[:2]
        port = int(port_text)
    except (OSError, ValueError, IndexError):
        raise ChromeAuthorizationError('未检测到 Chrome 授权。请在当前 Chrome 打开 chrome://inspect/#remote-debugging，启用远程调试并允许授权。') from None
    if not 1024 <= port <= 65535 or not re.fullmatch(r'/devtools/browser/[A-Za-z0-9-]+', path):
        raise ChromeAuthorizationError('Chrome 授权地址无效，请重新启用远程调试。')
    try:
        with socket.create_connection(('127.0.0.1', port), timeout=1):
            pass
    except OSError:
        raise ChromeAuthorizationError('Chrome 授权连接不可用，请确认当前 Chrome 仍在运行且远程调试已启用。') from None
    return f'ws://127.0.0.1:{port}{path}'


def open_chrome_authorization_page():
    """在当前 Chrome 打开授权页，不修改浏览器的授权设置。"""
    candidates = [
        Path(os.environ.get('PROGRAMFILES', r'C:\Program Files')) / 'Google' / 'Chrome' / 'Application' / 'chrome.exe',
        Path(os.environ.get('PROGRAMFILES(X86)', r'C:\Program Files (x86)')) / 'Google' / 'Chrome' / 'Application' / 'chrome.exe',
        Path(os.environ.get('LOCALAPPDATA', Path.home() / 'AppData' / 'Local')) / 'Google' / 'Chrome' / 'Application' / 'chrome.exe',
    ]
    chrome = next((path for path in candidates if path.is_file()), None)
    if chrome is None:
        raise ChromeAuthorizationError('未找到 Chrome，请自行在当前 Chrome 地址栏打开 chrome://inspect/#remote-debugging。')
    subprocess.Popen([str(chrome), CHROME_AUTHORIZATION_URL])


class CredentialStore:
    """使用系统凭证库保存 Cookie，普通配置只保存目录。"""

    def __init__(self, config_path=CONFIG_PATH):
        self.config_path = Path(config_path)
        self._lock = RLock()
        self._memory_cookie = None
        self.folder = ''
        self.folders = []
        self.migration_error = ''
        self._load_config()

    def _load_config(self):
        if not self.config_path.exists():
            return
        try:
            lines = self.config_path.read_text(encoding='utf-8-sig').splitlines()
        except UnicodeDecodeError:
            # 旧版按 Windows 默认编码写入，兼容含中文的目录。
            lines = self.config_path.read_text(encoding='mbcs').splitlines()
        if not lines:
            return
        if 'BAIDUID=' in lines[0] or 'BDUSS=' in lines[0]:
            self.folder = lines[1].strip() if len(lines) > 1 else ''
            try:
                existing = keyring.get_password(SERVICE_NAME, ACCOUNT_NAME)
                if not existing:
                    keyring.set_password(SERVICE_NAME, ACCOUNT_NAME, lines[0].strip())
                self._memory_cookie = existing or lines[0].strip()
                self.save_folder(self.folder)
            except Exception:
                self.migration_error = '旧 Cookie 未能迁入系统凭证库；请检查 Windows 凭证服务。'
            return
        # 新格式：首行为当前目录，其余行为历史目录（最新在前）
        self.folder = lines[0].strip()
        history = [line.strip() for line in lines[1:] if line.strip()]
        self.folders = ([self.folder] + [f for f in history if f != self.folder])[:MAX_FOLDERS] if self.folder else history[:MAX_FOLDERS]

    def get_cookie(self):
        with self._lock:
            if self._memory_cookie is not None:
                return self._memory_cookie
            return keyring.get_password(SERVICE_NAME, ACCOUNT_NAME) or ''

    def set_cookie(self, cookie):
        with self._lock:
            keyring.set_password(SERVICE_NAME, ACCOUNT_NAME, cookie)
            self._memory_cookie = cookie

    def clear_cookie(self):
        with self._lock:
            try:
                keyring.delete_password(SERVICE_NAME, ACCOUNT_NAME)
            except keyring.errors.PasswordDeleteError:
                pass
            self._memory_cookie = ''

    def save_folder(self, folder):
        """记录当前目录并更新历史（最新在前、去重、上限 10 条），原子替换旧配置。"""
        self.folder = folder
        if folder:
            history = [f for f in self.folders if f != folder]
            self.folders = ([folder] + history)[:MAX_FOLDERS]
        entries = ([self.folder] if self.folder else ['']) + [f for f in self.folders if f != self.folder]
        path = self.config_path
        temp_path = path.with_name(path.name + '.tmp')
        temp_path.write_text('\n'.join(entries) + '\n', encoding='utf-8')
        os.replace(temp_path, path)


class LoginManager:
    """接入已授权 Chrome 或独立窗口中的百度网盘会话。"""

    def __init__(self, store, validator=None):
        self.store = store
        self.validator = validator or self._validate_cookie
        self._lock = RLock()
        self._cancel = Event()
        self._state = {'status': 'checking', 'message': '正在检查登录状态'}
        self._chrome_state = {'status': 'unchecked', 'message': '已有 Chrome 登录状态：未检测'}
        self._thread = None
        self._chrome_thread = None
        self._epoch = 0
        self._chrome_epoch = 0
        Thread(target=self._check_saved, args=(self._epoch,), daemon=True).start()

    @staticmethod
    def _validate_cookie(cookie):
        from src.network import Network

        if not cookie or not cookie.isascii():
            return False
        network = Network()
        network.headers['Cookie'] = cookie
        try:
            token = network.get_bdstoken()
            return isinstance(token, str) and bool(token)
        except Exception:
            return False
        finally:
            network.s.close()

    def _set_state(self, status, message):
        with self._lock:
            self._state = {'status': status, 'message': message}

    def _publish(self, epoch, status, message):
        with self._lock:
            if epoch == self._epoch:
                self._state = {'status': status, 'message': message}

    def status(self):
        with self._lock:
            return self._state.copy()

    def chrome_status(self):
        with self._lock:
            return self._chrome_state.copy()

    def _publish_chrome(self, epoch, status, message):
        with self._lock:
            if epoch == self._chrome_epoch:
                self._chrome_state = {'status': status, 'message': message}

    def mark_expired(self):
        self._set_state('expired', '登录已失效，请重新登录')

    def _check_saved(self, epoch):
        try:
            cookie = self.store.get_cookie()
            if not cookie:
                self._publish(epoch, 'disconnected', '尚未登录')
            elif self.validator(cookie):
                self._publish(epoch, 'connected', '已连接百度网盘')
            else:
                self._publish(epoch, 'expired', '登录已失效，请重新登录')
        except Exception:
            self._publish(epoch, 'error', '读取系统凭证失败')

    def start_browser(self):
        with self._lock:
            if ((self._thread and self._thread.is_alive()) or
                    (self._chrome_thread and self._chrome_thread.is_alive())):
                raise ValueError('已有登录或检测操作正在进行')
            self._cancel = Event()
            self._epoch += 1
            epoch = self._epoch
            self._state = {'status': 'waiting', 'message': '请在打开的浏览器中完成百度登录'}
            self._thread = Thread(target=self._browser_worker, args=(epoch, self._cancel), daemon=True)
            self._thread.start()

    def start_existing_browser(self):
        with self._lock:
            if ((self._thread and self._thread.is_alive()) or
                    (self._chrome_thread and self._chrome_thread.is_alive())):
                raise ValueError('已有登录或检测操作正在进行')
            self._cancel = Event()
            self._epoch += 1
            self._chrome_epoch += 1
            epoch, chrome_epoch = self._epoch, self._chrome_epoch
            self._state = {'status': 'waiting', 'message': '正在接入已有 Chrome，请在需要时完成百度登录'}
            self._chrome_state = {'status': 'checking', 'message': '正在检测已有 Chrome 的百度登录'}
            self._thread = Thread(target=self._existing_browser_worker,
                                  args=(epoch, chrome_epoch, self._cancel), daemon=True)
            self._thread.start()

    def check_existing_browser(self):
        """只检测已有 Chrome 的百度登录，不保存凭证或打开标签页。"""
        with self._lock:
            if ((self._thread and self._thread.is_alive()) or
                    (self._chrome_thread and self._chrome_thread.is_alive())):
                raise ValueError('已有登录或检测操作正在进行')
            self._chrome_epoch += 1
            epoch = self._chrome_epoch
            self._chrome_state = {'status': 'checking', 'message': '正在检测已有 Chrome 的百度登录'}
            self._chrome_thread = Thread(target=self._chrome_check_worker, args=(epoch,), daemon=True)
            self._chrome_thread.start()

    def _chrome_check_worker(self, epoch):
        from playwright.sync_api import sync_playwright

        stage = '连接 Chrome'
        try:
            endpoint = existing_chrome_endpoint()
            with sync_playwright() as playwright:
                browser = playwright.chromium.connect_over_cdp(endpoint, timeout=30000, no_defaults=True)
                try:
                    if not browser.contexts:
                        raise ChromeAuthorizationError('已连接 Chrome，但未找到可用浏览器窗口。')
                    stage = '读取百度会话'
                    cookies = browser.contexts[0].cookies(BAIDU_DISK_URL)
                    cookie = '; '.join(f"{item['name']}={item['value']}" for item in cookies)
                    stage = '验证百度登录'
                    if cookie and self.validator(cookie):
                        self._publish_chrome(epoch, 'logged_in', '已有 Chrome 已登录百度网盘，可点击「接入已有 Chrome」')
                    else:
                        self._publish_chrome(epoch, 'not_logged_in', '已有 Chrome 未检测到有效百度网盘登录，请先在 Chrome 登录后重试')
                finally:
                    try:
                        browser.close()
                    except Exception:
                        pass
        except ChromeAuthorizationError as error:
            self._publish_chrome(epoch, 'authorization_required', str(error))
        except Exception as error:
            if stage == '连接 Chrome' and type(error).__name__ == 'TimeoutError':
                self._publish_chrome(epoch, 'connection_timeout',
                                     '已发现 Chrome 调试端口，但接管超时。请允许 Chrome 弹出的授权提示，或重新启用远程调试后重试')
            else:
                self._publish_chrome(epoch, 'error', f'{stage}失败，请检查 Chrome 远程调试授权和网络连接')

    def open_existing_authorization_page(self):
        open_chrome_authorization_page()

    def cancel(self):
        self._cancel.set()

    def _accept_cookie(self, epoch, cancel, cookie):
        with self._lock:
            if cancel.is_set() or epoch != self._epoch:
                return False
            self.store.set_cookie(cookie)
            self._state = {'status': 'connected', 'message': '已连接百度网盘'}
            self._chrome_state = {'status': 'logged_in', 'message': '已有 Chrome 已登录百度网盘'}
            return True

    def _existing_browser_worker(self, epoch, chrome_epoch, cancel):
        from playwright.sync_api import sync_playwright

        browser = None
        page = None
        try:
            endpoint = existing_chrome_endpoint()
            with sync_playwright() as playwright:
                browser = playwright.chromium.connect_over_cdp(endpoint, timeout=30000, no_defaults=True)
                try:
                    if not browser.contexts:
                        raise ChromeAuthorizationError('已连接 Chrome，但未找到可用浏览器窗口。')
                    context = browser.contexts[0]
                    last_cookie = ''
                    deadline = time.monotonic() + 300
                    while time.monotonic() < deadline and not cancel.is_set():
                        cookies = context.cookies(BAIDU_DISK_URL)
                        cookie = '; '.join(f"{item['name']}={item['value']}" for item in cookies)
                        if cookie and cookie != last_cookie:
                            last_cookie = cookie
                            if self.validator(cookie):
                                if not self._accept_cookie(epoch, cancel, cookie):
                                    self._publish(epoch, 'cancelled', '已取消接管')
                                return
                        if page is None:
                            self._publish_chrome(chrome_epoch, 'not_logged_in',
                                                 '已有 Chrome 未检测到有效百度网盘登录，请在新开的标签页登录')
                        if cancel.is_set():
                            break
                        if page is None:
                            page = context.new_page()
                            page.goto(BAIDU_DISK_URL, wait_until='domcontentloaded', timeout=30000)
                        cancel.wait(2)
                    self._publish(epoch, 'cancelled' if cancel.is_set() else 'expired',
                                  '已取消接管' if cancel.is_set() else '等待百度登录超时，请重试')
                finally:
                    try:
                        if page is not None and not page.is_closed():
                            page.close()
                    finally:
                        try:
                            browser.close()
                        except Exception:
                            pass
        except ChromeAuthorizationError as error:
            self._publish_chrome(chrome_epoch, 'authorization_required', str(error))
            self._publish(epoch, 'cancelled' if cancel.is_set() else 'error',
                          '已取消接管' if cancel.is_set() else str(error))
        except Exception as error:
            timed_out = type(error).__name__ == 'TimeoutError'
            message = ('Chrome 接管超时，请允许 Chrome 的授权提示，或重新启用远程调试后重试'
                       if timed_out else '无法接入已有 Chrome，请检查远程调试授权后重试')
            self._publish_chrome(chrome_epoch, 'connection_timeout' if timed_out else 'error', message)
            self._publish(epoch, 'cancelled' if cancel.is_set() else 'error',
                          '已取消接管' if cancel.is_set() else message)

    def _browser_worker(self, epoch, cancel):
        from playwright.sync_api import sync_playwright

        profile = None
        try:
            profile = Path(tempfile.mkdtemp(prefix='baidupan-login-'))
            with sync_playwright() as playwright:
                context = playwright.chromium.launch_persistent_context(
                    str(profile), channel='chrome', headless=False, accept_downloads=False
                )
                try:
                    page = context.pages[0] if context.pages else context.new_page()
                    page.goto('https://pan.baidu.com/disk/main', wait_until='domcontentloaded', timeout=30000)
                    last_cookie = ''
                    deadline = time.monotonic() + 300
                    while time.monotonic() < deadline and not cancel.is_set():
                        cookies = context.cookies('https://pan.baidu.com/disk/main')
                        cookie = '; '.join(f"{item['name']}={item['value']}" for item in cookies)
                        if cookie and cookie != last_cookie:
                            last_cookie = cookie
                            if self.validator(cookie):
                                with self._lock:
                                    if cancel.is_set() or epoch != self._epoch:
                                        return
                                    self.store.set_cookie(cookie)
                                    self._state = {'status': 'connected', 'message': '已连接百度网盘'}
                                return
                        cancel.wait(2)
                    if cancel.is_set():
                        self._publish(epoch, 'cancelled', '已取消登录')
                    else:
                        self._publish(epoch, 'expired', '登录等待超时，请重试')
                finally:
                    context.close()
        except Exception:
            if cancel.is_set():
                self._publish(epoch, 'cancelled', '已取消登录')
            else:
                self._publish(epoch, 'error', '无法完成浏览器登录，请尝试手动输入 Cookie')
        finally:
            if profile:
                shutil.rmtree(profile, ignore_errors=True)

    def set_manual(self, cookie):
        cookie = ''.join(cookie.split())
        if not cookie:
            raise ValueError('Cookie 不能为空')
        with self._lock:
            if self._thread and self._thread.is_alive():
                raise ValueError('请先取消浏览器登录')
            self._epoch += 1
            epoch = self._epoch
            self._state = {'status': 'checking', 'message': '正在验证 Cookie'}
        Thread(target=self._manual_worker, args=(cookie, epoch), daemon=True).start()

    def _manual_worker(self, cookie, epoch):
        if not self.validator(cookie):
            self._publish(epoch, 'expired', 'Cookie 无效或已过期')
            return
        try:
            with self._lock:
                if epoch != self._epoch:
                    return
                self.store.set_cookie(cookie)
                self._state = {'status': 'connected', 'message': '已连接百度网盘'}
        except Exception:
            self._publish(epoch, 'error', '无法写入系统凭证库')

    def logout(self):
        with self._lock:
            self._epoch += 1
            self._cancel.set()
            self.store.clear_cookie()
            self._state = {'status': 'disconnected', 'message': '已断开连接'}
