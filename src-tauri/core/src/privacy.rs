use crate::{catalog, core::Result};
use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use rusqlite::OptionalExtension;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{atomic::{AtomicU64, Ordering}, Mutex, OnceLock},
    time::{Duration, Instant},
};

static REVISION: AtomicU64 = AtomicU64::new(0);

fn operation() -> std::sync::MutexGuard<'static, ()> {
    static OPERATION: Mutex<()> = Mutex::new(());
    OPERATION.lock().unwrap_or_else(|error| error.into_inner())
}

fn sessions() -> &'static Mutex<HashMap<String, (PathBuf, Instant)>> {
    static SESSIONS: OnceLock<Mutex<HashMap<String, (PathBuf, Instant)>>> = OnceLock::new();
    SESSIONS.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Action {
    Status {
        token: Option<String>,
    },
    Configure {
        old_password: Option<String>,
        password: String,
        minutes: u32,
    },
    Unlock {
        password: String,
    },
    Lock,
    Plugins { token: String },
    SetPlugin { token: String, id: String, private: bool },
}

pub fn dispatch(data: &Path, action: Action) -> Result<Value> {
    match action {
        Action::Status { token } => {
            let db = catalog::connect(data)?;
            let configured: bool = db
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM catalog_settings WHERE key = 'privacy_hash')",
                    [],
                    |row| row.get(0),
                )
                .map_err(catalog::error)?;
            let minutes: Option<String> = db
                .query_row(
                    "SELECT value FROM catalog_settings WHERE key = 'privacy_minutes'",
                    [],
                    |row| row.get(0),
                )
                .optional()
                .map_err(catalog::error)?;
            Ok(
                json!({ "configured": configured, "minutes": minutes.and_then(|value| value.parse::<u32>().ok()).unwrap_or(15), "unlocked": token.as_deref().is_some_and(|value| authorized(data, value)), "revision": REVISION.load(Ordering::Acquire) }),
            )
        }
        Action::Configure {
            old_password,
            password,
            minutes,
        } => {
            configure(data, old_password.as_deref(), &password, minutes)?;
            Ok(Value::Null)
        }
        Action::Unlock { password } => Ok(json!({ "token": unlock(data, &password)? })),
        Action::Lock => {
            lock_all();
            Ok(Value::Null)
        }
        Action::Plugins { token } => {
            if !authorized(data, &token) { return Err("隐私空间已锁定，请重新解锁".into()); }
            Ok(json!(private_ids(data)?))
        }
        Action::SetPlugin { token, id, private } => {
            if !authorized(data, &token) { return Err("隐私空间已锁定，请重新解锁".into()); }
            let layout = crate::assets::dispatch(data, crate::assets::Action::PluginLayout)?;
            if !layout["order"].as_array().is_some_and(|order| order.iter().any(|value| value.as_str() == Some(&id))) {
                return Err("插件已变化，请刷新列表".into());
            }
            set_private(data, &token, &id, private)?;
            Ok(Value::Null)
        }
    }
}

pub fn configure(
    data: &Path,
    old_password: Option<&str>,
    password: &str,
    minutes: u32,
) -> Result<()> {
    let _guard = operation();
    if password.is_empty() || password.len() > 1024 || ![5, 15, 30, 60].contains(&minutes) {
        return Err("密码或有效时间无效".into());
    }
    let db = catalog::connect(data)?;
    let existing: Option<String> = db
        .query_row(
            "SELECT value FROM catalog_settings WHERE key = 'privacy_hash'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(catalog::error)?;
    if let Some(hash) = existing {
        let parsed = PasswordHash::new(&hash).map_err(catalog::error)?;
        Argon2::default()
            .verify_password(old_password.unwrap_or("").as_bytes(), &parsed)
            .map_err(|_| "原密码不正确")?;
    }
    let salt = SaltString::encode_b64(uuid::Uuid::new_v4().as_bytes()).map_err(catalog::error)?;
    let hash = Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map_err(catalog::error)?
        .to_string();
    db.execute_batch("BEGIN IMMEDIATE")
        .map_err(catalog::error)?;
    let result = (|| -> Result<()> {
        db.execute(
            "INSERT OR REPLACE INTO catalog_settings VALUES ('privacy_hash', ?1)",
            [&hash],
        )
        .map_err(catalog::error)?;
        db.execute(
            "INSERT OR REPLACE INTO catalog_settings VALUES ('privacy_minutes', ?1)",
            [minutes.to_string()],
        )
        .map_err(catalog::error)?;
        Ok(())
    })();
    if result.is_ok() {
        db.execute_batch("COMMIT").map_err(catalog::error)?;
    } else {
        let _ = db.execute_batch("ROLLBACK");
    }
    result?;
    clear_sessions();
    Ok(())
}

pub fn unlock(data: &Path, password: &str) -> Result<String> {
    let _guard = operation();
    let db = catalog::connect(data)?;
    let hash: String = db
        .query_row(
            "SELECT value FROM catalog_settings WHERE key = 'privacy_hash'",
            [],
            |row| row.get(0),
        )
        .map_err(|_| "请先设置隐私密码")?;
    let parsed = PasswordHash::new(&hash).map_err(catalog::error)?;
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .map_err(|_| "密码不正确")?;
    let minutes: String = db
        .query_row(
            "SELECT value FROM catalog_settings WHERE key = 'privacy_minutes'",
            [],
            |row| row.get(0),
        )
        .map_err(catalog::error)?;
    let minutes: u64 = minutes.parse().map_err(catalog::error)?;
    let token = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    let directory = std::fs::canonicalize(data).map_err(catalog::error)?;
    sessions()
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .insert(
            token.clone(),
            (
                directory,
                Instant::now() + Duration::from_secs(minutes * 60),
            ),
        );
    Ok(token)
}

pub fn authorized(data: &Path, token: &str) -> bool {
    let Ok(directory) = std::fs::canonicalize(data) else {
        return false;
    };
    let mut sessions = sessions().lock().unwrap_or_else(|error| error.into_inner());
    let now = Instant::now();
    sessions.retain(|_, (_, until)| *until > now);
    sessions
        .get(token)
        .is_some_and(|(path, _)| *path == directory)
}

pub fn set_private(data: &Path, token: &str, id: &str, private: bool) -> Result<()> {
    let _guard = operation();
    if !authorized(data, token) {
        return Err("隐私空间已锁定，请重新解锁".into());
    }
    if id.is_empty() || id.len() > 1024 {
        return Err("插件标识无效".into());
    }
    let db = catalog::connect(data)?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS private_plugins (id TEXT PRIMARY KEY)")
        .map_err(catalog::error)?;
    if private {
        db.execute(
            "INSERT OR IGNORE INTO private_plugins (id) VALUES (?1)",
            [id],
        )
        .map_err(catalog::error)?;
    } else {
        db.execute("DELETE FROM private_plugins WHERE id = ?1", [id])
            .map_err(catalog::error)?;
    }
    REVISION.fetch_add(1, Ordering::AcqRel);
    Ok(())
}

pub fn is_private(data: &Path, id: &str) -> Result<bool> {
    let db = catalog::connect(data)?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS private_plugins (id TEXT PRIMARY KEY)")
        .map_err(catalog::error)?;
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM private_plugins WHERE id = ?1)",
        [id],
        |row| row.get(0),
    )
    .map_err(catalog::error)
}

pub fn private_ids(data: &Path) -> Result<Vec<String>> {
    let db = catalog::connect(data)?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS private_plugins (id TEXT PRIMARY KEY)").map_err(catalog::error)?;
    let mut query = db.prepare("SELECT id FROM private_plugins").map_err(catalog::error)?;
    let values = query.query_map([], |row| row.get(0)).map_err(catalog::error)?
        .collect::<rusqlite::Result<Vec<String>>>().map_err(catalog::error)?;
    Ok(values)
}

pub fn require_access(data: &Path, token: Option<&str>, id: &str) -> Result<()> {
    if is_private(data, id)? && !token.is_some_and(|value| authorized(data, value)) {
        return Err("隐私空间已锁定，请重新解锁".into());
    }
    Ok(())
}

fn clear_sessions() {
    sessions()
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .clear();
}

pub fn lock_all() {
    let _guard = operation();
    clear_sessions();
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn password_changes_revoke_sessions_and_require_previous_password() {
        let data = tempfile::tempdir().unwrap();
        configure(data.path(), None, "初始密码", 5).unwrap();
        assert!(unlock(data.path(), "错误").is_err());
        let token = unlock(data.path(), "初始密码").unwrap();
        assert!(authorized(data.path(), &token));
        assert!(set_private(data.path(), "无效", "example", true).is_err());
        set_private(data.path(), &token, "example", true).unwrap();
        assert!(is_private(data.path(), "example").unwrap());
        assert!(require_access(data.path(), None, "example").is_err());
        assert!(require_access(data.path(), Some(&token), "example").is_ok());
        let other = tempfile::tempdir().unwrap();
        assert!(!authorized(other.path(), &token));
        {
            let mut values = sessions().lock().unwrap();
            values.get_mut(&token).unwrap().1 = Instant::now() - Duration::from_secs(1);
        }
        assert!(!authorized(data.path(), &token));
        assert!(require_access(data.path(), Some(&token), "example").is_err());
        let token = unlock(data.path(), "初始密码").unwrap();
        assert!(configure(data.path(), Some("错误"), "新密码", 15).is_err());
        configure(data.path(), Some("初始密码"), "新密码", 15).unwrap();
        assert!(!authorized(data.path(), &token));
        assert!(unlock(data.path(), "新密码").is_ok());
        lock_all();
    }
}
