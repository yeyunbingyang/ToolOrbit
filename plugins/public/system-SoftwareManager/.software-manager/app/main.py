from __future__ import annotations

import csv
import hashlib
import mimetypes
import json
import re
import shutil
import time
import sqlite3
import subprocess
import uuid
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field


ROOT = Path(__file__).resolve().parents[2]
MANAGER = ROOT / ".software-manager"
DATA = MANAGER / "storage"
DATABASE = DATA / "software-manager.db"
TRASH = MANAGER / "trash"
BACKUPS = DATA / "backups"
PLANS = MANAGER / "plans"
REVISIONS = DATA / "revisions"
INBOX = ROOT / "未归档"
MOC = ROOT / "01-软件工具" / "软件工具-MOC.md"
APP_DIR = Path(__file__).parent
for directory in (DATA, TRASH, BACKUPS, PLANS, REVISIONS, INBOX):
    directory.mkdir(parents=True, exist_ok=True)

DEFAULT_CATEGORIES = [
    "01 个人效能与办公 (Personal Productivity)",
    "01-软件工具",
    "02 多媒体工具 (Media Tools)",
    "03 系统增强与工具 (System Utilities)",
    "04 网络与传输 (Network & Transfer)",
    "05 开发者工具与环境 (Developer Tools)",
    "06 AI 与前沿技术 (AI & Innovation)",
]


def now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def safe_name(value: str) -> str:
    value = value.strip()
    if not value or value in {".", ".."} or re.search(r'[<>:"/\\|?*]', value):
        raise HTTPException(422, "名称不能为空，且不能包含 Windows 路径非法字符")
    return value


def within_root(path: Path) -> bool:
    try:
        path.resolve().relative_to(ROOT)
        return True
    except ValueError:
        return False


def require_managed_path(value: str | Path) -> Path:
    path = Path(value).resolve()
    if not within_root(path) or MANAGER in (path, *path.parents):
        raise HTTPException(400, "只能操作软件资源库根目录内的业务文件")
    return path


TEXT_EXTENSIONS = {".md", ".txt", ".json", ".yaml", ".yml", ".ini", ".cfg", ".py", ".js", ".ts", ".css", ".html", ".xml", ".csv", ".log"}
PACKAGE_EXTENSIONS = {".exe", ".msi", ".msix", ".zip", ".7z", ".rar", ".iso", ".apk", ".jar"}


def file_hash(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def safe_child(root: Path, relative_path: str) -> Path:
    if not relative_path or Path(relative_path).is_absolute():
        raise HTTPException(422, "文件路径必须是目录内的相对路径")
    candidate = (root / relative_path).resolve()
    try:
        candidate.relative_to(root.resolve())
    except ValueError:
        raise HTTPException(400, "文件路径超出允许目录")
    if MANAGER in (candidate, *candidate.parents):
        raise HTTPException(400, "不能操作系统元数据目录")
    return candidate


def text_file(path: Path) -> bool:
    return path.suffix.lower() in TEXT_EXTENSIONS


def note_path(folder_path: str | Path) -> Path:
    return require_managed_path(folder_path) / "资料" / "软件说明.md"


def normalise_tags(values: list[str]) -> list[str]:
    result: list[str] = []
    for value in values:
        value = value.strip()
        if value and value not in result:
            result.append(value[:60])
    return result


def format_note(item: dict[str, Any], tags: list[str], body: str = "") -> str:
    metadata = [
        "---",
        f"website: {json.dumps(item.get('website', ''), ensure_ascii=False)}",
        f"description: {json.dumps(item.get('description', ''), ensure_ascii=False)}",
        f"notes: {json.dumps(item.get('notes', ''), ensure_ascii=False)}",
        f"tags: {json.dumps(tags, ensure_ascii=False)}",
        "---",
        "",
    ]
    if not body.strip():
        body = f"# {item['name']}\n\n在这里记录安装说明、使用经验和相关链接。\n"
    return "\n".join(metadata) + body.lstrip("\n")


def parse_note(content: str) -> tuple[dict[str, Any], str]:
    if not content.startswith("---\n"):
        return {}, content
    end = content.find("\n---", 4)
    if end == -1:
        return {}, content
    values: dict[str, Any] = {}
    for line in content[4:end].splitlines():
        if ":" not in line:
            continue
        key, value = line.split(":", 1)
        key, value = key.strip(), value.strip()
        try:
            values[key] = json.loads(value)
        except json.JSONDecodeError:
            values[key] = value.strip('"')
    return values, content[end + 4:].lstrip("\n")


@contextmanager
def db():
    connection = sqlite3.connect(DATABASE)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    try:
        yield connection
        connection.commit()
    finally:
        connection.close()


def init_db() -> None:
    with db() as connection:
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS categories (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                sort_order INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS software (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                category_id INTEGER NOT NULL REFERENCES categories(id),
                software_type TEXT NOT NULL DEFAULT '',
                website TEXT NOT NULL DEFAULT '',
                description TEXT NOT NULL DEFAULT '',
                icon_path TEXT NOT NULL DEFAULT '',
                notes TEXT NOT NULL DEFAULT '',
                folder_path TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE(name, category_id)
            );
            CREATE TABLE IF NOT EXISTS versions (
                id INTEGER PRIMARY KEY,
                software_id INTEGER NOT NULL REFERENCES software(id) ON DELETE CASCADE,
                version_number TEXT NOT NULL,
                released_at TEXT NOT NULL DEFAULT '',
                release_notes TEXT NOT NULL DEFAULT '',
                is_recommended INTEGER NOT NULL DEFAULT 0,
                is_current INTEGER NOT NULL DEFAULT 0,
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE(software_id, version_number)
            );
            CREATE TABLE IF NOT EXISTS assets (
                id INTEGER PRIMARY KEY,
                version_id INTEGER NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
                filename TEXT NOT NULL,
                file_path TEXT NOT NULL UNIQUE,
                architecture TEXT NOT NULL DEFAULT '',
                asset_type TEXT NOT NULL DEFAULT '',
                source_action TEXT NOT NULL DEFAULT '',
                file_status TEXT NOT NULL DEFAULT '正常',
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS operations (
                id INTEGER PRIMARY KEY,
                batch_id TEXT NOT NULL,
                operation_type TEXT NOT NULL,
                entity_type TEXT NOT NULL,
                entity_id INTEGER,
                summary TEXT NOT NULL,
                source_path TEXT NOT NULL DEFAULT '',
                target_path TEXT NOT NULL DEFAULT '',
                payload TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                restored_at TEXT NOT NULL DEFAULT ''
            );
            CREATE TABLE IF NOT EXISTS imports (
                id INTEGER PRIMARY KEY,
                source_path TEXT NOT NULL,
                imported_at TEXT NOT NULL,
                result_json TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS tags (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL UNIQUE
            );
            CREATE TABLE IF NOT EXISTS software_tags (
                software_id INTEGER NOT NULL REFERENCES software(id) ON DELETE CASCADE,
                tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
                PRIMARY KEY (software_id, tag_id)
            );
            CREATE TABLE IF NOT EXISTS file_revisions (
                id INTEGER PRIMARY KEY,
                software_id INTEGER NOT NULL REFERENCES software(id) ON DELETE CASCADE,
                relative_path TEXT NOT NULL,
                revision_path TEXT NOT NULL,
                previous_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS inbox_batches (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                folder_path TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT '待整理',
                suggestion_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                archived_at TEXT NOT NULL DEFAULT ''
            );
            """
        )
        for index, category in enumerate(DEFAULT_CATEGORIES):
            connection.execute(
                "INSERT OR IGNORE INTO categories(name, sort_order) VALUES (?, ?)",
                (category, index),
            )
        for item in rows(connection, "SELECT id, software_type FROM software"):
            if item["software_type"].strip():
                set_tags(connection, item["id"], [item["software_type"]])
        for item in rows(connection, "SELECT * FROM software"):
            ensure_software_note(connection, item)


def rows(connection: sqlite3.Connection, query: str, args: tuple = ()) -> list[dict[str, Any]]:
    return [dict(item) for item in connection.execute(query, args).fetchall()]


def get_tags(connection: sqlite3.Connection, software_id: int) -> list[str]:
    return [item["name"] for item in rows(connection, "SELECT t.name FROM tags t JOIN software_tags st ON st.tag_id=t.id WHERE st.software_id=? ORDER BY t.name COLLATE NOCASE", (software_id,))]


def set_tags(connection: sqlite3.Connection, software_id: int, values: list[str]) -> list[str]:
    tags = normalise_tags(values)
    connection.execute("DELETE FROM software_tags WHERE software_id=?", (software_id,))
    for tag in tags:
        connection.execute("INSERT OR IGNORE INTO tags(name) VALUES (?)", (tag,))
        tag_id = connection.execute("SELECT id FROM tags WHERE name=?", (tag,)).fetchone()[0]
        connection.execute("INSERT OR IGNORE INTO software_tags(software_id, tag_id) VALUES (?, ?)", (software_id, tag_id))
    return tags


def ensure_software_note(connection: sqlite3.Connection, item: dict[str, Any] | sqlite3.Row) -> Path:
    data = dict(item)
    path = note_path(data["folder_path"])
    path.parent.mkdir(parents=True, exist_ok=True)
    tags = get_tags(connection, data["id"])
    if not path.exists():
        path.write_text(format_note(data, tags), encoding="utf-8")
    else:
        content = path.read_text(encoding="utf-8", errors="replace")
        metadata, body = parse_note(content)
        if not metadata:
            path.write_text(format_note(data, tags, content), encoding="utf-8")
    return path


def log_operation(
    connection: sqlite3.Connection,
    batch_id: str,
    operation_type: str,
    entity_type: str,
    entity_id: int | None,
    summary: str,
    source_path: str = "",
    target_path: str = "",
    payload: dict[str, Any] | None = None,
) -> None:
    connection.execute(
        """INSERT INTO operations(batch_id, operation_type, entity_type, entity_id, summary,
           source_path, target_path, payload, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (batch_id, operation_type, entity_type, entity_id, summary, source_path, target_path,
         json.dumps(payload or {}, ensure_ascii=False), now()),
    )


def category(connection: sqlite3.Connection, category_id: int) -> dict[str, Any]:
    item = connection.execute("SELECT * FROM categories WHERE id = ?", (category_id,)).fetchone()
    if not item:
        raise HTTPException(404, "分类不存在")
    return dict(item)


def software_folder(category_name: str, name: str, software_type: str = "") -> Path:
    """生成扁平的软件目录，子分类仅作为软件名前缀保存。"""
    subcategory = software_type.strip()
    prefix = f"{safe_name(subcategory)}-" if subcategory else ""
    return ROOT / safe_name(category_name) / f"{prefix}{safe_name(name)}"


SUBCATEGORY_ALIASES = {
    "3D设计": "3D建模", "AI 文本": "AI文本", "AI 绘画": "AI绘画",
    "ARCTIME_PRO_4.5_WIN64": "字幕工具", "BT 下载": "下载工具",
    "Checkpoint": "AI绘画模型", "ComfyUI-aki": "AI绘画", "ComfyUI-aki-v2": "AI绘画",
    "Data": "系统工具", "IDE与编辑器": "开发工具", "IObit Uninstaller": "清理卸载",
    "MP3友好": "音乐播放", "Microsoft Office": "办公套件", "PDF 编辑器": "PDF",
    "app": "代理工具", "win": "代理工具", "flac无损": "音乐下载",
    "lora": "AI绘画模型", "ncm 到 mp3  flac": "音频转换", "专业排版设计": "排版设计",
    "写实": "AI绘画模型", "号恢复软件DiskGenius": "数据恢复", "图像转换工具": "图像转换",
    "图形化的 ncmdump 工具": "音频转换", "图形绘制软件": "图形绘制",
    "图标制作工具": "图标设计", "图片加水印": "图像加水印", "图片去水印工具": "图像去水印",
    "图片处理": "图像处理", "图片查看": "图片浏览", "动漫": "AI绘画模型",
    "字幕": "字幕工具", "屏幕录制工具": "屏幕录制", "文本编辑和排版": "排版设计",
    "文本转语音【AI模型】": "AI语音合成", "查看": "图片浏览", "终端与远程工具": "终端工具",
}

SOFTWARE_SUBCATEGORY_OVERRIDES = {
    ".launcher": "AI绘画", "ensp -": "网络模拟器", "Lada": "视频马赛克修复",
    "NeeView": "漫画阅读", "resources": "字幕工具", "x64": "系统工具", "赠品": "数据恢复资料",
}


def normalised_subcategory(name: str, software_type: str) -> str | None:
    """将导入残留或同义子分类收敛为面向功能的中文名称。"""
    if name in SOFTWARE_SUBCATEGORY_OVERRIDES:
        return SOFTWARE_SUBCATEGORY_OVERRIDES[name]
    current = software_type.strip()
    if not current:
        return None
    return SUBCATEGORY_ALIASES.get(current, current)


def software_detail(connection: sqlite3.Connection, software_id: int) -> dict[str, Any]:
    record = connection.execute(
        """SELECT s.*, c.name AS category_name FROM software s
           JOIN categories c ON c.id = s.category_id WHERE s.id = ?""", (software_id,)
    ).fetchone()
    if not record:
        raise HTTPException(404, "软件不存在")
    result = dict(record)
    result["tags"] = get_tags(connection, software_id)
    result["note_path"] = str(ensure_software_note(connection, result))
    result["versions"] = rows(connection, "SELECT * FROM versions WHERE software_id=? ORDER BY is_current DESC, is_recommended DESC, released_at DESC, id DESC", (software_id,))
    for version in result["versions"]:
        version["assets"] = rows(connection, "SELECT * FROM assets WHERE version_id=? ORDER BY id DESC", (version["id"],))
        for asset in version["assets"]:
            asset["file_status"] = "正常" if Path(asset["file_path"]).exists() else "缺失"
    return result


class SoftwareInput(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    category_id: int
    software_type: str = ""
    website: str = ""
    description: str = ""
    icon_path: str = ""
    notes: str = ""
    tags: list[str] = []


class VersionInput(BaseModel):
    version_number: str = Field(min_length=1, max_length=100)
    released_at: str = ""
    release_notes: str = ""
    is_recommended: bool = False
    is_current: bool = False
    notes: str = ""


class AssetInput(BaseModel):
    source_path: str
    architecture: str = ""
    asset_type: str = ""
    action: Literal["move", "copy"] = "move"


class ConfirmInput(BaseModel):
    plan: dict[str, Any]


class TextContentInput(BaseModel):
    relative_path: str
    content: str
    expected_hash: str


class UploadEntry(BaseModel):
    relative_path: str
    size: int = Field(ge=0, le=20 * 1024 * 1024 * 1024)


class UploadManifest(BaseModel):
    area: Literal["资料", "软件包"]
    files: list[UploadEntry] = Field(min_length=1, max_length=2000)
    version_id: int | None = None


class InboxArchiveInput(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    category_id: int
    software_type: str = ""
    tags: list[str] = []
    version_number: str = ""
    document_paths: list[str] = []
    package_paths: list[str] = []


app = FastAPI(title="软件资源库", docs_url="/api/docs")
app.mount("/static", StaticFiles(directory=APP_DIR / "static"), name="static")


@app.on_event("startup")
def startup() -> None:
    init_db()


@app.middleware("http")
async def log_request(request: Request, call_next):
    server = request.scope.get("server")
    authority = f"127.0.0.1:{server[1]}" if server else ""
    if not authority or request.headers.get("host") != authority:
        return JSONResponse({"detail": "请求地址无效。"}, status_code=403)
    if request.method not in {"GET", "HEAD", "OPTIONS"} and request.headers.get("origin") != f"http://{authority}":
        return JSONResponse({"detail": "请求来源无效。"}, status_code=403)
    started = time.monotonic()
    status = 500
    try:
        response = await call_next(request)
        status = response.status_code
        return response
    finally:
        stamp = datetime.now().astimezone().isoformat()
        elapsed = (time.monotonic() - started) * 1000
        print(f"[请求] {stamp} {request.method} {request.url.path!r} → {status} · {elapsed:.1f} ms")


@app.get("/")
def home() -> FileResponse:
    return FileResponse(APP_DIR / "static" / "index.html")


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "root": str(ROOT)}


@app.post("/api/shutdown")
async def shutdown(request: Request) -> dict[str, bool]:
    server = getattr(app.state, "server", None)
    if server is None:
        raise HTTPException(503, "当前运行方式未注册退出入口。")
    server.should_exit = True
    return {"ok": True}


@app.get("/favicon.ico")
def favicon() -> Response:
    return Response(status_code=204)


@app.get("/api/categories")
def list_categories() -> list[dict[str, Any]]:
    with db() as connection:
        return rows(connection, "SELECT c.*, COUNT(s.id) AS software_count FROM categories c LEFT JOIN software s ON s.category_id=c.id GROUP BY c.id ORDER BY c.sort_order, c.name")


@app.get("/api/tags")
def list_tags() -> list[dict[str, Any]]:
    with db() as connection:
        return rows(connection, "SELECT t.id, t.name, COUNT(st.software_id) AS software_count FROM tags t LEFT JOIN software_tags st ON st.tag_id=t.id GROUP BY t.id ORDER BY software_count DESC, t.name COLLATE NOCASE")


@app.post("/api/categories")
def create_category(payload: dict[str, str]) -> dict[str, Any]:
    name = safe_name(payload.get("name", ""))
    with db() as connection:
        try:
            cursor = connection.execute("INSERT INTO categories(name, sort_order) VALUES (?, ?)", (name, 999))
        except sqlite3.IntegrityError:
            raise HTTPException(409, "分类已存在")
        (ROOT / name).mkdir(exist_ok=True)
        return {"id": cursor.lastrowid, "name": name}


@app.put("/api/categories/{category_id}")
def update_category(category_id: int, payload: dict[str, str]) -> dict[str, Any]:
    name = safe_name(payload.get("name", ""))
    with db() as connection:
        current = category(connection, category_id)
        old_root, new_root = ROOT / current["name"], ROOT / name
        if old_root != new_root and new_root.exists():
            raise HTTPException(409, "目标分类目录已存在")
        if old_root.exists() and old_root != new_root:
            shutil.move(str(old_root), str(new_root))
            connection.execute("UPDATE software SET folder_path=REPLACE(folder_path, ?, ?), updated_at=? WHERE category_id=?", (str(old_root), str(new_root), now(), category_id))
        try:
            connection.execute("UPDATE categories SET name=? WHERE id=?", (name, category_id))
        except sqlite3.IntegrityError:
            raise HTTPException(409, "分类名称已存在")
        log_operation(connection, str(uuid.uuid4()), "编辑", "分类", category_id, f"编辑分类：{name}", str(old_root), str(new_root))
        return {"id": category_id, "name": name}


@app.delete("/api/categories/{category_id}")
def delete_category(category_id: int) -> dict[str, bool]:
    with db() as connection:
        item = category(connection, category_id)
        if connection.execute("SELECT 1 FROM software WHERE category_id=?", (category_id,)).fetchone():
            raise HTTPException(409, "分类仍有软件，不能删除")
        folder = ROOT / item["name"]
        if folder.exists() and any(folder.iterdir()):
            raise HTTPException(409, "分类目录仍含文件，不能删除")
        if folder.exists():
            folder.rmdir()
        connection.execute("DELETE FROM categories WHERE id=?", (category_id,))
        log_operation(connection, str(uuid.uuid4()), "删除", "分类", category_id, f"删除分类：{item['name']}", str(folder))
        return {"ok": True}


@app.get("/api/software")
def list_software(
    q: str = "", category_id: int | None = None, software_type: str = "",
    recommended_only: bool = False, file_status: str = "", tag: str = "",
) -> list[dict[str, Any]]:
    clauses, args = ["1=1"], []
    if q:
        clauses.append("(s.name LIKE ? OR s.description LIKE ? OR s.notes LIKE ?)")
        args.extend([f"%{q}%"] * 3)
    if category_id:
        clauses.append("s.category_id=?")
        args.append(category_id)
    if software_type:
        clauses.append("s.software_type=?")
        args.append(software_type)
    if tag:
        clauses.append("EXISTS (SELECT 1 FROM software_tags st JOIN tags t ON t.id=st.tag_id WHERE st.software_id=s.id AND t.name=?)")
        args.append(tag)
    if recommended_only:
        clauses.append("EXISTS (SELECT 1 FROM versions v WHERE v.software_id=s.id AND v.is_recommended=1)")
    query = f"""SELECT s.*, c.name AS category_name,
        COUNT(DISTINCT v.id) AS version_count,
        MAX(CASE WHEN v.is_current=1 THEN v.version_number END) AS current_version
        FROM software s JOIN categories c ON c.id=s.category_id
        LEFT JOIN versions v ON v.software_id=s.id
        WHERE {' AND '.join(clauses)} GROUP BY s.id ORDER BY s.updated_at DESC, s.name"""
    with db() as connection:
        result = rows(connection, query, tuple(args))
        if file_status == "missing":
            missing_ids = {
                item["software_id"] for item in rows(
                    connection,
                    "SELECT v.software_id, a.file_path FROM versions v JOIN assets a ON a.version_id=v.id",
                ) if not Path(item["file_path"]).exists()
            }
            result = [item for item in result if item["id"] in missing_ids]
        return result


@app.get("/api/software/{software_id}")
def get_software(software_id: int) -> dict[str, Any]:
    with db() as connection:
        return software_detail(connection, software_id)


@app.post("/api/software/preview")
def preview_create_software(payload: SoftwareInput) -> dict[str, Any]:
    with db() as connection:
        cat = category(connection, payload.category_id)
        target = software_folder(cat["name"], payload.name, payload.software_type)
        duplicate = connection.execute("SELECT 1 FROM software WHERE name=? AND category_id=?", (payload.name.strip(), payload.category_id)).fetchone()
    return {
        "kind": "software-create", "payload": payload.model_dump(), "target": str(target),
        "will_create": [str(target / "资料"), str(target / "软件包")],
        "conflict": bool(duplicate or target.exists()),
        "message": "确认后会登记软件并创建标准目录。" if not (duplicate or target.exists()) else "目标目录或同分类软件已存在，不能执行。",
    }


@app.post("/api/software/confirm")
def confirm_create_software(body: ConfirmInput) -> dict[str, Any]:
    plan = body.plan
    if plan.get("kind") != "software-create" or plan.get("conflict"):
        raise HTTPException(400, "无效或存在冲突的创建计划")
    payload = SoftwareInput(**plan["payload"])
    with db() as connection:
        cat = category(connection, payload.category_id)
        target = software_folder(cat["name"], payload.name, payload.software_type)
        if target.exists():
            raise HTTPException(409, "目标目录已存在，请重新预览")
        stamp = now()
        target.mkdir(parents=True)
        (target / "资料").mkdir()
        (target / "软件包").mkdir()
        cursor = connection.execute(
            """INSERT INTO software(name, category_id, software_type, website, description, icon_path, notes, folder_path, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (payload.name.strip(), payload.category_id, payload.software_type.strip(), payload.website.strip(), payload.description.strip(), payload.icon_path.strip(), payload.notes.strip(), str(target), stamp, stamp),
        )
        set_tags(connection, cursor.lastrowid, payload.tags or ([payload.software_type] if payload.software_type.strip() else []))
        ensure_software_note(connection, {"id": cursor.lastrowid, **payload.model_dump(), "folder_path": str(target)})
        batch = str(uuid.uuid4())
        log_operation(connection, batch, "创建", "软件", cursor.lastrowid, f"创建软件：{payload.name.strip()}", target_path=str(target))
        return software_detail(connection, cursor.lastrowid)


@app.put("/api/software/{software_id}")
def update_software(software_id: int, payload: SoftwareInput) -> dict[str, Any]:
    with db() as connection:
        current = software_detail(connection, software_id)
        cat = category(connection, payload.category_id)
        target = software_folder(cat["name"], payload.name, payload.software_type)
        current_path = Path(current["folder_path"])
        if target != current_path and target.exists():
            raise HTTPException(409, "目标目录已存在，请先处理重名目录")
        if target != current_path and current_path.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(current_path), str(target))
        stamp = now()
        connection.execute(
            """UPDATE software SET name=?, category_id=?, software_type=?, website=?, description=?, icon_path=?, notes=?, folder_path=?, updated_at=? WHERE id=?""",
            (payload.name.strip(), payload.category_id, payload.software_type.strip(), payload.website.strip(), payload.description.strip(), payload.icon_path.strip(), payload.notes.strip(), str(target), stamp, software_id),
        )
        set_tags(connection, software_id, payload.tags or ([payload.software_type] if payload.software_type.strip() else []))
        updated = {"id": software_id, **payload.model_dump(), "folder_path": str(target)}
        note = note_path(target)
        metadata, body = parse_note(note.read_text(encoding="utf-8", errors="replace")) if note.exists() else ({}, "")
        note.write_text(format_note(updated, get_tags(connection, software_id), body), encoding="utf-8")
        log_operation(connection, str(uuid.uuid4()), "编辑", "软件", software_id, f"编辑软件：{payload.name.strip()}", str(current_path), str(target))
        return software_detail(connection, software_id)


@app.post("/api/software/{software_id}/delete-preview")
def preview_delete_software(software_id: int) -> dict[str, Any]:
    with db() as connection:
        item = software_detail(connection, software_id)
    source = require_managed_path(item["folder_path"])
    target = TRASH / f"{datetime.now():%Y%m%d-%H%M%S}_{software_id}_{source.name}"
    return {"kind": "software-delete", "software_id": software_id, "source": str(source), "target": str(target), "exists": source.exists(), "message": "确认后会将资料与安装包移入系统回收站，并删除数据库记录。"}


@app.post("/api/software/{software_id}/delete-confirm")
def confirm_delete_software(software_id: int, body: ConfirmInput) -> dict[str, Any]:
    plan = body.plan
    if plan.get("kind") != "software-delete" or plan.get("software_id") != software_id:
        raise HTTPException(400, "无效的删除计划")
    with db() as connection:
        item = software_detail(connection, software_id)
        source, target = require_managed_path(item["folder_path"]), Path(plan["target"])
        if source.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(source), str(target))
        snapshot = item
        connection.execute("DELETE FROM software WHERE id=?", (software_id,))
        batch = str(uuid.uuid4())
        log_operation(connection, batch, "删除", "软件", software_id, f"删除软件：{item['name']}", str(source), str(target), snapshot)
        return {"ok": True, "batch_id": batch}


@app.post("/api/software/{software_id}/versions")
def create_version(software_id: int, payload: VersionInput) -> dict[str, Any]:
    with db() as connection:
        software_detail(connection, software_id)
        if payload.is_current:
            connection.execute("UPDATE versions SET is_current=0 WHERE software_id=?", (software_id,))
        try:
            cursor = connection.execute(
                """INSERT INTO versions(software_id, version_number, released_at, release_notes, is_recommended, is_current, notes, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (software_id, payload.version_number.strip(), payload.released_at, payload.release_notes.strip(), int(payload.is_recommended), int(payload.is_current), payload.notes.strip(), now(), now()),
            )
        except sqlite3.IntegrityError:
            raise HTTPException(409, "该软件已存在相同版本号")
        log_operation(connection, str(uuid.uuid4()), "创建", "版本", cursor.lastrowid, f"新增版本：{payload.version_number}")
        return dict(connection.execute("SELECT * FROM versions WHERE id=?", (cursor.lastrowid,)).fetchone())


@app.put("/api/versions/{version_id}")
def update_version(version_id: int, payload: VersionInput) -> dict[str, Any]:
    with db() as connection:
        current = connection.execute("SELECT * FROM versions WHERE id=?", (version_id,)).fetchone()
        if not current:
            raise HTTPException(404, "版本不存在")
        if payload.is_current:
            connection.execute("UPDATE versions SET is_current=0 WHERE software_id=?", (current["software_id"],))
        try:
            connection.execute("""UPDATE versions SET version_number=?, released_at=?, release_notes=?, is_recommended=?, is_current=?, notes=?, updated_at=? WHERE id=?""", (payload.version_number.strip(), payload.released_at, payload.release_notes.strip(), int(payload.is_recommended), int(payload.is_current), payload.notes.strip(), now(), version_id))
        except sqlite3.IntegrityError:
            raise HTTPException(409, "该软件已存在相同版本号")
        log_operation(connection, str(uuid.uuid4()), "编辑", "版本", version_id, f"编辑版本：{payload.version_number}")
        return dict(connection.execute("SELECT * FROM versions WHERE id=?", (version_id,)).fetchone())


@app.post("/api/versions/{version_id}/delete-preview")
def preview_delete_version(version_id: int) -> dict[str, Any]:
    with db() as connection:
        version = connection.execute("SELECT * FROM versions WHERE id=?", (version_id,)).fetchone()
        if not version:
            raise HTTPException(404, "版本不存在")
        assets = rows(connection, "SELECT * FROM assets WHERE version_id=?", (version_id,))
    trash_folder = TRASH / f"{datetime.now():%Y%m%d-%H%M%S}_version_{version_id}"
    entries = []
    for asset in assets:
        source = require_managed_path(asset["file_path"])
        entries.append({"asset_id": asset["id"], "source": str(source), "target": str(trash_folder / source.name), "exists": source.exists()})
    return {"kind": "version-delete", "version_id": version_id, "version": dict(version), "assets": entries, "target": str(trash_folder), "message": "确认后会将该版本的所有安装包移入系统回收站。"}


@app.post("/api/versions/{version_id}/delete-confirm")
def confirm_delete_version(version_id: int, body: ConfirmInput) -> dict[str, Any]:
    plan = body.plan
    if plan.get("kind") != "version-delete" or plan.get("version_id") != version_id:
        raise HTTPException(400, "无效的版本删除计划")
    with db() as connection:
        version = connection.execute("SELECT * FROM versions WHERE id=?", (version_id,)).fetchone()
        if not version:
            raise HTTPException(404, "版本不存在")
        assets = rows(connection, "SELECT * FROM assets WHERE version_id=?", (version_id,))
        archived = []
        for asset in assets:
            source = require_managed_path(asset["file_path"])
            target = Path(plan["target"]) / source.name
            if source.exists():
                target.parent.mkdir(parents=True, exist_ok=True)
                if target.exists():
                    raise HTTPException(409, f"回收站目标已存在：{target.name}")
                shutil.move(str(source), str(target))
            archived.append({"asset": asset, "trash_path": str(target)})
        snapshot = {"version": dict(version), "assets": archived}
        connection.execute("DELETE FROM versions WHERE id=?", (version_id,))
        batch = str(uuid.uuid4())
        log_operation(connection, batch, "删除", "版本", version_id, f"删除版本：{version['version_number']}", "", str(plan["target"]), snapshot)
        return {"ok": True, "batch_id": batch}


@app.post("/api/versions/{version_id}/assets/preview")
def preview_asset(version_id: int, payload: AssetInput) -> dict[str, Any]:
    source = Path(payload.source_path).resolve()
    if not source.is_file():
        raise HTTPException(422, "请选择存在的本地文件")
    with db() as connection:
        version = connection.execute("SELECT v.*, s.folder_path FROM versions v JOIN software s ON s.id=v.software_id WHERE v.id=?", (version_id,)).fetchone()
        if not version:
            raise HTTPException(404, "版本不存在")
    target = require_managed_path(version["folder_path"]) / "软件包" / source.name
    return {"kind": "asset-add", "version_id": version_id, "source": str(source), "target": str(target), "action": payload.action, "architecture": payload.architecture, "asset_type": payload.asset_type, "conflict": target.exists(), "message": "确认后会将安装包纳入版本。" if not target.exists() else "目标位置已有同名文件，不能覆盖。"}


@app.post("/api/versions/{version_id}/assets/confirm")
def confirm_asset(version_id: int, body: ConfirmInput) -> dict[str, Any]:
    plan = body.plan
    if plan.get("kind") != "asset-add" or plan.get("version_id") != version_id or plan.get("conflict"):
        raise HTTPException(400, "无效或冲突的安装包计划")
    source, target = Path(plan["source"]), require_managed_path(plan["target"])
    if not source.is_file() or target.exists():
        raise HTTPException(409, "源文件不存在或目标文件已存在，请重新预览")
    target.parent.mkdir(parents=True, exist_ok=True)
    if plan["action"] == "move":
        shutil.move(str(source), str(target))
    else:
        shutil.copy2(str(source), str(target))
    with db() as connection:
        cursor = connection.execute("""INSERT INTO assets(version_id, filename, file_path, architecture, asset_type, source_action, file_status, created_at) VALUES (?, ?, ?, ?, ?, ?, '正常', ?)""", (version_id, target.name, str(target), plan.get("architecture", ""), plan.get("asset_type", ""), plan["action"], now()))
        log_operation(connection, str(uuid.uuid4()), "新增安装包", "安装包", cursor.lastrowid, f"纳入安装包：{target.name}", str(source), str(target), plan)
        return dict(connection.execute("SELECT * FROM assets WHERE id=?", (cursor.lastrowid,)).fetchone())


@app.post("/api/assets/{asset_id}/delete-preview")
def preview_delete_asset(asset_id: int) -> dict[str, Any]:
    with db() as connection:
        asset = connection.execute("SELECT * FROM assets WHERE id=?", (asset_id,)).fetchone()
        if not asset:
            raise HTTPException(404, "安装包不存在")
    source = require_managed_path(asset["file_path"])
    target = TRASH / f"{datetime.now():%Y%m%d-%H%M%S}_asset_{asset_id}_{source.name}"
    return {"kind": "asset-delete", "asset_id": asset_id, "source": str(source), "target": str(target), "exists": source.exists(), "message": "确认后会将安装包移入系统回收站。"}


@app.post("/api/assets/{asset_id}/delete-confirm")
def confirm_delete_asset(asset_id: int, body: ConfirmInput) -> dict[str, Any]:
    plan = body.plan
    if plan.get("kind") != "asset-delete" or plan.get("asset_id") != asset_id:
        raise HTTPException(400, "无效的安装包删除计划")
    with db() as connection:
        asset = connection.execute("SELECT * FROM assets WHERE id=?", (asset_id,)).fetchone()
        if not asset:
            raise HTTPException(404, "安装包不存在")
        source, target = require_managed_path(asset["file_path"]), Path(plan["target"])
        if source.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(source), str(target))
        connection.execute("DELETE FROM assets WHERE id=?", (asset_id,))
        batch = str(uuid.uuid4())
        log_operation(connection, batch, "删除", "安装包", asset_id, f"删除安装包：{asset['filename']}", str(source), str(target), dict(asset))
        return {"ok": True, "batch_id": batch}


def software_area(connection: sqlite3.Connection, software_id: int, area: str) -> tuple[dict[str, Any], Path]:
    if area not in {"资料", "软件包"}:
        raise HTTPException(422, "无效的文件区域")
    item = software_detail(connection, software_id)
    root = require_managed_path(item["folder_path"]) / area
    root.mkdir(parents=True, exist_ok=True)
    return item, root


def list_folder(root: Path, relative_path: str = "") -> dict[str, Any]:
    folder = root if not relative_path else safe_child(root, relative_path)
    if not folder.is_dir():
        raise HTTPException(404, "目录不存在")
    entries = []
    for item in sorted(folder.iterdir(), key=lambda value: (not value.is_dir(), value.name.casefold())):
        if item.is_symlink():
            continue
        stat = item.stat()
        entries.append({
            "name": item.name,
            "relative_path": str(item.relative_to(root)).replace("\\", "/"),
            "is_dir": item.is_dir(),
            "size": stat.st_size if item.is_file() else 0,
            "modified_at": datetime.fromtimestamp(stat.st_mtime).isoformat(timespec="seconds"),
            "editable": item.is_file() and text_file(item),
            "mime_type": mimetypes.guess_type(item.name)[0] or "application/octet-stream",
        })
    return {"path": str(folder.relative_to(root)).replace("\\", "/"), "entries": entries}


def resolve_upload_version(connection: sqlite3.Connection, software_id: int, version_id: int | None) -> dict[str, Any]:
    if version_id:
        item = connection.execute("SELECT * FROM versions WHERE id=? AND software_id=?", (version_id, software_id)).fetchone()
    else:
        item = connection.execute("SELECT * FROM versions WHERE software_id=? AND is_current=1 ORDER BY id DESC", (software_id,)).fetchone()
    if not item:
        raise HTTPException(409, "软件包必须关联版本，请先选择或新建当前版本")
    return dict(item)


@app.get("/api/software/{software_id}/files")
def list_files(software_id: int, area: Literal["资料", "软件包"], path: str = "") -> dict[str, Any]:
    with db() as connection:
        item, root = software_area(connection, software_id, area)
        result = list_folder(root, path)
        result.update({"software_id": software_id, "area": area, "software": item["name"]})
        return result


@app.get("/api/software/{software_id}/files/content")
def read_file_content(software_id: int, area: Literal["资料", "软件包"], path: str) -> dict[str, Any]:
    with db() as connection:
        _, root = software_area(connection, software_id, area)
    target = safe_child(root, path)
    if not target.is_file() or not text_file(target):
        raise HTTPException(415, "仅支持读取允许编辑的文本文件")
    if target.stat().st_size > 2 * 1024 * 1024:
        raise HTTPException(413, "文本文件超过 2 MB，不能在浏览器内编辑")
    content = target.read_text(encoding="utf-8", errors="replace")
    return {"path": str(target.relative_to(root)).replace("\\", "/"), "content": content, "hash": file_hash(target), "editable": True}


@app.put("/api/software/{software_id}/files/content")
def save_file_content(software_id: int, area: Literal["资料", "软件包"], payload: TextContentInput) -> dict[str, Any]:
    if area != "资料":
        raise HTTPException(403, "软件包不支持在线编辑")
    with db() as connection:
        item, root = software_area(connection, software_id, area)
        target = safe_child(root, payload.relative_path)
        if not target.is_file() or not text_file(target):
            raise HTTPException(415, "仅支持编辑允许的文本文件")
        actual_hash = file_hash(target)
        if actual_hash != payload.expected_hash:
            raise HTTPException(409, "文件已在其他位置修改，请重新载入后再保存")
        revision = REVISIONS / str(software_id) / f"{datetime.now():%Y%m%d-%H%M%S}_{uuid.uuid4().hex[:8]}_{target.name}"
        revision.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(target, revision)
        target.write_text(payload.content, encoding="utf-8")
        if target == note_path(item["folder_path"]):
            metadata, _ = parse_note(payload.content)
            updates = {
                "website": str(metadata.get("website", item["website"])).strip(),
                "description": str(metadata.get("description", item["description"])).strip(),
                "notes": str(metadata.get("notes", item["notes"])).strip(),
            }
            connection.execute("UPDATE software SET website=?, description=?, notes=?, updated_at=? WHERE id=?", (updates["website"], updates["description"], updates["notes"], now(), software_id))
            raw_tags = metadata.get("tags", get_tags(connection, software_id))
            if isinstance(raw_tags, str):
                raw_tags = [item.strip() for item in raw_tags.split(",")]
            set_tags(connection, software_id, raw_tags if isinstance(raw_tags, list) else [])
        new_hash = file_hash(target)
        connection.execute("INSERT INTO file_revisions(software_id, relative_path, revision_path, previous_hash, created_at) VALUES (?, ?, ?, ?, ?)", (software_id, payload.relative_path, str(revision), actual_hash, now()))
        log_operation(connection, str(uuid.uuid4()), "编辑文件", "资料", software_id, f"编辑资料：{payload.relative_path}", str(revision), str(target), {"previous_hash": actual_hash, "new_hash": new_hash})
        return {"ok": True, "hash": new_hash, "path": payload.relative_path}


@app.get("/api/software/{software_id}/files/download")
def download_file(software_id: int, area: Literal["资料", "软件包"], path: str, inline: bool = False) -> FileResponse:
    with db() as connection:
        _, root = software_area(connection, software_id, area)
    target = safe_child(root, path)
    if not target.is_file():
        raise HTTPException(404, "文件不存在")
    return FileResponse(target, filename=None if inline else target.name, media_type=mimetypes.guess_type(target.name)[0] or "application/octet-stream", content_disposition_type="inline" if inline else "attachment")


@app.post("/api/software/{software_id}/files/upload-preview")
def preview_file_upload(software_id: int, payload: UploadManifest) -> dict[str, Any]:
    with db() as connection:
        _, root = software_area(connection, software_id, payload.area)
        version = resolve_upload_version(connection, software_id, payload.version_id) if payload.area == "软件包" else None
    entries = []
    for file in payload.files:
        target = safe_child(root, file.relative_path)
        entries.append({"relative_path": file.relative_path, "target": str(target), "size": file.size, "conflict": target.exists()})
    return {"kind": "file-upload", "software_id": software_id, "area": payload.area, "version_id": version["id"] if version else None, "files": [entry.model_dump() for entry in payload.files], "entries": entries, "conflict": any(entry["conflict"] for entry in entries), "message": "确认后会复制文件到软件目录。" if not any(entry["conflict"] for entry in entries) else "存在同名文件，不能覆盖。"}


@app.post("/api/software/{software_id}/files/upload-confirm")
async def confirm_file_upload(software_id: int, plan_json: str = Form(...), relative_paths: str = Form(...), files: list[UploadFile] = File(...)) -> dict[str, Any]:
    try:
        plan = json.loads(plan_json)
        paths = json.loads(relative_paths)
    except json.JSONDecodeError:
        raise HTTPException(422, "上传计划格式无效")
    if plan.get("kind") != "file-upload" or plan.get("software_id") != software_id or plan.get("conflict"):
        raise HTTPException(400, "无效或存在冲突的上传计划")
    if len(paths) != len(files) or paths != [item["relative_path"] for item in plan.get("files", [])]:
        raise HTTPException(422, "上传文件与预览清单不一致")
    with db() as connection:
        _, root = software_area(connection, software_id, plan["area"])
        version = resolve_upload_version(connection, software_id, plan.get("version_id")) if plan["area"] == "软件包" else None
        for relative_path, upload in zip(paths, files):
            target = safe_child(root, relative_path)
            if target.exists():
                raise HTTPException(409, f"目标文件已存在：{relative_path}")
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("wb") as stream:
                while chunk := await upload.read(1024 * 1024):
                    stream.write(chunk)
            if plan["area"] == "软件包":
                cursor = connection.execute("INSERT INTO assets(version_id, filename, file_path, source_action, file_status, created_at) VALUES (?, ?, ?, 'upload', '正常', ?)", (version["id"], target.name, str(target), now()))
                entity_id = cursor.lastrowid
            else:
                entity_id = software_id
            log_operation(connection, str(uuid.uuid4()), "上传文件", "安装包" if plan["area"] == "软件包" else "资料", entity_id, f"上传文件：{relative_path}", "", str(target))
    return {"ok": True, "count": len(files)}


def inbox_suggestion(name: str) -> dict[str, Any]:
    value = name.casefold()
    keywords = {
        "ai": "06 AI 与前沿技术 (AI & Innovation)", "stable": "06 AI 与前沿技术 (AI & Innovation)",
        "video": "02 多媒体工具 (Media Tools)", "photo": "02 多媒体工具 (Media Tools)",
        "download": "04 网络与传输 (Network & Transfer)", "browser": "04 网络与传输 (Network & Transfer)",
        "code": "05 开发者工具与环境 (Developer Tools)", "python": "05 开发者工具与环境 (Developer Tools)",
    }
    category_name = next((target for keyword, target in keywords.items() if keyword in value), "")
    tags = ["未归档"]
    if category_name:
        tags.append(category_name.split(" ", 1)[1].split(" (")[0])
    return {"name": name, "category_name": category_name, "tags": tags, "ai_available": False}


@app.get("/api/inbox")
def list_inbox() -> list[dict[str, Any]]:
    with db() as connection:
        return rows(connection, "SELECT * FROM inbox_batches ORDER BY created_at DESC")


@app.get("/api/inbox/{batch_id}/files")
def list_inbox_files(batch_id: str) -> dict[str, Any]:
    with db() as connection:
        batch = connection.execute("SELECT * FROM inbox_batches WHERE id=?", (batch_id,)).fetchone()
        if not batch:
            raise HTTPException(404, "未归档批次不存在")
    root = Path(batch["folder_path"])
    files = [{"relative_path": str(item.relative_to(root)).replace("\\", "/"), "size": item.stat().st_size, "package_default": item.suffix.lower() in PACKAGE_EXTENSIONS} for item in root.rglob("*") if item.is_file() and not item.is_symlink()]
    return {"batch": dict(batch), "suggestion": json.loads(batch["suggestion_json"]), "files": sorted(files, key=lambda item: item["relative_path"].casefold())}


@app.post("/api/inbox/upload-preview")
def preview_inbox_upload(payload: UploadManifest, name: str = Query("未命名导入")) -> dict[str, Any]:
    batch_id = uuid.uuid4().hex
    target = INBOX / batch_id
    entries = [{"relative_path": item.relative_path, "target": str(safe_child(target, item.relative_path)), "size": item.size, "conflict": False} for item in payload.files]
    return {"kind": "inbox-upload", "batch_id": batch_id, "name": safe_name(name), "files": [item.model_dump() for item in payload.files], "entries": entries, "conflict": False, "message": "确认后会复制到未归档目录，原始文件不会删除。"}


@app.post("/api/inbox/upload-confirm")
async def confirm_inbox_upload(plan_json: str = Form(...), relative_paths: str = Form(...), files: list[UploadFile] = File(...)) -> dict[str, Any]:
    try:
        plan, paths = json.loads(plan_json), json.loads(relative_paths)
    except json.JSONDecodeError:
        raise HTTPException(422, "未归档上传计划格式无效")
    if plan.get("kind") != "inbox-upload" or plan.get("conflict"):
        raise HTTPException(400, "无效的未归档上传计划")
    expected = [item["relative_path"] for item in plan.get("files", [])]
    if paths != expected or len(files) != len(paths):
        raise HTTPException(422, "未归档上传文件与预览清单不一致")
    target = INBOX / plan["batch_id"]
    if target.exists():
        raise HTTPException(409, "该未归档批次已存在")
    for relative_path, upload in zip(paths, files):
        destination = safe_child(target, relative_path)
        destination.parent.mkdir(parents=True, exist_ok=True)
        with destination.open("wb") as stream:
            while chunk := await upload.read(1024 * 1024):
                stream.write(chunk)
    with db() as connection:
        suggestion = inbox_suggestion(plan["name"])
        connection.execute("INSERT INTO inbox_batches(id, name, folder_path, suggestion_json, created_at) VALUES (?, ?, ?, ?, ?)", (plan["batch_id"], plan["name"], str(target), json.dumps(suggestion, ensure_ascii=False), now()))
        log_operation(connection, str(uuid.uuid4()), "导入未归档", "未归档", None, f"导入未归档：{plan['name']}", "", str(target), plan)
    return {"ok": True, "batch_id": plan["batch_id"]}


def archive_entries(source: Path, paths: list[str], target: Path) -> list[dict[str, str]]:
    entries = []
    for relative_path in paths:
        original = safe_child(source, relative_path)
        destination = safe_child(target, relative_path)
        entries.append({"source": str(original), "target": str(destination), "relative_path": relative_path, "conflict": destination.exists(), "exists": original.is_file()})
    return entries


@app.post("/api/inbox/{batch_id}/archive-preview")
def preview_inbox_archive(batch_id: str, payload: InboxArchiveInput) -> dict[str, Any]:
    with db() as connection:
        batch = connection.execute("SELECT * FROM inbox_batches WHERE id=? AND status IN ('待整理', '部分归档')", (batch_id,)).fetchone()
        if not batch:
            raise HTTPException(404, "未归档批次不存在或已完成")
        cat = category(connection, payload.category_id)
        duplicate = connection.execute("SELECT 1 FROM software WHERE name=? AND category_id=?", (payload.name.strip(), payload.category_id)).fetchone()
    source, target = Path(batch["folder_path"]), software_folder(cat["name"], payload.name, payload.software_type)
    if not payload.document_paths and not payload.package_paths:
        raise HTTPException(422, "请至少选择一个需要归档的文件")
    documents = archive_entries(source, payload.document_paths, target / "资料")
    packages = archive_entries(source, payload.package_paths, target / "软件包")
    needs_version = bool(packages) and not payload.version_number.strip()
    conflict = bool(duplicate or target.exists() or needs_version or any(item["conflict"] or not item["exists"] for item in documents + packages))
    return {"kind": "inbox-archive", "batch_id": batch_id, "payload": payload.model_dump(), "target": str(target), "documents": documents, "packages": packages, "conflict": conflict, "needs_version": needs_version, "message": "确认后会创建软件并将已选文件从未归档目录移动到资料与软件包。" if not conflict else "归档计划存在冲突，或软件包尚未填写版本号。"}


@app.post("/api/inbox/{batch_id}/archive-confirm")
def confirm_inbox_archive(batch_id: str, body: ConfirmInput) -> dict[str, Any]:
    plan = body.plan
    if plan.get("kind") != "inbox-archive" or plan.get("batch_id") != batch_id or plan.get("conflict"):
        raise HTTPException(400, "无效或存在冲突的归档计划")
    payload = InboxArchiveInput(**plan["payload"])
    with db() as connection:
        batch = connection.execute("SELECT * FROM inbox_batches WHERE id=?", (batch_id,)).fetchone()
        if not batch:
            raise HTTPException(404, "未归档批次不存在")
        cat = category(connection, payload.category_id)
        target = software_folder(cat["name"], payload.name, payload.software_type)
        if target.exists():
            raise HTTPException(409, "目标软件目录已存在，请重新预览")
        target.mkdir(parents=True)
        (target / "资料").mkdir()
        (target / "软件包").mkdir()
        stamp = now()
        cursor = connection.execute("INSERT INTO software(name, category_id, software_type, folder_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)", (payload.name.strip(), payload.category_id, payload.software_type.strip(), str(target), stamp, stamp))
        software_id = cursor.lastrowid
        set_tags(connection, software_id, payload.tags)
        ensure_software_note(connection, {"id": software_id, "name": payload.name, "website": "", "description": "", "notes": "", "folder_path": str(target)})
        version_id = None
        if plan["packages"]:
            version_cursor = connection.execute("INSERT INTO versions(software_id, version_number, is_current, created_at, updated_at) VALUES (?, ?, 1, ?, ?)", (software_id, payload.version_number.strip(), stamp, stamp))
            version_id = version_cursor.lastrowid
        for entry in plan["documents"] + plan["packages"]:
            source, destination = Path(entry["source"]), Path(entry["target"])
            if not source.is_file() or destination.exists():
                raise HTTPException(409, "未归档文件已变化，请重新预览")
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(source), str(destination))
            if entry in plan["packages"]:
                connection.execute("INSERT INTO assets(version_id, filename, file_path, source_action, file_status, created_at) VALUES (?, ?, ?, 'inbox', '正常', ?)", (version_id, destination.name, str(destination), stamp))
        source_root = Path(batch["folder_path"])
        remaining = any(source_root.rglob("*")) if source_root.exists() else False
        connection.execute("UPDATE inbox_batches SET status=?, archived_at=? WHERE id=?", ("部分归档" if remaining else "已归档", stamp, batch_id))
        log_operation(connection, str(uuid.uuid4()), "归档未归档", "软件", software_id, f"归档软件：{payload.name}", str(source_root), str(target), plan)
        return software_detail(connection, software_id)


@app.get("/api/migration/preview")
def migration_preview() -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    with db() as connection:
        all_software = rows(connection, "SELECT s.*, c.name AS category_name FROM software s JOIN categories c ON c.id=s.category_id")
    for item in all_software:
        source = Path(item["folder_path"])
        target = software_folder(item["category_name"], item["name"], item["software_type"])
        state = "无需移动" if source == target else "可移动"
        if source != target and target.exists():
            state = "冲突"
        items.append({
            "software_id": item["id"], "name": item["name"],
            "category_name": item["category_name"], "software_type": item["software_type"],
            "source": str(source), "target": str(target), "state": state,
        })
    unresolved = [str(path.relative_to(ROOT)) for path in ROOT.iterdir() if path.is_dir() and path.name != ".software-manager" and path.name not in DEFAULT_CATEGORIES]
    conflicts = sum(x["state"] == "冲突" for x in items)
    return {
        "kind": "migration", "items": items, "unresolved": unresolved,
        "summary": {"total": len(items), "movable": sum(x["state"] == "可移动" for x in items), "conflicts": conflicts, "unchanged": sum(x["state"] == "无需移动" for x in items)},
        "conflict": bool(conflicts),
        "message": "确认后会将已登记软件重命名为“子分类-软件名”；未登记的旧目录不会移动。" if not conflicts else "目录重命名预览存在冲突，请先处理冲突项。",
    }


@app.get("/api/normalization/preview")
def normalization_preview() -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    with db() as connection:
        all_software = rows(connection, "SELECT s.*, c.name AS category_name FROM software s JOIN categories c ON c.id=s.category_id ORDER BY c.sort_order, s.name")
    for item in all_software:
        source = Path(item["folder_path"])
        normalized = normalised_subcategory(item["name"], item["software_type"])
        if not normalized:
            items.append({
                "software_id": item["id"], "name": item["name"], "category_name": item["category_name"],
                "old_software_type": item["software_type"], "software_type": "", "source": str(source),
                "target": "", "state": "需确认", "reason": "缺少可用于目录命名的功能分类",
            })
            continue
        target = software_folder(item["category_name"], item["name"], normalized)
        state = "无需变更" if source == target and item["software_type"] == normalized else "可更新"
        if state == "可更新" and target.exists():
            state = "冲突"
        items.append({
            "software_id": item["id"], "name": item["name"], "category_name": item["category_name"],
            "old_software_type": item["software_type"], "software_type": normalized, "source": str(source),
            "target": str(target), "state": state,
        })
    conflicts = sum(item["state"] == "冲突" for item in items)
    requires_review = sum(item["state"] == "需确认" for item in items)
    return {
        "kind": "subcategory-normalization", "items": items,
        "summary": {"total": len(items), "updatable": sum(item["state"] == "可更新" for item in items), "conflicts": conflicts, "requires_review": requires_review, "unchanged": sum(item["state"] == "无需变更" for item in items)},
        "conflict": bool(conflicts or requires_review), "requires_review": requires_review,
        "message": "确认后会备份数据库，并同步更新功能分类与软件目录。" if not (conflicts or requires_review) else "预览含目录冲突或需确认的软件，暂不能执行。",
    }


@app.post("/api/normalization/confirm")
def confirm_normalization(body: ConfirmInput) -> dict[str, Any]:
    plan = body.plan
    if plan.get("kind") != "subcategory-normalization" or plan.get("conflict"):
        raise HTTPException(400, "无效、冲突或待确认的规范化计划")
    backup = create_backup()
    batch, count = str(uuid.uuid4()), 0
    with db() as connection:
        for item in plan.get("items", []):
            if item.get("state") != "可更新":
                continue
            current = connection.execute(
                """SELECT s.*, c.name AS category_name FROM software s
                   JOIN categories c ON c.id=s.category_id WHERE s.id=?""",
                (item.get("software_id"),),
            ).fetchone()
            if not current:
                raise HTTPException(409, "软件记录已变化，请重新预览")
            normalized = normalised_subcategory(current["name"], current["software_type"])
            if not normalized:
                raise HTTPException(409, "软件分类无法确认，请重新预览")
            source = require_managed_path(current["folder_path"])
            target = software_folder(current["category_name"], current["name"], normalized)
            if item.get("source") != str(source) or item.get("target") != str(target) or item.get("software_type") != normalized:
                raise HTTPException(409, "规范化计划已过期，请重新预览")
            if not source.exists() or (target != source and target.exists()):
                raise HTTPException(409, f"迁移状态已变化：{current['name']}，请重新预览")
            old_tags = get_tags(connection, current["id"])
            asset_paths = rows(connection, "SELECT id, file_path FROM assets WHERE version_id IN (SELECT id FROM versions WHERE software_id=?)", (current["id"],))
            if target != source:
                shutil.move(str(source), str(target))
                for asset in asset_paths:
                    old_asset_path = Path(asset["file_path"])
                    try:
                        new_asset_path = target / old_asset_path.relative_to(source)
                    except ValueError:
                        continue
                    connection.execute("UPDATE assets SET file_path=? WHERE id=?", (str(new_asset_path), asset["id"]))
            new_tags = [normalized if tag == current["software_type"] else tag for tag in old_tags]
            set_tags(connection, current["id"], new_tags)
            connection.execute("UPDATE software SET software_type=?, folder_path=?, updated_at=? WHERE id=?", (normalized, str(target), now(), current["id"]))
            log_operation(connection, batch, "规范子分类", "软件", current["id"], f"规范子分类：{current['name']}（{current['software_type']} → {normalized}）", str(source), str(target), {"old_software_type": current["software_type"], "old_tags": old_tags, "asset_paths": asset_paths})
            count += 1
    (PLANS / f"subcategory-normalization-{batch}.json").write_text(json.dumps(plan, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"ok": True, "batch_id": batch, "updated": count, "backup": backup}


@app.post("/api/migration/confirm")
def confirm_migration(body: ConfirmInput) -> dict[str, Any]:
    plan = body.plan
    if plan.get("kind") != "migration":
        raise HTTPException(400, "无效迁移计划")
    conflicts = [item for item in plan.get("items", []) if item.get("state") == "冲突"]
    if conflicts:
        raise HTTPException(409, "迁移计划仍含目录冲突，无法执行")
    batch = str(uuid.uuid4())
    count = 0
    with db() as connection:
        for item in plan.get("items", []):
            if item.get("state") != "可移动":
                continue
            current = connection.execute(
                """SELECT s.name, s.software_type, s.folder_path, c.name AS category_name
                   FROM software s JOIN categories c ON c.id=s.category_id WHERE s.id=?""",
                (item.get("software_id"),),
            ).fetchone()
            if not current:
                raise HTTPException(409, "软件记录已变化，请重新预览")
            source = require_managed_path(current["folder_path"])
            target = software_folder(current["category_name"], current["name"], current["software_type"])
            if item.get("source") != str(source) or item.get("target") != str(target):
                raise HTTPException(409, "迁移计划已过期，请重新预览")
            if not source.exists() or target.exists():
                raise HTTPException(409, f"迁移状态已变化：{item['name']}，请重新预览")
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(source), str(target))
            connection.execute("UPDATE software SET folder_path=?, updated_at=? WHERE id=?", (str(target), now(), item["software_id"]))
            log_operation(connection, batch, "迁移", "软件", item["software_id"], f"整理目录：{item['name']}", str(source), str(target))
            count += 1
    (PLANS / f"migration-{batch}.json").write_text(json.dumps(plan, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"ok": True, "batch_id": batch, "moved": count}


def parse_moc() -> list[dict[str, str]]:
    if not MOC.exists():
        raise HTTPException(404, "未找到软件工具-MOC.md")
    result, category_name = [], ""
    for line in MOC.read_text(encoding="utf-8").splitlines():
        heading = re.match(r"^###\s+(.+)$", line)
        if heading:
            category_name = heading.group(1).strip()
            continue
        if not line.startswith("|") or "资料路径" in line or re.match(r"^\|[-\s|]+\|$", line):
            continue
        values = [part.strip().strip("`") for part in line.strip().strip("|").split("|")]
        if len(values) >= 3 and category_name:
            result.append({"name": values[0], "software_type": values[1], "relative_path": values[2].strip("/\\"), "category_name": category_name})
    return result


def discovered_name(folder_name: str) -> str:
    value = re.sub(r"^\d+[\s._-]*", "", folder_name).strip()
    value = re.sub(r"^[【\[].*?[】\]]\s*", "", value).strip()
    value = re.split(r"\s+-\s+", value, maxsplit=1)[0].strip()
    return safe_name(value or folder_name)


def discovered_type(folder: Path) -> str:
    original = folder.name
    parts = re.split(r"\s+-\s+", original, maxsplit=1)
    if len(parts) == 2 and parts[1].strip():
        return parts[1].strip()
    parent = re.sub(r"^\d+[\s._-]*", "", folder.parent.name).strip()
    return parent[:80]


@app.get("/api/import/scan-preview")
def scan_preview() -> dict[str, Any]:
    with db() as connection:
        category_rows = rows(connection, "SELECT id, name FROM categories")
        category_by_name = {item["name"]: item for item in category_rows}
        managed = [Path(item["folder_path"]).resolve() for item in rows(connection, "SELECT folder_path FROM software")]
        existing = {(item["name"], item["category_id"]) for item in rows(connection, "SELECT name, category_id FROM software")}
    roots = {
        item.parent.resolve() for item in ROOT.rglob("资料")
        if MANAGER not in (item.resolve(), *item.resolve().parents)
    }
    candidates = [root for root in roots if not any(root == item or item in root.parents for item in managed)]
    leaves = [root for root in candidates if not any(root != other and root in other.parents for other in candidates)]
    entries: list[dict[str, Any]] = []
    for root in sorted(leaves, key=lambda item: str(item).casefold()):
        relative = root.relative_to(ROOT)
        category_item = category_by_name.get(relative.parts[0]) if relative.parts else None
        name = discovered_name(root.name)
        software_type = discovered_type(root)
        target = software_folder(category_item["name"], name, software_type) if category_item else root
        conflict = not category_item or (name, category_item["id"]) in existing or (target.exists() and target != root)
        entries.append({
            "source": str(root), "category_id": category_item["id"] if category_item else None,
            "name": name, "software_type": software_type, "target": str(target),
            "state": "冲突" if conflict else "待导入",
        })
    return {
        "kind": "folder-scan", "entries": entries,
        "total": len(entries), "importable": sum(item["state"] == "待导入" for item in entries),
        "skipped_nested_groups": len(candidates) - len(leaves),
    }


@app.post("/api/import/scan-confirm")
def confirm_scan_import(body: ConfirmInput) -> dict[str, Any]:
    plan = body.plan
    if plan.get("kind") != "folder-scan":
        raise HTTPException(400, "无效扫描导入计划")
    batch, imported = str(uuid.uuid4()), 0
    with db() as connection:
        for entry in plan.get("entries", []):
            if entry.get("state") != "待导入":
                continue
            source = require_managed_path(entry["source"])
            if not source.is_dir() or (source / "资料").is_dir() is False:
                continue
            if connection.execute("SELECT 1 FROM software WHERE name=? AND category_id=?", (entry["name"], entry["category_id"])).fetchone():
                continue
            cursor = connection.execute("""INSERT INTO software(name, category_id, software_type, folder_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)""", (entry["name"], entry["category_id"], entry["software_type"], str(source), now(), now()))
            log_operation(connection, batch, "扫描导入", "软件", cursor.lastrowid, f"扫描导入：{entry['name']}", str(source), str(source))
            imported += 1
    return {"ok": True, "imported": imported, "batch_id": batch}


@app.get("/api/import/moc-preview")
def moc_preview() -> dict[str, Any]:
    entries = parse_moc()
    with db() as connection:
        category_rows = rows(connection, "SELECT id, name FROM categories")
        cats = {item["name"]: item for item in category_rows}
        category_prefixes = {item["name"].split(" (")[0]: item for item in category_rows}
        existing = {(item["name"], item["category_id"]) for item in rows(connection, "SELECT name, category_id FROM software")}
    preview = []
    for entry in entries:
        category_item = cats.get(entry["category_name"]) or category_prefixes.get(entry["category_name"])
        category_id = category_item["id"] if category_item else None
        category_folder = category_item["name"] if category_item else entry["category_name"]
        source = ROOT / category_folder / entry["relative_path"]
        if not category_id or (entry["name"], category_id) in existing:
            state = "跳过"
        elif not source.exists():
            state = "路径缺失"
        else:
            state = "待导入"
        preview.append({**entry, "category_id": category_id, "source": str(source), "state": state})
    return {"kind": "moc-import", "entries": preview, "total": len(preview), "importable": sum(x["state"] == "待导入" for x in preview)}


@app.post("/api/import/moc-confirm")
def confirm_moc_import(body: ConfirmInput) -> dict[str, Any]:
    plan = body.plan
    if plan.get("kind") != "moc-import":
        raise HTTPException(400, "无效导入计划")
    batch, imported = str(uuid.uuid4()), 0
    with db() as connection:
        for entry in plan.get("entries", []):
            if entry.get("state") != "待导入":
                continue
            name, category_id = entry["name"].strip(), entry["category_id"]
            if connection.execute("SELECT 1 FROM software WHERE name=? AND category_id=?", (name, category_id)).fetchone():
                continue
            data_path = Path(entry["source"])
            folder = data_path.parent if data_path.name == "资料" else data_path
            cursor = connection.execute("""INSERT INTO software(name, category_id, software_type, folder_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)""", (name, category_id, entry["software_type"], str(folder), now(), now()))
            log_operation(connection, batch, "导入", "软件", cursor.lastrowid, f"从 MOC 导入：{name}", str(data_path), str(folder))
            imported += 1
        connection.execute("INSERT INTO imports(source_path, imported_at, result_json) VALUES (?, ?, ?)", (str(MOC), now(), json.dumps(plan, ensure_ascii=False)))
    return {"ok": True, "imported": imported, "batch_id": batch}


@app.get("/api/export/moc")
def export_moc() -> FileResponse:
    with db() as connection:
        all_software = rows(connection, "SELECT s.*, c.name AS category_name FROM software s JOIN categories c ON c.id=s.category_id ORDER BY c.sort_order, s.software_type, s.name")
    grouped: dict[str, list[dict[str, Any]]] = {}
    for item in all_software:
        grouped.setdefault(item["category_name"], []).append(item)
    output = ["---", "title: 软件资源库导出", "generated: " + now(), "---", "", "# 软件资源库索引"]
    for category_name, items in grouped.items():
        output += ["", f"### {category_name}", "", "| 软件 | 类别 | 资料路径 |", "|------|------|----------|"]
        for item in items:
            try:
                path = Path(item["folder_path"]) / "资料"
                relative = path.relative_to(ROOT)
            except ValueError:
                relative = item["folder_path"]
            output.append(f"| {item['name']} | {item['software_type']} | `{relative}/` |")
    result = PLANS / f"软件资源库-{datetime.now():%Y%m%d-%H%M%S}.md"
    result.write_text("\n".join(output) + "\n", encoding="utf-8")
    return FileResponse(result, filename=result.name, media_type="text/markdown")


@app.get("/api/operations")
def operations(limit: int = Query(100, le=500)) -> list[dict[str, Any]]:
    with db() as connection:
        return rows(connection, "SELECT * FROM operations ORDER BY id DESC LIMIT ?", (limit,))


@app.post("/api/operations/{operation_id}/restore")
def restore_operation(operation_id: int) -> dict[str, Any]:
    with db() as connection:
        operation = connection.execute("SELECT * FROM operations WHERE id=?", (operation_id,)).fetchone()
        if not operation:
            raise HTTPException(404, "操作记录不存在")
        if operation["restored_at"]:
            raise HTTPException(409, "该操作已恢复")
        if operation["operation_type"] not in {"删除", "规范子分类"}:
            raise HTTPException(409, "该操作当前无法恢复")
        payload = json.loads(operation["payload"])
        if operation["operation_type"] == "规范子分类" and operation["entity_type"] == "软件" and payload:
            source, target = require_managed_path(operation["source_path"]), require_managed_path(operation["target_path"])
            current = connection.execute("SELECT * FROM software WHERE id=?", (operation["entity_id"],)).fetchone()
            if not current or Path(current["folder_path"]) != target or source.exists() or not target.exists():
                raise HTTPException(409, "规范化后的目录已变化，无法恢复")
            source.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(target), str(source))
            for asset in payload.get("asset_paths", []):
                connection.execute("UPDATE assets SET file_path=? WHERE id=?", (asset["file_path"], asset["id"]))
            connection.execute("UPDATE software SET software_type=?, folder_path=?, updated_at=? WHERE id=?", (payload["old_software_type"], str(source), now(), operation["entity_id"]))
            set_tags(connection, operation["entity_id"], payload.get("old_tags", []))
        elif operation["entity_type"] == "软件" and payload:
            source, target = Path(operation["source_path"]), Path(operation["target_path"])
            if not target.exists() or source.exists():
                raise HTTPException(409, "回收站文件已变化，无法恢复")
            source.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(target), str(source))
            connection.execute("""INSERT INTO software(id, name, category_id, software_type, website, description, icon_path, notes, folder_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""", (payload["id"], payload["name"], payload["category_id"], payload["software_type"], payload["website"], payload["description"], payload["icon_path"], payload["notes"], str(source), payload["created_at"], now()))
            for version in payload.get("versions", []):
                connection.execute("""INSERT INTO versions(id, software_id, version_number, released_at, release_notes, is_recommended, is_current, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""", (version["id"], payload["id"], version["version_number"], version["released_at"], version["release_notes"], version["is_recommended"], version["is_current"], version["notes"], version["created_at"], now()))
                for asset in version.get("assets", []):
                    connection.execute("""INSERT INTO assets(id, version_id, filename, file_path, architecture, asset_type, source_action, file_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""", (asset["id"], version["id"], asset["filename"], asset["file_path"], asset["architecture"], asset["asset_type"], asset["source_action"], asset["file_status"], asset["created_at"]))
        elif operation["entity_type"] == "版本" and payload:
            version = payload["version"]
            if connection.execute("SELECT 1 FROM versions WHERE id=?", (version["id"],)).fetchone():
                raise HTTPException(409, "版本记录已存在，无法恢复")
            for entry in payload.get("assets", []):
                source, target = require_managed_path(entry["asset"]["file_path"]), Path(entry["trash_path"])
                if target.exists() and not source.exists():
                    source.parent.mkdir(parents=True, exist_ok=True)
                    shutil.move(str(target), str(source))
            connection.execute("""INSERT INTO versions(id, software_id, version_number, released_at, release_notes, is_recommended, is_current, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""", (version["id"], version["software_id"], version["version_number"], version["released_at"], version["release_notes"], version["is_recommended"], version["is_current"], version["notes"], version["created_at"], now()))
            for entry in payload.get("assets", []):
                asset = entry["asset"]
                connection.execute("""INSERT INTO assets(id, version_id, filename, file_path, architecture, asset_type, source_action, file_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""", (asset["id"], version["id"], asset["filename"], asset["file_path"], asset["architecture"], asset["asset_type"], asset["source_action"], asset["file_status"], asset["created_at"]))
        elif operation["entity_type"] == "安装包" and payload:
            source, target = require_managed_path(payload["file_path"]), Path(operation["target_path"])
            if not target.exists() or source.exists():
                raise HTTPException(409, "回收站文件已变化，无法恢复")
            source.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(target), str(source))
            connection.execute("""INSERT INTO assets(id, version_id, filename, file_path, architecture, asset_type, source_action, file_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""", (payload["id"], payload["version_id"], payload["filename"], payload["file_path"], payload["architecture"], payload["asset_type"], payload["source_action"], payload["file_status"], payload["created_at"]))
        else:
            raise HTTPException(409, "该操作缺少可恢复的快照")
        connection.execute("UPDATE operations SET restored_at=? WHERE id=?", (now(), operation_id))
        log_operation(connection, str(uuid.uuid4()), "恢复", operation["entity_type"], operation["entity_id"], f"恢复：{operation['summary']}")
    return {"ok": True}


@app.post("/api/backups")
def create_backup() -> dict[str, str]:
    target = BACKUPS / f"software-manager-{datetime.now():%Y%m%d-%H%M%S}.db"
    shutil.copy2(DATABASE, target)
    return {"path": str(target), "name": target.name}


@app.post("/api/open")
def open_path(payload: dict[str, str]) -> dict[str, bool]:
    path = require_managed_path(payload.get("path", ""))
    if not path.exists():
        raise HTTPException(404, "目标路径不存在")
    subprocess.Popen(["explorer", str(path)])
    return {"ok": True}


if __name__ == "__main__":
    import argparse

    import uvicorn

    parser = argparse.ArgumentParser(description="启动软件资源库")
    parser.add_argument("--host", choices=["127.0.0.1"], default="127.0.0.1")
    parser.add_argument("--port", type=int, default=28703)
    options = parser.parse_args()
    server = uvicorn.Server(uvicorn.Config(app, host=options.host, port=options.port, access_log=False))
    app.state.server = server
    server.run()
