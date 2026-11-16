"""批量转存工作台的桌面界面。"""

import tkinter as tk
from tkinter import PhotoImage, messagebox
import webbrowser

import ttkbootstrap as ttk

from src.constants import MAIN_TITLE, MAIN_VERSION
from src.operations import TaskRequest, preview_links
from src.utils import create_icon


STATUS_LABELS = {
    'pending': '待处理', 'success': '成功', 'failed': '失败', 'skipped': '已跳过'
}


class MainWindow(ttk.Window):
    """从统一任务服务读取快照，所有 Tk 更新只在主线程执行。"""

    def __init__(self, manager, login, store, open_web, close_web):
        super().__init__(themename='yeti')
        self.manager, self.login, self.store = manager, login, store
        self.open_web, self.close_web = open_web, close_web
        self.icon_path = create_icon()
        self.iconphoto(True, PhotoImage(file=self.icon_path))
        self.title(f'{MAIN_TITLE} {MAIN_VERSION}')
        self.geometry('980x860')
        self.minsize(760, 680)
        self.configure(background='#f3f6fb')
        self.style.configure('App.TFrame', background='#f3f6fb')
        self.style.configure('Card.TFrame', background='#ffffff')
        self.style.configure('Hero.TLabel', background='#f3f6fb', foreground='#16243b', font=('', 19, 'bold'))
        self.style.configure('Muted.TLabel', background='#f3f6fb', foreground='#66758a')
        self.style.configure('CardTitle.TLabel', background='#ffffff', foreground='#213047', font=('', 11, 'bold'))
        self.style.configure('Card.TLabel', background='#ffffff', foreground='#506078')
        self.style.configure('Card.TCheckbutton', background='#ffffff')
        self.style.configure('Card.TRadiobutton', background='#ffffff')
        self.columnconfigure(0, weight=1)
        self.rowconfigure(2, weight=2)
        self.rowconfigure(4, weight=3)
        self._last_task_id = None
        self._last_rows = []
        self._build()
        self.protocol('WM_DELETE_WINDOW', self._close)
        self.after(500, self._poll)

    def _card(self, row, weight=False):
        frame = ttk.Frame(self, style='Card.TFrame', padding=16)
        frame.grid(row=row, column=0, sticky='nsew' if weight else 'ew', padx=22, pady=(0, 10))
        frame.columnconfigure(0, weight=1)
        return frame

    def _build(self):
        header = ttk.Frame(self, style='App.TFrame', padding=(24, 18, 24, 14))
        header.grid(row=0, column=0, sticky='ew')
        header.columnconfigure(0, weight=1)
        ttk.Label(header, text='批量转存工作台', style='Hero.TLabel').grid(row=0, column=0, sticky='w')
        ttk.Label(header, text='分享链接整理、转存、检测与批量分享', style='Muted.TLabel').grid(row=1, column=0, sticky='w', pady=(4, 0))
        ttk.Button(header, text='打开 WebUI', bootstyle='outline-primary', command=self.open_web).grid(row=0, column=1, rowspan=2, sticky='e')

        account = self._card(1)
        ttk.Label(account, text='账号连接', style='CardTitle.TLabel').grid(row=0, column=0, sticky='w')
        self.account_label = ttk.Label(account, text='正在检查登录状态', style='Card.TLabel')
        self.account_label.grid(row=1, column=0, sticky='w', pady=(7, 0))
        buttons = ttk.Frame(account, style='Card.TFrame')
        buttons.grid(row=0, column=1, rowspan=2, sticky='e')
        ttk.Button(buttons, text='已有 Chrome', bootstyle='primary', command=self._existing_login).pack(side='left', padx=3)
        ttk.Button(buttons, text='Chrome 授权页', bootstyle='outline-secondary', command=self._open_authorization).pack(side='left', padx=3)
        ttk.Button(buttons, text='独立窗口登录', bootstyle='outline-primary', command=self._login).pack(side='left', padx=3)
        ttk.Button(buttons, text='取消登录', bootstyle='outline-secondary', command=self.login.cancel).pack(side='left', padx=3)
        ttk.Button(buttons, text='断开连接', bootstyle='outline-danger', command=self._logout).pack(side='left', padx=3)
        ttk.Button(buttons, text='手动 Cookie', bootstyle='link', command=self._toggle_manual).pack(side='left', padx=3)
        ttk.Button(account, text='检测 Chrome 登录', bootstyle='outline-primary',
                   command=self._check_chrome).grid(row=2, column=0, sticky='w', pady=(10, 0))
        self.chrome_status_label = ttk.Label(account, text='已有 Chrome 登录状态：未检测', style='Card.TLabel')
        self.chrome_status_label.grid(row=3, column=0, columnspan=2, sticky='w', pady=(7, 0))
        self.manual_frame = ttk.Frame(account, style='Card.TFrame')
        self.manual_frame.grid(row=4, column=0, columnspan=2, sticky='ew', pady=(10, 0))
        self.manual_frame.columnconfigure(0, weight=1)
        self.manual_entry = ttk.Entry(self.manual_frame, show='•')
        self.manual_entry.grid(row=0, column=0, sticky='ew', padx=(0, 8))
        ttk.Button(self.manual_frame, text='验证并保存', command=self._manual_login).grid(row=0, column=1)
        self.manual_frame.grid_remove()

        work = self._card(2, weight=True)
        work.rowconfigure(3, weight=1)
        ttk.Label(work, text='创建任务', style='CardTitle.TLabel').grid(row=0, column=0, sticky='w')
        modes = ttk.Frame(work, style='Card.TFrame')
        modes.grid(row=0, column=1, sticky='e')
        self.mode_var = tk.StringVar(value='transfer')
        for text, value in [('批量转存', 'transfer'), ('链接检测', 'check'), ('批量分享', 'share')]:
            ttk.Radiobutton(modes, text=text, value=value, variable=self.mode_var,
                            style='Card.TRadiobutton', command=self._mode_changed).pack(side='left', padx=5)
        path_row = ttk.Frame(work, style='Card.TFrame')
        path_row.grid(row=1, column=0, columnspan=2, sticky='ew', pady=(10, 8))
        path_row.columnconfigure(1, weight=1)
        ttk.Label(path_row, text='目标目录', style='Card.TLabel').grid(row=0, column=0, padx=(0, 10))
        self.folder_entry = ttk.Combobox(path_row, values=self.store.folders)
        self.folder_entry.grid(row=0, column=1, sticky='ew')
        self.folder_entry.insert(0, self.store.folder)
        self.links_title = ttk.Label(work, text='分享链接 · 每行一条，支持 ?pwd=xxxx 或链接后附提取码',
                                     style='Card.TLabel')
        self.links_title.grid(row=2, column=0, sticky='w')
        self.preview_label = ttk.Label(work, text='0 条链接', style='Card.TLabel')
        self.preview_label.grid(row=2, column=1, sticky='e')
        link_box = ttk.Frame(work, style='Card.TFrame')
        link_box.grid(row=3, column=0, columnspan=2, sticky='nsew', pady=(6, 0))
        link_box.columnconfigure(0, weight=1)
        link_box.rowconfigure(0, weight=1)
        self.links_text = tk.Text(link_box, height=7, wrap='none', font=('', 10), relief='solid', borderwidth=1)
        self.links_text.grid(row=0, column=0, sticky='nsew')
        self.links_text.bind('<KeyRelease>', self._preview)
        link_scrollbar = ttk.Scrollbar(link_box, command=self.links_text.yview)
        link_scrollbar.grid(row=0, column=1, sticky='ns')
        self.links_text.configure(yscrollcommand=link_scrollbar.set)

        options = self._card(3)
        ttk.Label(options, text='任务选项', style='CardTitle.TLabel').grid(row=0, column=0, sticky='w', pady=(0, 8))
        option_row = ttk.Frame(options, style='Card.TFrame')
        option_row.grid(row=1, column=0, sticky='w')
        self.proxy_var, self.custom_var, self.random_var = tk.BooleanVar(), tk.BooleanVar(), tk.BooleanVar()
        ttk.Checkbutton(option_row, text='使用系统代理', variable=self.proxy_var, style='Card.TCheckbutton').pack(side='left', padx=(0, 18))
        self.custom_check = ttk.Checkbutton(option_row, text='按链接指定子目录', variable=self.custom_var, style='Card.TCheckbutton')
        self.custom_check.pack(side='left', padx=(0, 18))
        self.share_options = ttk.Frame(options, style='Card.TFrame')
        self.share_options.grid(row=2, column=0, sticky='w', pady=(8, 0))
        ttk.Label(self.share_options, text='分享期限', style='Card.TLabel').pack(side='left')
        self.expiry_var = tk.StringVar(value='7 天')
        ttk.Combobox(self.share_options, textvariable=self.expiry_var,
                     values=['1 天', '7 天', '30 天', '永久'], state='readonly', width=8).pack(side='left', padx=(8, 18))
        ttk.Label(self.share_options, text='提取码', style='Card.TLabel').pack(side='left')
        self.password_entry = ttk.Entry(self.share_options, width=8)
        self.password_entry.insert(0, '1234')
        self.password_entry.pack(side='left', padx=8)
        ttk.Checkbutton(self.share_options, text='随机生成', variable=self.random_var,
                        style='Card.TCheckbutton').pack(side='left')
        self.share_options.grid_remove()

        results = self._card(4, weight=True)
        results.rowconfigure(1, weight=1)
        ttk.Label(results, text='逐条结果', style='CardTitle.TLabel').grid(row=0, column=0, sticky='w', pady=(0, 8))
        self.progress_label = ttk.Label(results, text='尚未创建任务', style='Card.TLabel')
        self.progress_label.grid(row=0, column=1, sticky='e')
        table = ttk.Frame(results, style='Card.TFrame')
        table.grid(row=1, column=0, columnspan=2, sticky='nsew')
        table.columnconfigure(0, weight=1)
        table.rowconfigure(0, weight=1)
        self.result_tree = ttk.Treeview(table, columns=('status', 'source', 'message'), show='headings', height=8)
        for col, title, width in [('status', '状态', 78), ('source', '链接或文件', 310), ('message', '结果', 480)]:
            self.result_tree.heading(col, text=title)
            self.result_tree.column(col, width=width, anchor='w', stretch=col != 'status')
        self.result_tree.grid(row=0, column=0, sticky='nsew')
        result_scrollbar = ttk.Scrollbar(table, command=self.result_tree.yview)
        result_scrollbar.grid(row=0, column=1, sticky='ns')
        self.result_tree.configure(yscrollcommand=result_scrollbar.set)
        self.result_tree.bind('<Control-c>', self._copy_result)
        self.result_tree.tag_configure('success', foreground='#167d55')
        self.result_tree.tag_configure('failed', foreground='#c23a43')
        self.result_tree.tag_configure('skipped', foreground='#718096')

        footer = ttk.Frame(self, style='App.TFrame', padding=(24, 2, 24, 18))
        footer.grid(row=5, column=0, sticky='ew')
        footer.columnconfigure(0, weight=1)
        ttk.Label(footer, text='Ctrl+C 可复制选中的结果', style='Muted.TLabel').grid(row=0, column=0, sticky='w')
        self.pause_button = ttk.Button(footer, text='暂停', bootstyle='outline-secondary', command=self._pause_resume)
        self.pause_button.grid(row=0, column=1, padx=6)
        self.start_button = ttk.Button(footer, text='开始批量转存', bootstyle='primary', command=self._start)
        self.start_button.grid(row=0, column=2)

    def _mode_changed(self):
        mode = self.mode_var.get()
        self.start_button.configure(text={'transfer': '开始批量转存', 'check': '开始链接检测', 'share': '开始批量分享'}[mode])
        self.links_title.configure(text='分享来源目录中的文件' if mode == 'share' else '分享链接 · 每行一条，支持 ?pwd=xxxx 或链接后附提取码')
        self.links_text.configure(state='disabled' if mode == 'share' else 'normal')
        self.custom_check.configure(state='normal' if mode == 'transfer' else 'disabled')
        if mode == 'share':
            self.share_options.grid()
        else:
            self.share_options.grid_remove()

    def _preview(self, _event=None):
        result = preview_links(self.links_text.get('1.0', 'end'))
        parts = [f"{result['count']} 条链接"]
        if result['duplicates']:
            parts.append(f"{len(result['duplicates'])} 条重复")
        if result['invalid']:
            parts.append('无效行：' + '、'.join(map(str, result['invalid'][:8])))
        self.preview_label.configure(text=' · '.join(parts))

    def _login(self):
        try:
            self.login.start_browser()
        except ValueError as error:
            messagebox.showwarning('登录', str(error), parent=self)

    def _existing_login(self):
        try:
            self.login.start_existing_browser()
        except ValueError as error:
            messagebox.showwarning('已有 Chrome', str(error), parent=self)

    def _check_chrome(self):
        try:
            self.login.check_existing_browser()
        except ValueError as error:
            messagebox.showwarning('Chrome 登录检测', str(error), parent=self)

    def _open_authorization(self):
        try:
            self.login.open_existing_authorization_page()
        except RuntimeError as error:
            messagebox.showwarning('Chrome 授权', str(error), parent=self)

    def _logout(self):
        self.login.logout()

    def _toggle_manual(self):
        if self.manual_frame.winfo_ismapped():
            self.manual_frame.grid_remove()
        else:
            self.manual_frame.grid()

    def _manual_login(self):
        cookie = self.manual_entry.get()
        self.manual_entry.delete(0, 'end')
        try:
            self.login.set_manual(cookie)
        except ValueError as error:
            messagebox.showwarning('登录', str(error), parent=self)

    def _start(self):
        request = TaskRequest(mode=self.mode_var.get(), folder=self.folder_entry.get(),
                              links=self.links_text.get('1.0', 'end'), trust_env=self.proxy_var.get(),
                              custom_mode=self.custom_var.get(), expiry=self.expiry_var.get(),
                              password=self.password_entry.get(), random_password=self.random_var.get())
        try:
            self.manager.start(request)
        except (ValueError, RuntimeError) as error:
            messagebox.showwarning('无法创建任务', str(error), parent=self)

    def _pause_resume(self):
        task = self.manager.snapshot()
        if not task:
            return
        try:
            if task['status'] == 'running':
                self.manager.pause(task['id'])
            elif task['status'] == 'paused':
                self.manager.resume(task['id'])
        except ValueError:
            pass

    def _copy_result(self, _event):
        selected = self.result_tree.selection()
        if selected:
            rows = ['\t'.join(self.result_tree.item(row, 'values')) for row in selected]
            self.clipboard_clear()
            self.clipboard_append('\n'.join(rows))

    def _poll(self):
        login = self.login.status()
        self.account_label.configure(text=login['message'])
        self.chrome_status_label.configure(text=self.login.chrome_status()['message'])
        # 任务启动会更新目录历史，刷新下拉候选
        self.folder_entry.configure(values=self.store.folders)
        task = self.manager.snapshot()
        if task:
            self.progress_label.configure(text=f"{task['message']} · {task['completed']}/{task['total']}")
            active = task['status'] in {'running', 'paused'}
            self.start_button.configure(state='disabled' if active else 'normal')
            self.pause_button.configure(state='normal' if active else 'disabled',
                                        text='继续' if task['status'] == 'paused' else '暂停')
            if task['id'] != self._last_task_id:
                self.result_tree.delete(*self.result_tree.get_children())
                self._last_task_id, self._last_rows = task['id'], []
            for index, item in enumerate(task['items']):
                values = (STATUS_LABELS.get(item['status'], item['status']), item['source'], item['message'])
                if index >= len(self._last_rows):
                    self.result_tree.insert('', 'end', iid=str(index), values=values, tags=(item['status'],))
                    self._last_rows.append(values)
                elif values != self._last_rows[index]:
                    self.result_tree.item(str(index), values=values, tags=(item['status'],))
                    self._last_rows[index] = values
        self.after(500, self._poll)

    def _close(self):
        self.close_web()
        self.destroy()

    def run(self):
        self.mainloop()
