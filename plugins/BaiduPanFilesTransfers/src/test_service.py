"""统一任务服务和本地 API 的离线验收。"""

import re
import sys
import threading
import time
from contextlib import nullcontext
from types import SimpleNamespace

import pytest

from src.credentials import ChromeAuthorizationError, CredentialStore, LoginManager, existing_chrome_endpoint
from src.operations import TaskManager, TaskRequest, preview_links
from src.web import create_app


LINK = 'https://pan.baidu.com/s/1nvBwS25lENYceUu3OMH4tg?pwd=abcd'
RESPONSE = '"shareid":12345,"share_uk":"67890","fs_id":111,"isdir":0,"server_filename":"资料.zip","'


class FakeStore:
    folder = ''
    folders = []

    def __init__(self, cookie='BAIDUID=fake;BDUSS=fake'):
        self.cookie = cookie

    def get_cookie(self):
        return self.cookie

    def set_cookie(self, cookie):
        self.cookie = cookie

    def clear_cookie(self):
        self.cookie = ''

    def save_folder(self, folder):
        self.folder = folder


class FakeLogin:
    def __init__(self):
        self.value = 'connected'
        self.chrome_value = 'unchecked'

    def status(self):
        return {'status': self.value, 'message': '已连接'}

    def chrome_status(self):
        return {'status': self.chrome_value, 'message': 'Chrome 状态'}

    def mark_expired(self):
        self.value = 'expired'

    def start_existing_browser(self):
        self.value = 'waiting'

    def check_existing_browser(self):
        self.chrome_value = 'checking'

    def open_existing_authorization_page(self):
        self.authorization_opened = True


class FakeNetwork:
    last = None

    def __init__(self):
        FakeNetwork.last = self
        self.headers = {}
        self.s = self
        self.trust_env = False
        self.transfers = []
        self.shares = []
        self.bdstoken = ''

    def close(self):
        pass

    def get_bdstoken(self):
        return 'token'

    def get_dir_list(self, folder):
        if folder == '/source':
            return [{'server_filename': '资料.zip', 'fs_id': 111}]
        return []

    def create_dir(self, folder):
        return 0

    def verify_pass_code(self, url, password):
        return 'randsk' if password == 'abcd' else -9

    def get_transfer_params(self, url):
        return RESPONSE

    def transfer_file(self, result, folder):
        self.transfers.append(folder)
        return 0

    def create_share(self, fs_id, expiry, password):
        self.shares.append((fs_id, expiry, password))
        return 'https://pan.baidu.com/s/new'


def wait_task(manager):
    for _ in range(80):
        task = manager.snapshot()
        if task and task['status'] in {'completed', 'failed'}:
            return task
        time.sleep(0.02)
    pytest.fail('任务未在预期时间完成')


def test_preview_links_and_transfer():
    preview = preview_links(LINK + '\n' + LINK + '\n无效内容')
    assert preview['count'] == 2
    assert preview['duplicates'] == [2]
    assert preview['invalid'] == [3]
    manager = TaskManager(FakeStore(), FakeLogin(), FakeNetwork)
    manager.start(TaskRequest(mode='transfer', folder='课程', links=LINK + '\n' + LINK))
    task = wait_task(manager)
    assert task['status'] == 'completed'
    assert [item['status'] for item in task['items']] == ['success', 'skipped']
    assert FakeNetwork.last.transfers == ['课程']


def test_custom_folder_and_invalid_path():
    manager = TaskManager(FakeStore(), FakeLogin(), FakeNetwork)
    with pytest.raises(ValueError, match='路径段'):
        manager.start(TaskRequest(mode='transfer', folder='../越界', links=LINK))
    manager.start(TaskRequest(mode='transfer', folder='课程', links='资料 ' + LINK, custom_mode=True))
    assert wait_task(manager)['items'][0]['status'] == 'success'
    assert FakeNetwork.last.transfers == ['课程/资料']


def test_check_and_share():
    manager = TaskManager(FakeStore(), FakeLogin(), FakeNetwork)
    manager.start(TaskRequest(mode='check', links=LINK))
    assert wait_task(manager)['items'][0]['status'] == 'success'
    assert FakeNetwork.last.transfers == []
    manager.start(TaskRequest(mode='share', folder='source', expiry='7 天', password='1234'))
    task = wait_task(manager)
    assert task['items'][0]['message'].endswith('?pwd=1234')
    assert FakeNetwork.last.shares == [(111, 7, '1234')]


def test_pause_and_resume_between_links():
    entered, release = threading.Event(), threading.Event()

    class SlowNetwork(FakeNetwork):
        def get_transfer_params(self, url):
            if not entered.is_set():
                entered.set()
                release.wait(timeout=2)
            return RESPONSE

    manager = TaskManager(FakeStore(), FakeLogin(), SlowNetwork)
    second = 'https://pan.baidu.com/s/1EFCrmlh0rhnWy8pi9uhkyA'
    task_id = manager.start(TaskRequest(mode='check', links=LINK + '\n' + second))
    assert entered.wait(timeout=2)
    manager.pause(task_id)
    release.set()
    time.sleep(0.2)
    assert manager.snapshot()['status'] == 'paused'
    assert manager.snapshot()['completed'] == 1
    manager.resume(task_id)
    assert wait_task(manager)['completed'] == 2


def test_web_api_rejects_cross_origin_and_never_returns_cookie():
    store, login = FakeStore(), FakeLogin()
    manager = TaskManager(store, login, FakeNetwork)
    client = create_app(manager, login, store).test_client()
    page = client.get('/', base_url='http://127.0.0.1:8765').get_data(as_text=True)
    token = re.search(r'name="csrf-token" content="([^"]+)"', page).group(1)
    response = client.post('/api/tasks', base_url='http://127.0.0.1:8765', json={'mode': 'check', 'links': LINK})
    assert response.status_code == 403
    headers = {'Origin': 'http://127.0.0.1:8765', 'X-CSRF-Token': token}
    response = client.post('/api/tasks', base_url='http://127.0.0.1:8765',
                           headers=headers, json={'mode': 'check', 'links': LINK})
    assert response.status_code == 202
    wait_task(manager)
    response = client.get('/api/tasks/current', base_url='http://127.0.0.1:8765')
    assert response.json['task']['status'] == 'completed'
    assert 'BAIDUID' not in response.get_data(as_text=True)


def test_existing_chrome_api_requires_local_csrf():
    store, login = FakeStore(), FakeLogin()
    client = create_app(TaskManager(store, login, FakeNetwork), login, store).test_client()
    base_url = 'http://127.0.0.1:8765'
    assert client.post('/api/login/chrome', base_url=base_url).status_code == 403
    page = client.get('/', base_url=base_url).get_data(as_text=True)
    token = re.search(r'name="csrf-token" content="([^"]+)"', page).group(1)
    headers = {'Origin': base_url, 'X-CSRF-Token': token}
    response = client.post('/api/login/chrome/authorization', base_url=base_url, headers=headers)
    assert response.status_code == 200
    assert login.authorization_opened
    response = client.post('/api/login/chrome', base_url=base_url, headers=headers)
    assert response.status_code == 200
    assert response.json['login']['status'] == 'waiting'
    assert 'BAIDUID' not in response.get_data(as_text=True)
    response = client.post('/api/login/chrome/check', base_url=base_url, headers=headers)
    assert response.status_code == 200
    assert response.json['chrome']['status'] == 'checking'
    assert 'BAIDUID' not in client.get('/api/session', base_url=base_url).get_data(as_text=True)


def test_manual_login_api_does_not_return_cookie():
    store = FakeStore(cookie='')
    login = LoginManager(store, validator=lambda cookie: cookie == 'BAIDUID=fake;BDUSS=fake')
    manager = TaskManager(store, login, FakeNetwork)
    client = create_app(manager, login, store).test_client()
    page = client.get('/', base_url='http://127.0.0.1:8765').get_data(as_text=True)
    token = re.search(r'name="csrf-token" content="([^"]+)"', page).group(1)
    headers = {'Origin': 'http://127.0.0.1:8765', 'X-CSRF-Token': token}
    response = client.post('/api/login/manual', base_url='http://127.0.0.1:8765',
                           headers=headers, json={'cookie': 'BAIDUID=fake; BDUSS=fake'})
    assert response.status_code == 200
    assert 'BAIDUID' not in response.get_data(as_text=True)
    for _ in range(50):
        if login.status()['status'] == 'connected':
            break
        time.sleep(0.01)
    assert login.status()['status'] == 'connected'
    assert 'BAIDUID' not in client.get('/api/session',
                                      base_url='http://127.0.0.1:8765').get_data(as_text=True)


def test_existing_chrome_endpoint_uses_authorized_local_address(tmp_path, monkeypatch):
    port_file = tmp_path / 'DevToolsActivePort'
    port_file.write_text('9333\n/devtools/browser/abc-123\n', encoding='utf-8')

    class FakeSocket:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            pass

    addresses = []
    monkeypatch.setattr('src.credentials.socket.create_connection',
                        lambda address, timeout: (addresses.append((address, timeout)), FakeSocket())[1])
    assert existing_chrome_endpoint(port_file) == 'ws://127.0.0.1:9333/devtools/browser/abc-123'
    assert addresses == [(('127.0.0.1', 9333), 1)]
    port_file.write_text('9333\n/invalid/path\n', encoding='utf-8')
    with pytest.raises(RuntimeError, match='地址无效'):
        existing_chrome_endpoint(port_file)


def test_existing_chrome_login_only_disconnects_playwright(monkeypatch):
    store = FakeStore(cookie='')
    login = LoginManager(store, validator=lambda cookie: cookie == 'BAIDUID=fake; BDUSS=fake')
    events = []

    class FakeContext:
        def cookies(self, url):
            assert url == 'https://pan.baidu.com/disk/main'
            return [{'name': 'BAIDUID', 'value': 'fake'}, {'name': 'BDUSS', 'value': 'fake'}]

        def new_page(self):
            pytest.fail('已有有效会话时不应打开新标签页')

    class FakeBrowser:
        contexts = [FakeContext()]

        def close(self):
            events.append('disconnect')

    class FakePlaywright:
        chromium = None

        def __enter__(self):
            self.chromium = self
            return self

        def __exit__(self, *_args):
            pass

        def connect_over_cdp(self, endpoint, **options):
            assert endpoint == 'ws://127.0.0.1:9333/devtools/browser/abc-123'
            assert options['no_defaults'] is True
            return FakeBrowser()

    monkeypatch.setattr('src.credentials.existing_chrome_endpoint',
                        lambda: 'ws://127.0.0.1:9333/devtools/browser/abc-123')
    monkeypatch.setitem(sys.modules, 'playwright.sync_api',
                        SimpleNamespace(sync_playwright=lambda: FakePlaywright()))
    login.check_existing_browser()
    login._chrome_thread.join(timeout=1)
    assert login.chrome_status()['status'] == 'logged_in'
    assert store.get_cookie() == ''
    assert events == ['disconnect']
    login.start_existing_browser()
    for _ in range(50):
        if login.status()['status'] == 'connected':
            break
        time.sleep(0.01)
    assert login.status()['status'] == 'connected'
    assert store.get_cookie() == 'BAIDUID=fake; BDUSS=fake'
    assert events == ['disconnect', 'disconnect']


def test_existing_chrome_check_reports_missing_authorization(monkeypatch):
    store = FakeStore(cookie='')
    login = LoginManager(store, validator=lambda _cookie: True)

    def missing_endpoint():
        raise ChromeAuthorizationError('未检测到 Chrome 授权')

    monkeypatch.setattr('src.credentials.existing_chrome_endpoint', missing_endpoint)
    login.check_existing_browser()
    login._chrome_thread.join(timeout=1)
    assert login.chrome_status() == {
        'status': 'authorization_required', 'message': '未检测到 Chrome 授权'
    }
    assert store.get_cookie() == ''


def test_existing_chrome_check_reports_not_logged_in_without_opening_tab(monkeypatch):
    store = FakeStore(cookie='')
    login = LoginManager(store, validator=lambda _cookie: True)
    events = []
    context = SimpleNamespace(
        cookies=lambda _url: [],
        new_page=lambda: pytest.fail('检测登录时不应打开标签页')
    )
    browser = SimpleNamespace(contexts=[context], close=lambda: events.append('disconnect'))
    playwright = SimpleNamespace(chromium=SimpleNamespace(
        connect_over_cdp=lambda *_args, **_options: browser
    ))
    monkeypatch.setattr('src.credentials.existing_chrome_endpoint',
                        lambda: 'ws://127.0.0.1:9333/devtools/browser/abc-123')
    monkeypatch.setitem(sys.modules, 'playwright.sync_api',
                        SimpleNamespace(sync_playwright=lambda: nullcontext(playwright)))
    login.check_existing_browser()
    login._chrome_thread.join(timeout=1)
    assert login.chrome_status()['status'] == 'not_logged_in'
    assert store.get_cookie() == ''
    assert events == ['disconnect']


def test_existing_chrome_check_explains_connection_timeout(monkeypatch):
    store = FakeStore(cookie='')
    login = LoginManager(store, validator=lambda _cookie: True)

    def timeout(*_args, **_options):
        raise TimeoutError('内部连接地址不应出现在状态中')

    playwright = SimpleNamespace(chromium=SimpleNamespace(connect_over_cdp=timeout))
    monkeypatch.setattr('src.credentials.existing_chrome_endpoint',
                        lambda: 'ws://127.0.0.1:9333/devtools/browser/abc-123')
    monkeypatch.setitem(sys.modules, 'playwright.sync_api',
                        SimpleNamespace(sync_playwright=lambda: nullcontext(playwright)))
    login.check_existing_browser()
    login._chrome_thread.join(timeout=1)
    assert login.chrome_status()['status'] == 'connection_timeout'
    assert '授权提示' in login.chrome_status()['message']
    assert '内部连接地址' not in str(login.chrome_status())
    assert store.get_cookie() == ''


def test_cookie_migration_removes_plaintext(tmp_path, monkeypatch):
    storage = {}
    monkeypatch.setattr('src.credentials.keyring.set_password', lambda service, account, value: storage.update(cookie=value))
    monkeypatch.setattr('src.credentials.keyring.get_password', lambda service, account: storage.get('cookie'))
    config = tmp_path / 'config.ini'
    config.write_text('BAIDUID=secret;BDUSS=secret\n课程\n', encoding='utf-8')
    store = CredentialStore(config)
    assert store.get_cookie() == 'BAIDUID=secret;BDUSS=secret'
    assert store.folder == '课程'
    assert config.read_text(encoding='utf-8') == '课程\n'


def test_folder_history_round_trip(tmp_path):
    config = tmp_path / 'config.ini'
    config.write_text('课程\n', encoding='utf-8')
    store = CredentialStore(config)
    assert store.folder == '课程'
    assert store.folders == ['课程']
    store.save_folder('电影')
    assert store.folders == ['电影', '课程']
    # 重复目录移到最前而不是追加
    store.save_folder('课程')
    assert store.folders == ['课程', '电影']
    # 根目录（空值）更新当前目录但不进历史
    store.save_folder('')
    assert store.folder == ''
    assert store.folders == ['课程', '电影']
    # 重新加载后当前目录与历史一致
    reloaded = CredentialStore(config)
    assert reloaded.folder == ''
    assert reloaded.folders == ['课程', '电影']


def test_folder_history_caps_at_ten(tmp_path):
    store = CredentialStore(tmp_path / 'config.ini')
    for index in range(12):
        store.save_folder(f'目录{index}')
    assert store.folders[0] == '目录11'
    assert len(store.folders) == 10


def test_manual_login_and_logout_do_not_expose_cookie():
    store = FakeStore(cookie='')
    login = LoginManager(store, validator=lambda cookie: cookie == 'valid-cookie')
    login.set_manual('invalid')
    for _ in range(50):
        if login.status()['status'] == 'expired':
            break
        time.sleep(0.01)
    assert login.status()['status'] == 'expired'
    login.set_manual('valid-cookie')
    for _ in range(50):
        if login.status()['status'] == 'connected':
            break
        time.sleep(0.01)
    assert login.status()['status'] == 'connected'
    assert 'valid-cookie' not in str(login.status())
    login.logout()
    assert login.status()['status'] == 'disconnected'
    assert store.get_cookie() == ''
