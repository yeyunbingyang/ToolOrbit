"""跨启动入口共享的单实例锁和本机服务发现文件。"""

import json
import msvcrt
import os
import secrets
from pathlib import Path


PLUGIN_ID = 'baidu-pan-transfers'
PROJECT_ROOT = Path(__file__).resolve().parent.parent


class Instance:
    def __init__(self):
        base = Path(os.environ.get('LOCALAPPDATA', Path.home() / 'AppData' / 'Local'))
        self.directory = base / 'BaiduPanFilesTransfers'
        self.path = self.directory / 'instance-v1.json'
        self.id = secrets.token_hex(16)
        self.owner = os.environ.pop('BAIDUPAN_WORKBENCH_OWNER', '')
        self.token = os.environ.pop('BAIDUPAN_WORKBENCH_TOKEN', '')
        self.lock = None

    def __enter__(self):
        self.directory.mkdir(parents=True, exist_ok=True)
        self.lock = (self.directory / 'instance.lock').open('a+b')
        try:
            self.lock.seek(0)
            msvcrt.locking(self.lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            self.lock.close()
            raise RuntimeError('百度网盘工作台已运行，请打开现有实例。') from None
        self.path.unlink(missing_ok=True)
        return self

    def publish(self, port):
        pending = self.path.with_suffix('.tmp')
        try:
            pending.write_text(json.dumps(self.descriptor(port)), encoding='utf-8')
            pending.replace(self.path)
        finally:
            pending.unlink(missing_ok=True)

    def descriptor(self, port):
        return {
            'plugin_id': PLUGIN_ID, 'protocol': 1, 'instance_id': self.id,
            'owner': self.owner, 'pid': os.getpid(), 'port': port,
            'project': str(PROJECT_ROOT),
        }

    def __exit__(self, *exc):
        try:
            self.path.unlink(missing_ok=True)
        finally:
            self.lock.close()
