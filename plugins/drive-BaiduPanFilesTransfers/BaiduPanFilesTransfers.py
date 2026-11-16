"""
打包命令：pyinstaller -F -w -i BaiduPanFilesTransfers.ico --hidden-import=tkinter --clean -n BaiduPanFilesTransfers BaiduPanFilesTransfers.py

:title: BaiduPanFilesTransfers
:site: https://github.com/hxz393/BaiduPanFilesTransfers
:author: assassing
:contact: hxz393@gmail.com
:copyright: Copyright 2024, hxz393. 保留所有权利。
"""

import argparse
import webbrowser

from src.credentials import CredentialStore, LoginManager
from src.operations import TaskManager
from src.ui import MainWindow
from src.web import WebServer, WEB_URL
from src.workbench_runtime import Instance


def main() -> None:
    """启动共享任务服务，并按参数打开桌面端或本机 WebUI。"""
    parser = argparse.ArgumentParser(description='百度网盘批量转存工作台')
    parser.add_argument('--web', action='store_true', help='只运行本机 WebUI')
    parser.add_argument('--no-browser', action='store_true', help='启动 WebUI 时不自动打开浏览器')
    parser.add_argument('--port', type=int, help='指定 WebUI 端口，0 表示由系统分配')
    args = parser.parse_args()
    if args.port is not None and (not args.web or not 0 <= args.port <= 65535):
        parser.error('--port 仅可用于 WebUI，允许 0 至 65535')
    if args.no_browser and not args.web:
        parser.error('--no-browser 仅可用于 WebUI')
    try:
        with Instance() as instance:
            run_application(args, instance)
    except (OSError, RuntimeError) as error:
        parser.exit(1, f'{error}\n')


def run_application(args, instance):
    store = CredentialStore()
    login = LoginManager(store)
    manager = TaskManager(store, login)
    server = WebServer(manager, login, store, instance=instance)
    if args.web:
        server.run(open_browser=not args.no_browser, port=args.port)
        return

    web_error = ''
    try:
        server.start()
    except OSError as error:
        web_error = str(error)

    def open_web():
        if web_error:
            from tkinter import messagebox
            messagebox.showerror('WebUI 无法启动', f'{WEB_URL} 端口不可用：{web_error}')
        else:
            webbrowser.open(WEB_URL)

    root = MainWindow(manager, login, store, open_web, server.stop)
    if store.migration_error:
        from tkinter import messagebox
        root.after(500, lambda: messagebox.showwarning('凭证迁移', store.migration_error, parent=root))
    root.run()


if __name__ == '__main__':
    main()
