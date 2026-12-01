"""通过 Windows UI Automation 向已登录的 PikPak 页面添加云下载任务。"""

from __future__ import annotations

import argparse
import json
import os
import queue
import re
import threading
import time
import tkinter as tk
from pathlib import Path
from tkinter import filedialog, font as tkfont, messagebox, ttk
from tkinter.scrolledtext import ScrolledText
from urllib.parse import unquote, urlsplit
from urllib.request import ProxyHandler, Request, build_opener

try:
    from pywinauto import Desktop
except ImportError as exc:
    raise SystemExit("缺少依赖，请先运行：python -m pip install -r tools/requirements.txt") from exc

try:
    import websocket
except ImportError:
    websocket = None


WINDOW_TITLE_KEY = "PikPak"
CHROME_WINDOW_CLASS = "Chrome_WidgetWin_1"
INPUT_NAME_KEY = "支持链接格式"
WAIT_TIMEOUT_SECONDS = 20
BATCH_SIZE = 30
RESULT_POLL_SECONDS = 5
RESULT_QUIET_SECONDS = 60
RESULT_WAIT_LIMIT_SECONDS = 300
TOOL_DIRECTORY = Path(__file__).resolve().parent
DEFAULT_RESULT_DIRECTORY = r"H:\pikpak\dj"
ED2K_FILE = re.compile(r"^ed2k://\|file\|([^|]+)\|([0-9]{1,20})\|[0-9a-f]{32}\|", re.IGNORECASE)


def find_incomplete_links(directory: Path, links: list[str]) -> tuple[list[str], int, int]:
    """按文件名和大小检查 ed2k 条目，其他格式单独计数。"""
    files: dict[str, set[int]] = {}
    with os.scandir(directory) as entries:
        for entry in entries:
            if entry.is_file():
                files.setdefault(entry.name.casefold(), set()).add(entry.stat().st_size)

    incomplete = []
    complete = 0
    unknown = 0
    for link in links:
        match = ED2K_FILE.match(link)
        if match is None:
            unknown += 1
            continue
        name, size = match.groups()
        names = {name.casefold(), unquote(name).casefold()}
        if any(int(size) in files.get(candidate, ()) for candidate in names):
            complete += 1
        else:
            incomplete.append(link)
    return incomplete, complete, unknown


def list_drives() -> list[str]:
    """列出本机可用盘符；旧版 Python 没有 os.listdrives。"""
    try:
        drives = list(os.listdrives())
    except AttributeError:
        drives = [f"{letter}:" for letter in "CDEFGHIJKLMNOPQRSTUVWXYZ" if os.path.exists(f"{letter}:\\")]
    return [drive.rstrip("\\/") + "\\" for drive in drives]


def split_path_input(text: str) -> tuple[str, str]:
    """把输入拆成父目录和待补全的名称片段。"""
    value = text.strip().strip('"')
    if not value:
        return "", ""
    value = os.path.expandvars(os.path.expanduser(value))
    if re.fullmatch(r"[A-Za-z]:", value):
        # 只输入了盘符时，按盘符根目录继续列子目录。
        return value + "\\", ""
    if value.endswith(("\\", "/")):
        return value, ""
    parent, name = os.path.split(value)
    if parent:
        return parent, name
    return "", value


def path_completions(text: str, limit: int = 8) -> list[str]:
    """列出与当前输入匹配的目录，返回带结尾分隔符的完整路径。"""
    parent, prefix = split_path_input(text)
    if not parent:
        if not prefix:
            return list_drives()[:limit]
        # 输入盘符字母时直接补成根目录，例如 H → H:\
        return [drive for drive in list_drives() if drive.casefold().startswith(prefix.casefold())][:limit]
    parent = os.path.normpath(parent)
    try:
        entries = list(os.scandir(parent))
    except OSError:
        return []

    prefix_folded = prefix.casefold()
    names = []
    for entry in entries:
        try:
            if not entry.is_dir():
                continue
        except OSError:
            continue
        if prefix_folded and not entry.name.casefold().startswith(prefix_folded):
            continue
        names.append(entry.name)
    names.sort(key=lambda name: (name.casefold(), name))
    return [os.path.join(parent, name) + os.sep for name in names[:limit]]


class PathCompleter:
    """为路径输入框提供下拉补全：输入即列目录，Tab 或回车接受。"""

    MIN_POPUP_WIDTH = 360
    SKIP_KEYS = {
        "Up", "Down", "Left", "Right", "Home", "End", "Prior", "Next",
        "Return", "Escape", "Tab", "Caps_Lock", "Shift_L", "Shift_R", "Control_L", "Control_R", "Alt_L", "Alt_R",
    }

    def __init__(self, entry: ttk.Entry, variable: tk.StringVar, *, limit: int = 8):
        self.entry = entry
        self.variable = variable
        self.limit = limit
        self.matches: list[str] = []
        self.index = -1
        self.font = tkfont.nametofont("TkDefaultFont")

        self.popup = tk.Toplevel(entry)
        self.popup.withdraw()
        self.popup.overrideredirect(True)
        self.popup.attributes("-topmost", True)
        self.listbox = tk.Listbox(
            self.popup,
            activestyle="none",
            borderwidth=1,
            exportselection=False,
            highlightthickness=0,
            relief="solid",
            takefocus=0,
        )
        self.listbox.pack(fill="both", expand=True)
        self.listbox.bind("<ButtonRelease-1>", self._accept_click)

        entry.bind("<KeyRelease>", self._on_key_release, add="+")
        entry.bind("<Down>", self._move_down, add="+")
        entry.bind("<Up>", self._move_up, add="+")
        entry.bind("<Tab>", self._accept, add="+")
        entry.bind("<Return>", self._accept, add="+")
        entry.bind("<Escape>", self._hide, add="+")
        entry.bind("<FocusOut>", self._on_focus_out, add="+")

    def _on_key_release(self, event) -> None:
        if event.keysym in self.SKIP_KEYS:
            return
        self._refresh()

    def _refresh(self) -> None:
        if not self.entry.winfo_exists():
            return
        text = self.variable.get()
        matches = [item for item in path_completions(text, self.limit) if item != text]
        if not matches:
            self._hide()
            return
        self.matches = matches
        self.index = 0
        self.listbox.delete(0, "end")
        for item in matches:
            self.listbox.insert("end", item)
        self.listbox.selection_clear(0, "end")
        self.listbox.selection_set(0)
        self.listbox.activate(0)
        self.listbox.configure(height=len(matches))
        self._place()

    def _place(self) -> None:
        self.entry.update_idletasks()
        self.popup.update_idletasks()
        width = max(
            self.MIN_POPUP_WIDTH,
            self.entry.winfo_width(),
            min(720, max(self.font.measure(item) for item in self.matches) + 24),
        )
        # 用列表自身的请求高度，避免按字体行高估算导致最后一行被裁切。
        height = max(1, self.listbox.winfo_reqheight()) + 4
        x = self.entry.winfo_rootx()
        y = self.entry.winfo_rooty() + self.entry.winfo_height()
        screen_width = self.entry.winfo_screenwidth()
        if x + width > screen_width:
            x = max(0, screen_width - width)
        self.popup.geometry(f"{width}x{height}+{x}+{y}")
        self.popup.deiconify()
        self.popup.lift()

    def _select(self, index: int) -> None:
        if not self.matches:
            return
        self.index = index % len(self.matches)
        self.listbox.selection_clear(0, "end")
        self.listbox.selection_set(self.index)
        self.listbox.activate(self.index)
        self.listbox.see(self.index)

    def _move_down(self, _event=None):
        if not self.matches:
            self._refresh()
            return "break" if self.matches else None
        self._select(self.index + 1)
        return "break"

    def _move_up(self, _event=None):
        if not self.matches:
            return None
        self._select(self.index - 1)
        return "break"

    def _accept_click(self, _event=None) -> None:
        selection = self.listbox.curselection()
        if selection:
            self.index = selection[0]
        self._accept()

    def _accept(self, _event=None):
        if not self.matches:
            return None
        self.variable.set(self.matches[self.index])
        self.entry.icursor("end")
        self._hide()
        return "break"

    def _on_focus_out(self, _event=None) -> None:
        # 点击下拉列表会短暂失去焦点，延迟判断避免刚展开就关闭。
        self.entry.after(180, self._hide_if_unfocused)

    def _hide_if_unfocused(self) -> None:
        try:
            focused = self.entry.focus_get()
        except (KeyError, tk.TclError):
            focused = None
        if focused is not self.entry:
            self._hide()

    def _hide(self, _event=None):
        was_visible = self.popup.winfo_viewable()
        self.popup.withdraw()
        self.matches = []
        self.index = -1
        consumed = getattr(_event, "keysym", None) == "Escape" and was_visible
        return "break" if consumed else None


class DevToolsConnection:
    """通过 Chrome 的本机 DevToolsActivePort 连接已授权的浏览器。"""

    def __init__(self, socket, session_id: str, title: str, url: str):
        self.socket = socket
        self.session_id = session_id
        self.title = title
        self.url = url
        self.command_id = 0
        self.lock = threading.Lock()

    @classmethod
    def connect(cls, address: str = "") -> "DevToolsConnection":
        if websocket is None:
            raise RuntimeError("缺少 websocket-client，请先安装 tools/requirements.txt。")
        ws_url = cls._get_websocket_url(address)
        socket = websocket.create_connection(
            ws_url,
            timeout=5,
            suppress_origin=True,
            http_no_proxy=["127.0.0.1", "localhost"],
        )
        try:
            targets = cls._send(socket, 1, "Target.getTargets").get("targetInfos", [])
            target = next(
                (
                    item for item in targets
                    if item.get("type") == "page"
                    and urlsplit(item.get("url", "")).hostname == "mypikpak.com"
                    and item.get("url", "").startswith("https://mypikpak.com/drive/")
                ),
                None,
            )
            if target is None:
                raise RuntimeError("DevTools 已连接，但没有找到打开的 PikPak 页面。")
            attached = cls._send(
                socket,
                2,
                "Target.attachToTarget",
                {"targetId": target["targetId"], "flatten": True},
            )
            return cls(socket, attached["sessionId"], target.get("title", "PikPak"), target.get("url", ""))
        except Exception:
            socket.close()
            raise

    @staticmethod
    def _get_websocket_url(address: str) -> str:
        endpoint = address.strip()
        if not endpoint or endpoint.casefold() == "自动检测":
            local_app_data = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData/Local"))
            profiles = [
                local_app_data / "Google/Chrome/User Data",
                local_app_data / "Google/Chrome/User Data/Default",
            ]
            for profile in profiles:
                try:
                    port, path = (profile / "DevToolsActivePort").read_text(encoding="utf-8").splitlines()[:2]
                    if path.startswith("/devtools/browser/"):
                        return f"ws://127.0.0.1:{int(port)}{path}"
                except (OSError, ValueError):
                    continue
            raise RuntimeError("未找到 Chrome DevToolsActivePort。请先从 ToolOrbit 的 Chrome 连接面板连接浏览器。")

        if endpoint.startswith(("ws://", "wss://")):
            return endpoint
        if "://" not in endpoint:
            endpoint = f"http://{endpoint}"
        endpoint = endpoint.rstrip("/")
        opener = build_opener(ProxyHandler({}))
        request = Request(f"{endpoint}/json/version", headers={"Accept": "application/json"})
        try:
            with opener.open(request, timeout=3) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except Exception as exc:
            raise RuntimeError(f"无法读取 DevTools 端点：{type(exc).__name__}") from exc
        ws_url = payload.get("webSocketDebuggerUrl")
        if not ws_url:
            raise RuntimeError("DevTools 响应中没有 WebSocket 地址。")
        return ws_url

    @staticmethod
    def _send(socket, command_id: int, method: str, params: dict | None = None, session_id: str | None = None):
        command = {"id": command_id, "method": method, "params": params or {}}
        if session_id:
            command["sessionId"] = session_id
        socket.send(json.dumps(command))
        while True:
            response = json.loads(socket.recv())
            if response.get("id") != command_id:
                continue
            if "error" in response:
                raise RuntimeError(response["error"].get("message", "DevTools 命令失败。"))
            return response.get("result", {})

    def evaluate(self, expression: str):
        expression = (
            "(() => { if (location.origin !== 'https://mypikpak.com' || "
            "!location.pathname.startsWith('/drive/')) throw new Error('目标已离开 PikPak 云盘'); "
            f"return ({expression}); }})()"
        )
        with self.lock:
            self.command_id += 1
            result = self._send(
                self.socket,
                self.command_id,
                "Runtime.evaluate",
                {"expression": expression, "returnByValue": True, "awaitPromise": True},
                self.session_id,
            )
        if "exceptionDetails" in result:
            raise RuntimeError("PikPak 页面脚本执行失败。")
        remote = result.get("result", {})
        if remote.get("subtype") == "error":
            raise RuntimeError(remote.get("description", "PikPak 页面操作失败。"))
        return remote.get("value")

    def close(self) -> None:
        try:
            with self.lock:
                self.command_id += 1
                self._send(
                    self.socket,
                    self.command_id,
                    "Target.detachFromTarget",
                    {"sessionId": self.session_id},
                )
                self.socket.close()
        except Exception:
            try:
                self.socket.close()
            except Exception:
                pass


def find_pikpak_windows() -> list:
    """查找标题包含 PikPak 的 Chrome 窗口。"""
    matches = []
    for window in Desktop(backend="uia").windows():
        try:
            title = window.window_text()
            class_name = window.element_info.class_name
            is_chrome = class_name == CHROME_WINDOW_CLASS or "chrome" in title.casefold()
            if WINDOW_TITLE_KEY.casefold() in title.casefold() and is_chrome:
                matches.append(window)
        except Exception:
            continue
    return matches


def find_control(window, control_type: str, name_match, *, enabled: bool | None = None):
    """在目标窗口中查找可见且名称符合条件的控件。"""
    try:
        controls = window.descendants(control_type=control_type)
    except Exception:
        return None

    for control in controls:
        try:
            if not control.is_visible():
                continue
            name = control.element_info.name or control.window_text()
            if not name_match(name):
                continue
            if enabled is not None and control.is_enabled() != enabled:
                continue
            return control
        except Exception:
            continue
    return None


def wait_for_control(window, control_type: str, name_match, *, enabled: bool | None = None):
    """在有限时间内等待页面控件出现。"""
    deadline = time.monotonic() + WAIT_TIMEOUT_SECONDS
    while time.monotonic() < deadline:
        control = find_control(window, control_type, name_match, enabled=enabled)
        if control is not None:
            return control
        time.sleep(0.25)
    raise TimeoutError("等待 PikPak 页面控件超时，请确认云盘页面已登录且可见。")


def wait_until_control_hidden(window, control_type: str, name_match) -> None:
    """等待指定控件消失；超时后停止，避免重复提交。"""
    deadline = time.monotonic() + WAIT_TIMEOUT_SECONDS
    while time.monotonic() < deadline:
        if find_control(window, control_type, name_match) is None:
            return
        time.sleep(0.25)
    raise TimeoutError("提交后云下载窗口没有关闭，已停止后续批次以避免重复提交。")


class PikPakCloudDownloadApp:
    """提供链接输入、窗口选择和任务提交确认的小型桌面界面。"""

    def __init__(self, root: tk.Tk):
        self.root = root
        self.root.title("PikPak 云下载助手")
        self.root.geometry("760x660")
        self.root.minsize(650, 480)
        self.windows_by_label: dict[str, int] = {}
        self.is_running = False
        self.is_checking = False
        self.stop_requested = threading.Event()
        self.devtools_connection: DevToolsConnection | None = None
        self.devtools_address_var = tk.StringVar(value="自动检测")
        self.devtools_status_var = tk.StringVar(value="DevTools 未连接")
        self.auto_submit = True

        self._build_ui()
        self.refresh_windows()

    def _build_ui(self) -> None:
        container = ttk.Frame(self.root, padding=14)
        container.pack(fill="both", expand=True)

        devtools_row = ttk.Frame(container)
        devtools_row.pack(fill="x", pady=(0, 4))
        ttk.Label(devtools_row, text="DevTools 地址").pack(side="left")
        ttk.Entry(devtools_row, textvariable=self.devtools_address_var, width=24).pack(side="left", padx=(6, 8))
        self.devtools_button = ttk.Button(devtools_row, text="连接浏览器 DevTools", command=self.toggle_devtools)
        self.devtools_button.pack(side="left")
        # 连接状态单独一行，避免长窗口标题把这一行撑出窗口边界。
        ttk.Label(
            container,
            textvariable=self.devtools_status_var,
            foreground="#666666",
            wraplength=700,
        ).pack(anchor="w", pady=(0, 10))

        location_row = ttk.Frame(container)
        location_row.pack(fill="x", pady=(0, 10))
        ttk.Label(location_row, text=f"工具位置：{TOOL_DIRECTORY}").pack(side="left", fill="x", expand=True)
        ttk.Button(location_row, text="打开目录", command=self.open_tool_directory).pack(side="right")

        result_row = ttk.Frame(container)
        result_row.pack(fill="x", pady=(0, 10))
        ttk.Label(result_row, text="下载结果目录").pack(side="left")
        self.result_directory_var = tk.StringVar(value=DEFAULT_RESULT_DIRECTORY)
        self.result_directory_entry = ttk.Entry(result_row, textvariable=self.result_directory_var)
        self.result_directory_entry.pack(side="left", fill="x", expand=True, padx=(6, 6))
        ttk.Button(result_row, text="浏览…", command=self.browse_result_directory).pack(side="left")
        self.path_completer = PathCompleter(self.result_directory_entry, self.result_directory_var)

        option_row = ttk.Frame(container)
        option_row.pack(fill="x", pady=(0, 10))
        self.auto_submit_var = tk.BooleanVar(value=self.auto_submit)
        ttk.Checkbutton(
            option_row,
            text="自动提交（不再逐批询问）",
            variable=self.auto_submit_var,
        ).pack(side="left")
        ttk.Label(
            option_row,
            text="取消勾选后每批提交前都会弹窗确认。",
            foreground="#666666",
        ).pack(side="left", padx=(10, 0))

        ttk.Label(container, text="目标 Chrome 窗口").pack(anchor="w")
        window_row = ttk.Frame(container)
        window_row.pack(fill="x", pady=(4, 12))
        self.window_select = ttk.Combobox(window_row, state="readonly")
        self.window_select.pack(side="left", fill="x", expand=True)
        ttk.Button(window_row, text="刷新窗口", command=self.refresh_windows).pack(side="left", padx=(8, 0))

        ttk.Label(container, text="ed2k、磁力或其他下载链接（每行一条）").pack(anchor="w")
        self.link_text = ScrolledText(container, wrap="none", height=8, undo=True)
        self.link_text.pack(fill="both", expand=True, pady=(4, 8))
        self.link_text.bind("<<Modified>>", self.update_link_summary)

        self.summary_var = tk.StringVar(value="0 条链接 · 每批 30 条")
        ttk.Label(container, textvariable=self.summary_var).pack(anchor="w", pady=(0, 6))
        self.progress = ttk.Progressbar(container, mode="determinate", maximum=1, value=0)
        self.progress.pack(fill="x", pady=(0, 8))

        action_row = ttk.Frame(container)
        action_row.pack(fill="x")
        ttk.Button(action_row, text="打开链接文件…", command=self.load_file).pack(side="left")
        self.retry_button = ttk.Button(action_row, text="检查并补下载", command=self.check_for_retry)
        self.retry_button.pack(side="left", padx=(8, 0))
        self.run_button = ttk.Button(action_row, text="自动添加云下载任务", command=self.start_automation)
        self.run_button.pack(side="right")
        self.stop_button = ttk.Button(action_row, text="停止后续批次", command=self.stop_automation, state="disabled")
        self.stop_button.pack(side="right", padx=(0, 8))

        self.status_var = tk.StringVar(value="请先选择 PikPak Chrome 窗口并粘贴链接。")
        ttk.Label(container, textvariable=self.status_var, wraplength=720).pack(anchor="w", pady=(10, 0))

    def open_tool_directory(self) -> None:
        try:
            os.startfile(str(TOOL_DIRECTORY))
        except OSError as exc:
            messagebox.showerror("打开失败", str(exc), parent=self.root)

    def browse_result_directory(self) -> None:
        current = Path(os.path.expandvars(self.result_directory_var.get().strip() or str(TOOL_DIRECTORY)))
        chosen = filedialog.askdirectory(
            title="选择下载结果目录",
            initialdir=str(current if current.is_dir() else current.parent),
            mustexist=True,
            parent=self.root,
        )
        if chosen:
            self.result_directory_var.set(os.path.normpath(chosen))

    def toggle_devtools(self) -> None:
        if self.is_running:
            return
        if self.devtools_connection:
            self.devtools_connection.close()
            self.devtools_connection = None
            self.devtools_button.configure(text="连接浏览器 DevTools")
            self.devtools_status_var.set("DevTools 未连接")
            return

        self.devtools_button.configure(state="disabled")
        self.devtools_status_var.set("正在连接……")
        address = self.devtools_address_var.get()
        threading.Thread(target=self._connect_devtools, args=(address,), daemon=True).start()

    def _connect_devtools(self, address: str) -> None:
        try:
            connection = DevToolsConnection.connect(address)
            self.devtools_connection = connection
            self.root.after(0, lambda: self.devtools_button.configure(text="断开 DevTools", state="normal"))
            self.root.after(0, lambda: self.devtools_status_var.set(f"已连接：{connection.title}"))
        except Exception as exc:
            message = str(exc).strip() or type(exc).__name__
            self.root.after(0, lambda: self.devtools_button.configure(state="normal"))
            self.root.after(0, lambda: self.devtools_status_var.set(f"连接失败：{message}"))

    def refresh_windows(self) -> None:
        windows = find_pikpak_windows()
        self.windows_by_label.clear()
        labels = []
        for window in windows:
            handle = int(window.handle)
            label = f"{window.window_text()} [{handle}]"
            self.windows_by_label[label] = handle
            labels.append(label)

        self.window_select["values"] = labels
        if labels:
            self.window_select.current(0)
            self.status_var.set(f"找到 {len(labels)} 个 PikPak Chrome 窗口。")
        else:
            self.window_select.set("")
            self.status_var.set("未找到 PikPak Chrome 窗口。请先在 Chrome 打开并登录 PikPak。")

    def load_file(self) -> None:
        path = filedialog.askopenfilename(
            title="选择链接文本文件",
            filetypes=[("文本文件", "*.txt;*.text"), ("所有文件", "*.*")],
        )
        if not path:
            return

        self.load_links(Path(path))

    def load_links(self, file_path: Path) -> bool:
        content = None
        for encoding in ("utf-8-sig", "utf-8", "gb18030"):
            try:
                content = file_path.read_text(encoding=encoding)
                break
            except UnicodeDecodeError:
                continue
            except OSError as exc:
                messagebox.showerror("读取失败", str(exc), parent=self.root)
                return False
        if content is None:
            messagebox.showerror("读取失败", "无法识别文件编码。请将文件另存为 UTF-8 后重试。")
            return False

        self.link_text.delete("1.0", "end")
        self.link_text.insert("1.0", content)
        self.status_var.set(f"已载入：{file_path.name}。")
        self.update_link_summary()
        return True

    @staticmethod
    def _link_count(content: str) -> int:
        return sum(1 for line in content.splitlines() if line.strip())

    def update_link_summary(self, _event=None) -> None:
        content = self.link_text.get("1.0", "end-1c")
        self.link_text.edit_modified(False)
        count = self._link_count(content)
        batches = (count + BATCH_SIZE - 1) // BATCH_SIZE
        self.summary_var.set(f"{count} 条链接 · {batches} 批 · 每批最多 {BATCH_SIZE} 条")

    def check_for_retry(self) -> None:
        if self.is_running or self.is_checking:
            return
        links = [line.strip() for line in self.link_text.get("1.0", "end-1c").splitlines() if line.strip()]
        path = self.result_directory_var.get().strip()
        if not links or not path:
            messagebox.showerror("无法检查", "请先输入原始链接和下载结果目录。", parent=self.root)
            return

        self.is_checking = True
        self.retry_button.configure(state="disabled")
        self.run_button.configure(state="disabled")
        self.status_var.set("正在核对下载结果目录……")

        def scan() -> None:
            try:
                pending, complete, unknown = find_incomplete_links(Path(path), links)
            except OSError as exc:
                error = f"无法核对目录：{exc}"
                self.root.after(0, lambda: show_result(error))
                return
            summary = f"完整 {complete} 条 · 缺失或大小不符 {len(pending)} 条 · 无法核对 {unknown} 条"
            self.root.after(0, lambda: show_result(summary, pending))

        def show_result(summary: str, pending: list[str] | None = None) -> None:
            self.is_checking = False
            self.retry_button.configure(state="normal")
            self.run_button.configure(state="normal")
            self.status_var.set(summary)
            if pending and messagebox.askyesno(
                "补下载检查结果",
                f"{summary}\n\n请在 PikPak 当前任务处理完后再补下载。现在准备缺失条目吗？",
                parent=self.root,
            ):
                self.start_automation(pending)

        threading.Thread(target=scan, daemon=True).start()

    def start_automation(self, links: list[str] | None = None) -> None:
        if self.is_running or self.is_checking:
            return

        label = self.window_select.get()
        handle = self.windows_by_label.get(label)
        if not handle and not self.devtools_connection:
            messagebox.showerror("缺少目标窗口", "请刷新并选择一个已打开的 PikPak Chrome 窗口。")
            return

        allow_retry = links is None
        if links is None:
            content = self.link_text.get("1.0", "end-1c")
            links = [line.strip() for line in content.splitlines() if line.strip()]
        if not links:
            messagebox.showerror("没有链接", "请粘贴链接或先载入链接文本文件。")
            return
        result_directory = self.result_directory_var.get().strip()
        if not result_directory:
            messagebox.showerror("缺少结果目录", "请填写下载结果目录。", parent=self.root)
            return

        # 在界面线程读取勾选状态，工作线程只读普通属性。
        self.auto_submit = bool(self.auto_submit_var.get())

        batches = [links[index:index + BATCH_SIZE] for index in range(0, len(links), BATCH_SIZE)]
        count = len(links)
        self.is_running = True
        self.stop_requested.clear()
        self.progress.configure(maximum=max(1, len(batches)), value=0)
        self.run_button.configure(state="disabled")
        self.retry_button.configure(state="disabled")
        self.stop_button.configure(state="normal")
        self.devtools_button.configure(state="disabled")
        mode = "自动提交" if self.auto_submit else "每批确认后提交"
        self.status_var.set(f"共 {count} 条，分 {len(batches)} 批（{mode}）；先打开云下载并填写第 1 批。")
        thread = threading.Thread(
            target=self._run_and_verify,
            args=(handle, batches, Path(result_directory), allow_retry),
            daemon=True,
        )
        thread.start()

    def stop_automation(self) -> None:
        if self.is_running:
            self.stop_requested.set()
            self.status_var.set("已请求停止；当前批次结束后不会继续提交。")

    def _set_clipboard_text(self, value: str) -> None:
        """在 Tk 主线程更新剪贴板，避免跨线程调用 Tk。"""
        completed = threading.Event()
        errors: list[Exception] = []

        def update_clipboard() -> None:
            try:
                self.root.clipboard_clear()
                self.root.clipboard_append(value)
                self.root.update()
            except Exception as exc:
                errors.append(exc)
            finally:
                completed.set()

        self.root.after(0, update_clipboard)
        if not completed.wait(timeout=10):
            raise TimeoutError("更新剪贴板超时。")
        if errors:
            raise RuntimeError(f"无法复制链接到剪贴板：{errors[0]}") from errors[0]

    def _request_batch_approval(self, batch_index: int, total_batches: int, count: int, retry: bool) -> bool:
        if self.auto_submit:
            return True

        result_queue: queue.Queue[bool] = queue.Queue(maxsize=1)

        def ask() -> None:
            phase = "补下载" if retry else "首次提交"
            hint = "若 PikPak 仍在处理这些任务，请选择“否”。\n\n" if retry else ""
            approved = messagebox.askyesno(
                "确认提交本批",
                f"{phase}第 {batch_index}/{total_batches} 批已填入，共 {count} 条。\n\n{hint}"
                "确认现在点击 PikPak“立即创建”吗？",
                parent=self.root,
            )
            result_queue.put(approved)

        self.root.after(0, ask)
        return result_queue.get()

    def _cdp_wait(self, connection: DevToolsConnection, expression: str, description: str) -> None:
        deadline = time.monotonic() + WAIT_TIMEOUT_SECONDS
        while time.monotonic() < deadline:
            if self.stop_requested.is_set():
                raise RuntimeError("已停止后续批次。")
            if connection.evaluate(expression):
                return
            time.sleep(0.25)
        raise TimeoutError(description)

    def _cdp_prepare_batch(self, connection: DevToolsConnection, batch: list[str]) -> None:
        input_visible = "(() => { const e=document.querySelector('.new-files-dialog .cloud-download-textarea textarea'); return !!e && !!(e.offsetWidth || e.offsetHeight); })()"
        if not connection.evaluate(input_visible):
            opened = connection.evaluate(
                "(() => { const b=[...document.querySelectorAll('button')].find(e=>e.innerText.trim()==='云下载'); "
                "if(!b) return false; b.click(); return true; })()"
            )
            if not opened:
                raise RuntimeError("PikPak 页面未找到“云下载”按钮。")
            self._cdp_wait(connection, input_visible, "等待云下载输入框超时。")

        value = json.dumps("\n".join(batch), ensure_ascii=False)
        filled = connection.evaluate(
            "(() => { const e=document.querySelector('.new-files-dialog .cloud-download-textarea textarea'); "
            f"if(!e) return false; e.focus(); e.value={value}; "
            "e.dispatchEvent(new Event('input',{bubbles:true})); "
            "e.dispatchEvent(new Event('change',{bubbles:true})); return true; })()"
        )
        if not filled:
            raise RuntimeError("无法向 PikPak 云下载输入框填写链接。")

        enabled = "(() => { const b=document.querySelector('.new-files-dialog .el-dialog__footer button.el-button--primary:not(.is-link)'); return !!b && !b.disabled && b.getAttribute('aria-disabled')!=='true'; })()"
        self._cdp_wait(connection, enabled, "链接填写后“立即创建”仍不可用，已停止。")

    def _cdp_submit_batch(self, connection: DevToolsConnection) -> None:
        clicked = connection.evaluate(
            "(() => { const b=document.querySelector('.new-files-dialog .el-dialog__footer button.el-button--primary:not(.is-link)'); "
            "if(!b || b.disabled || b.getAttribute('aria-disabled')==='true') return false; b.click(); return true; })()"
        )
        if not clicked:
            raise RuntimeError("未能点击 PikPak“立即创建”按钮。")
        hidden = "(() => { const e=document.querySelector('.new-files-dialog .cloud-download-textarea textarea'); return !e || !(e.offsetWidth || e.offsetHeight); })()"
        self._cdp_wait(connection, hidden, "提交后云下载窗口没有关闭，已停止后续批次以避免重复提交。")

    def _wait_for_results(self, directory: Path, links: list[str]) -> tuple[list[str], str] | None:
        """等待目录同步，返回最后一次成功扫描的结果。"""
        started = last_change = time.monotonic()
        previous = None
        while not self.stop_requested.is_set():
            pending, complete, unknown = find_incomplete_links(directory, links)
            summary = f"完整 {complete} 条 · 缺失或大小不符 {len(pending)} 条 · 无法核对 {unknown} 条"
            now = time.monotonic()
            if pending != previous:
                previous, last_change = pending, now
            self.root.after(0, lambda status=summary: self.status_var.set(f"等待目录同步 · {status}"))
            if not pending or now - last_change >= RESULT_QUIET_SECONDS or now - started >= RESULT_WAIT_LIMIT_SECONDS:
                return pending, summary
            self.stop_requested.wait(RESULT_POLL_SECONDS)
        return None

    def _run_and_verify(self, handle: int | None, batches: list[list[str]], directory: Path, allow_retry: bool) -> None:
        links = [link for batch in batches for link in batch]
        try:
            if not directory.is_dir():
                raise OSError(f"无法访问下载结果目录 {directory}")
            completed, message = self._run_automation(handle, batches, retry_directory=None if allow_retry else directory)
            if completed:
                result = self._wait_for_results(directory, links)
                if result is not None:
                    pending, message = result
                    if pending and allow_retry and not self.stop_requested.is_set():
                        retry_batches = [pending[i:i + BATCH_SIZE] for i in range(0, len(pending), BATCH_SIZE)]
                        self.root.after(0, lambda: self.progress.configure(maximum=len(retry_batches), value=0))
                        retried, detail = self._run_automation(handle, retry_batches, retry_directory=directory)
                        if retried:
                            result = self._wait_for_results(directory, links)
                            message = f"补下载后核对 · {result[1]}" if result else "已停止补下载后的核对。"
                        else:
                            message = f"补下载 · {detail} 上次核对：{message}"
                else:
                    message = "已停止目录核对。"
        except OSError as exc:
            message = f"无法核对结果目录，流程已停止：{exc}"
        self.root.after(0, lambda: self._finish(message))

    def _run_automation(
        self, handle: int | None, batches: list[list[str]], *, retry_directory: Path | None,
    ) -> tuple[bool, str]:
        clicked_batches = 0
        cancelled = False
        retry = retry_directory is not None
        try:
            connection = self.devtools_connection
            window = None
            if connection is None:
                window = Desktop(backend="uia").window(handle=handle).wrapper_object()
                window.set_focus()

            for batch_index, batch in enumerate(batches, start=1):
                if self.stop_requested.is_set():
                    break

                if retry_directory is not None:
                    batch, _, _ = find_incomplete_links(retry_directory, batch)
                    if not batch:
                        self.root.after(0, lambda current=batch_index: self.progress.configure(value=current))
                        continue

                while batch:
                    self.root.after(
                        0,
                        lambda current=batch_index, current_count=len(batch): self.status_var.set(
                            f"{'补下载' if retry else '正在准备'}第 {current}/{len(batches)} 批（{current_count} 条）……"
                        ),
                    )
                    if connection:
                        self._cdp_prepare_batch(connection, batch)
                    else:
                        input_match = lambda name: INPUT_NAME_KEY in name
                        link_input = find_control(window, "Edit", input_match, enabled=True)
                        if link_input is None:
                            cloud_button = wait_for_control(
                                window,
                                "Button",
                                lambda name: name.strip() == "云下载",
                                enabled=True,
                            )
                            cloud_button.click_input()
                            link_input = wait_for_control(window, "Edit", input_match, enabled=True)

                        link_input.click_input()
                        self._set_clipboard_text("\n".join(batch))
                        link_input.type_keys("^a^v", set_foreground=True, pause=0.01)
                        wait_for_control(
                            window,
                            "Button",
                            lambda name: name.strip() == "立即创建",
                            enabled=True,
                        )

                    if not self._request_batch_approval(batch_index, len(batches), len(batch), retry):
                        cancelled = True
                        break
                    if self.stop_requested.is_set() or retry_directory is None:
                        break

                    pending_now, _, _ = find_incomplete_links(retry_directory, batch)
                    if pending_now == batch:
                        break
                    # 确认期间同步完成的文件移除后，重新填写并确认余下的链接。
                    batch = pending_now

                if cancelled or self.stop_requested.is_set():
                    break
                if not batch:
                    self.root.after(0, lambda current=batch_index: self.progress.configure(value=current))
                    continue

                if connection:
                    self._cdp_submit_batch(connection)
                else:
                    create_button = wait_for_control(
                        window,
                        "Button",
                        lambda name: name.strip() == "立即创建",
                        enabled=True,
                    )
                    create_button.click_input()
                    wait_until_control_hidden(window, "Edit", input_match)

                clicked_batches += 1
                self.root.after(0, lambda current=batch_index: self.progress.configure(value=current))

            if cancelled:
                message = f"已取消后续提交。已点击创建 {clicked_batches}/{len(batches)} 批；当前批次留在输入框中。"
            elif self.stop_requested.is_set():
                message = f"已停止后续批次。已点击创建 {clicked_batches}/{len(batches)} 批。"
            else:
                return True, f"已处理 {len(batches)} 批，实际提交 {clicked_batches} 批。"
            return False, message
        except Exception as exc:
            message = str(exc).strip() or type(exc).__name__
            result = f"自动化中断：已点击创建 {clicked_batches}/{len(batches)} 批。{message}"
            return False, result

    def _finish(self, message: str) -> None:
        self.is_running = False
        self.run_button.configure(state="normal")
        self.retry_button.configure(state="normal")
        self.stop_button.configure(state="disabled")
        self.devtools_button.configure(state="normal")
        self.status_var.set(message)


def main() -> None:
    parser = argparse.ArgumentParser(description="PikPak 云下载助手")
    parser.add_argument("links_file", nargs="?", type=Path, help="启动时载入的链接文件")
    parser.add_argument("--prepare", action="store_true", help="载入后自动填写首批，提交前仍需确认")
    args = parser.parse_args()
    if args.prepare and not args.links_file:
        parser.error("--prepare 需要指定链接文件")
    root = tk.Tk()
    app = PikPakCloudDownloadApp(root)
    if args.links_file and app.load_links(args.links_file) and args.prepare:
        root.after(0, app.start_automation)
    root.mainloop()


if __name__ == "__main__":
    main()
