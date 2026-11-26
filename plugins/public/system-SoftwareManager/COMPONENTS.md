# system-SoftwareManager 组件规范

| 现有组件或交互区 | 实现参考 |
| --- | --- |
| 软件列表、分类导航与软件管理操作 | [界面与实现入口](.software-manager/app/main.py)、[布局与样式参考](.software-manager/app/static) |

组件的输入、事件及支持的状态以对应实现为准。修改时核对默认行为、现有禁用条件与反馈，复用已有输入和事件约定。新增组件时在此登记其用途、输入、状态和交互入口。

退出按钮发送同源 `POST /api/shutdown`。请求期间停用按钮，失败后恢复操作。
