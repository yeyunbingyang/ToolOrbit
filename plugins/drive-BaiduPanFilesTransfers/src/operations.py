"""桌面端和 WebUI 共用的批量任务服务。"""

import re
import threading
import time
import uuid
from dataclasses import dataclass
from urllib.parse import urlparse

from src.constants import DELAY_SECONDS, ERROR_CODES, EXP_MAP, INVALID_CHARS, SAVE_LIMIT
from src.network import Network
from src.utils import generate_code, normalize_link, parse_response, parse_url_and_code, update_cookie


@dataclass(frozen=True)
class TaskRequest:
    mode: str
    folder: str = ''
    links: str = ''
    trust_env: bool = False
    custom_mode: bool = False
    expiry: str = '7 天'
    password: str = '1234'
    random_password: bool = False


def preview_links(raw_text):
    """解析链接供两个界面预览；错误行在提交前提示。"""
    items, invalid, duplicates, seen = [], [], [], set()
    for line_number, raw in enumerate(raw_text.splitlines(), 1):
        if not raw.strip():
            continue
        normalized = normalize_link(raw.strip() + ' ')
        try:
            url, code = parse_url_and_code(normalized)
            if urlparse(url).hostname != 'pan.baidu.com' or not url.startswith('https://'):
                raise ValueError()
        except (ValueError, IndexError):
            invalid.append(line_number)
            continue
        prefix = raw.split('http', 1)[0].strip()
        custom_folder = prefix.split()[0] if prefix and not prefix.startswith('链接') else ''
        if (url, code) in seen:
            duplicates.append(line_number)
        seen.add((url, code))
        items.append({'line': line_number, 'source': raw.strip(), 'url': url,
                      'code': code, 'custom_folder': custom_folder})
    return {'count': len(items), 'invalid': invalid, 'duplicates': duplicates, 'items': items}


class TaskManager:
    """单任务执行器；所有对外状态均为线程安全快照。"""

    def __init__(self, store, login, network_factory=Network):
        self.store, self.login, self.network_factory = store, login, network_factory
        self._lock = threading.RLock()
        self._gate = threading.Event()
        self._gate.set()
        self._task = None
        self._shutdown_requested = False

    def request_shutdown(self):
        """拒绝新的批次，允许现有批次继续或从暂停恢复。"""
        with self._lock:
            self._shutdown_requested = True
            return self.lifecycle()[0] in {'running', 'paused'}

    def lifecycle(self):
        with self._lock:
            return (self._task['status'] if self._task else None, self._shutdown_requested)

    def snapshot(self):
        with self._lock:
            return None if self._task is None else {
                **self._task, 'items': [item.copy() for item in self._task['items']]
            }

    def start(self, request):
        if request.mode not in {'transfer', 'check', 'share'}:
            raise ValueError('不支持的任务类型')
        folder = request.folder.strip().strip('/')
        if any(char in folder for char in INVALID_CHARS):
            raise ValueError('目录名包含非法字符：< > | * ? \\ :')
        if any(part in {'.', '..'} for part in folder.split('/')):
            raise ValueError('目录不能包含 . 或 .. 路径段')
        if request.mode == 'transfer' and request.custom_mode and not folder:
            raise ValueError('指定目录模式需要填写目标目录')
        preview = preview_links(request.links) if request.mode != 'share' else None
        if preview:
            if preview['invalid']:
                raise ValueError('第 ' + '、'.join(map(str, preview['invalid'])) + ' 行不是有效分享链接')
            if not preview['items']:
                raise ValueError('请先输入分享链接')
            if len(preview['items']) > SAVE_LIMIT:
                raise ValueError(f'单次最多处理 {SAVE_LIMIT} 条链接')
        if request.mode == 'share':
            if request.expiry not in EXP_MAP:
                raise ValueError('分享期限无效')
            if not request.random_password and not re.fullmatch(r'[A-Za-z0-9]{4}', request.password):
                raise ValueError('分享提取码必须是四位字母或数字')
        with self._lock:
            if self._shutdown_requested:
                raise RuntimeError('服务等待关闭，无法启动新任务')
            if self._task and self._task['status'] in {'running', 'paused'}:
                raise RuntimeError('已有任务正在运行')
            if self.login.status()['status'] != 'connected':
                raise ValueError('请先登录百度网盘')
            cookie = self.store.get_cookie()
            if not cookie:
                raise ValueError('登录凭证不可用，请重新登录')
            items, seen = [], set()
            for source in preview['items'] if preview else []:
                key = (source['url'], source['code'])
                skipped = key in seen and not request.custom_mode
                seen.add(key)
                items.append({'source': source['source'], 'status': 'skipped' if skipped else 'pending',
                              'message': '重复链接已跳过' if skipped else '', 'line': source['line']})
            task_id = uuid.uuid4().hex[:12]
            try:
                self.store.save_folder(folder)
            except OSError as error:
                raise ValueError('无法保存目录配置，请检查配置文件权限') from error
            self._task = {'id': task_id, 'mode': request.mode, 'folder': folder,
                          'status': 'running', 'completed': 0, 'total': len(items),
                          'items': items, 'message': '正在准备任务'}
            self._gate.set()
            threading.Thread(target=self._run, args=(request, cookie, preview), daemon=True).start()
            return task_id

    def pause(self, task_id):
        with self._lock:
            if not self._task or self._task['id'] != task_id or self._task['status'] != 'running':
                raise ValueError('当前任务无法暂停')
            self._task['status'] = 'paused'
            self._task['message'] = '已暂停，将在下一条任务前停止'
            self._gate.clear()

    def resume(self, task_id):
        with self._lock:
            if not self._task or self._task['id'] != task_id or self._task['status'] != 'paused':
                raise ValueError('当前任务无法继续')
            self._task['status'] = 'running'
            self._task['message'] = '正在继续执行'
            self._gate.set()

    def _set(self, **changes):
        with self._lock:
            self._task.update(changes)

    def _record(self, index, status, message):
        with self._lock:
            self._task['items'][index].update(status=status, message=message)
            self._task['completed'] += 1
            self._task['message'] = f"已处理 {self._task['completed']}/{self._task['total']} 条"

    def _run(self, request, cookie, preview):
        network = None
        final_status, final_message = 'completed', '任务已完成'
        try:
            network = self.network_factory()
            network.headers['Cookie'] = cookie
            network.s.trust_env = request.trust_env
            token = network.get_bdstoken()
            if not isinstance(token, str) or not token:
                self.login.mark_expired()
                raise ValueError('登录已失效，请重新登录')
            network.bdstoken = token
            if request.mode == 'share':
                self._run_share(network, request)
            else:
                self._run_links(network, request, preview)
            with self._lock:
                counts = {status: sum(item['status'] == status for item in self._task['items'])
                          for status in ('success', 'failed', 'skipped')}
            final_message = f"处理结束：成功 {counts['success']}、失败 {counts['failed']}、跳过 {counts['skipped']}"
        except ValueError as error:
            final_status, final_message = 'failed', str(error)
        except Exception as error:
            final_status, final_message = 'failed', f'任务中断：{type(error).__name__}，请检查网络'
        finally:
            if network:
                try:
                    network.s.close()
                except Exception:
                    pass
            self._gate.set()
            self._set(status=final_status, message=final_message)

    @staticmethod
    def _ensure_dir(network, folder):
        if folder and isinstance(network.get_dir_list('/' + folder), int):
            code = network.create_dir(folder)
            if code != 0:
                raise ValueError(f'创建目录失败，错误代码：{code}')

    @staticmethod
    def _verify(network, url, code):
        if code:
            bdclnd = network.verify_pass_code(url, code)
            if isinstance(bdclnd, int):
                return bdclnd
            network.headers['Cookie'] = update_cookie(bdclnd, network.headers['Cookie'])
        return parse_response(network.get_transfer_params(url))

    def _run_links(self, network, request, preview):
        folder = self._task['folder']
        if request.mode == 'transfer':
            self._ensure_dir(network, folder)
        for index, item in enumerate(preview['items']):
            if self._task['items'][index]['status'] == 'skipped':
                self._record(index, 'skipped', '重复链接已跳过')
                continue
            self._gate.wait()
            try:
                result = self._verify(network, item['url'], item['code'])
                if isinstance(result, int):
                    self._record(index, 'failed', ERROR_CODES.get(result, f'错误代码：{result}'))
                elif request.mode == 'check':
                    self._record(index, 'success', f"链接有效：{', '.join(result[3])}")
                else:
                    target = folder
                    if request.custom_mode:
                        child = item['custom_folder'] or str(index + 1)
                        child = child.translate(str.maketrans({char: '_' for char in INVALID_CHARS + '/'}))
                        if child in {'.', '..'}:
                            child = str(index + 1)
                        target = f'{folder}/{child}'
                        self._ensure_dir(network, target)
                    code = network.transfer_file(result, target)
                    status = 'success' if code == 0 else 'failed'
                    self._record(index, status, f"{ERROR_CODES.get(code, f'错误代码：{code}')} · /{target} · {', '.join(result[3])}")
            except ValueError as error:
                self._record(index, 'failed', str(error))
            except Exception as error:
                self._record(index, 'failed', f'处理失败：{type(error).__name__}')
            time.sleep(DELAY_SECONDS)

    def _run_share(self, network, request):
        entries = network.get_dir_list('/' + self._task['folder'])
        if isinstance(entries, int):
            raise ValueError(f'无法读取分享来源目录，错误代码：{entries}')
        with self._lock:
            self._task['items'] = [{'source': item['server_filename'], 'status': 'pending', 'message': ''}
                                   for item in entries]
            self._task['total'] = len(entries)
        if not entries:
            raise ValueError('分享来源目录为空')
        for index, item in enumerate(entries):
            self._gate.wait()
            password = generate_code() if request.random_password else request.password
            try:
                result = network.create_share(item['fs_id'], EXP_MAP[request.expiry], password)
                if isinstance(result, str):
                    self._record(index, 'success', f'{result}?pwd={password}')
                else:
                    self._record(index, 'failed', f'分享失败，错误代码：{result}')
            except ValueError as error:
                self._record(index, 'failed', str(error))
            except Exception as error:
                self._record(index, 'failed', f'分享失败：{type(error).__name__}')
            time.sleep(DELAY_SECONDS)
