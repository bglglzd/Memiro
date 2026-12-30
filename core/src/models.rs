//! Локальные модели: каталог, где лежат, скачаны ли, сколько весят.
//!
//! Модели качаются ОДИН раз в `<data_dir>/models` и дальше используются
//! офлайн. Экран «Модели» в настройках показывает статус и позволяет скачать
//! модели заранее (а не посреди первой расшифровки) или удалить ненужные.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::error::{AppError, AppResult};

/// Модель распознавания Whisper (ggml, whisper.cpp).
pub struct WhisperModel {
    /// Идентификатор (он же размер в настройках): "large-v3-turbo-q8_0" и т.п.
    pub id: &'static str,
    /// Примерный размер файла, байт (для интерфейса).
    pub approx_bytes: u64,
}

/// Модель по умолчанию: large-v3-turbo (8-бит) — качество уровня large-v3 для
/// русского при скорости и размере меньше medium (~0.9 ГБ). Квантование q8_0
/// практически без потерь и быстрее на CPU.
pub const DEFAULT_WHISPER: &str = "large-v3-turbo-q8_0";

/// Каталог поддерживаемых моделей Whisper (порядок — для интерфейса).
pub const WHISPER_MODELS: &[WhisperModel] = &[
    WhisperModel { id: "large-v3-turbo-q8_0", approx_bytes: 874_000_000 },
    WhisperModel { id: "large-v3-turbo", approx_bytes: 1_620_000_000 },
    WhisperModel { id: "large-v3", approx_bytes: 3_100_000_000 },
    WhisperModel { id: "medium", approx_bytes: 1_530_000_000 },
    WhisperModel { id: "small", approx_bytes: 488_000_000 },
    WhisperModel { id: "base", approx_bytes: 148_000_000 },
];

/// Модель NVIDIA Parakeet TDT 0.6B v3 (ONNX, int8) — отдельный движок.
pub const PARAKEET: &str = "parakeet-tdt-0.6b-v3";
/// Файлы модели Parakeet в её каталоге.
pub const PARAKEET_FILES: &[&str] =
    &["encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt"];
/// Веса encoder отдельным файлом: в архиве с 25.12.2026 `encoder.int8.onnx`
/// (~42 МБ) ссылается на него. В прежнем архиве файла нет — веса внутри
/// `encoder.int8.onnx` (~650 МБ), такие установки остаются рабочими.
pub const PARAKEET_WEIGHTS: &str = "encoder.int8.weights";

/// Каталог модели Parakeet.
pub fn parakeet_dir(data_dir: &Path) -> PathBuf {
    models_dir(data_dir).join(PARAKEET)
}

/// Скачана ли модель Parakeet целиком.
pub fn parakeet_present(data_dir: &Path) -> bool {
    parakeet_complete(&parakeet_dir(data_dir))
}

/// Все ли файлы модели Parakeet лежат в каталоге `dir`. Encoder вместе с весами
/// (внутри него или отдельным файлом) — сотни мегабайт; меньше — оборванная
/// закачка или encoder без своих весов.
pub fn parakeet_complete(dir: &Path) -> bool {
    let size = |f: &str| std::fs::metadata(dir.join(f)).map(|m| m.len()).unwrap_or(0);
    PARAKEET_FILES.iter().all(|f| size(f) > 0)
        && size("encoder.int8.onnx") + size(PARAKEET_WEIGHTS) > 100_000_000
}

/// Языки Parakeet v3 (25 европейских). Для остальных — Whisper.
pub const PARAKEET_LANGS: &[&str] = &[
    "bg", "hr", "cs", "da", "nl", "en", "et", "fi", "fr", "de", "el", "hu", "it", "lv", "lt",
    "mt", "pl", "pt", "ro", "sk", "sl", "es", "sv", "ru", "uk",
];

/// Модель TinyASR (Telegram) — отдельный движок на чистом Rust.
pub const TINYASR: &str = "tinyasr-en-ru-uk";
/// Файлы модели TinyASR (распознавание и детектор речи Silero) и их точный
/// размер: другой размер — файл не дописан или чужой.
pub const TINYASR_FILES: &[(&str, u64)] =
    &[("en-ru-uk.tzf", 38_257_705), ("silero_vad.onnx", 2_204_103)];
/// Языки TinyASR. Для остальных — Whisper.
pub const TINYASR_LANGS: &[&str] = &["ru", "en", "uk"];

/// Каталог модели TinyASR.
pub fn tinyasr_dir(data_dir: &Path) -> PathBuf {
    models_dir(data_dir).join(TINYASR)
}

/// Скачана ли модель TinyASR целиком.
pub fn tinyasr_present(data_dir: &Path) -> bool {
    tinyasr_complete(&tinyasr_dir(data_dir))
}

/// Все ли файлы модели TinyASR лежат в каталоге `dir`.
pub fn tinyasr_complete(dir: &Path) -> bool {
    TINYASR_FILES
        .iter()
        .all(|(f, len)| std::fs::metadata(dir.join(f)).map(|m| m.len() == *len).unwrap_or(false))
}

/// Это TinyASR?
pub fn is_tinyasr(id: &str) -> bool {
    id == TINYASR
}

/// Модель распознавания по умолчанию — Parakeet v3: точный русский с
/// пунктуацией, в разы быстрее Whisper на обычном CPU, без «галлюцинаций».
pub const DEFAULT_MODEL: &str = PARAKEET;

/// Какую модель реально использовать: выбор пользователя (пусто → по
/// умолчанию), но если выбран Parakeet или TinyASR, а язык ему незнаком — Whisper.
pub fn pick_model<'a>(model: Option<&'a str>, language: Option<&str>) -> &'a str {
    let chosen = match model {
        Some(m) if !m.trim().is_empty() => m.trim(),
        _ => DEFAULT_MODEL,
    };
    let langs = if is_parakeet(chosen) {
        Some(PARAKEET_LANGS)
    } else if is_tinyasr(chosen) {
        Some(TINYASR_LANGS)
    } else {
        None
    };
    if let Some(langs) = langs {
        let lang = language.map(|l| l.trim().to_lowercase()).unwrap_or_default();
        let known = lang.is_empty() || lang == "auto" || langs.contains(&lang.as_str());
        if !known {
            return DEFAULT_WHISPER;
        }
    }
    chosen
}

/// Это Parakeet, а не Whisper?
pub fn is_parakeet(id: &str) -> bool {
    id == PARAKEET
}

/// Нормализует выбранную пользователем модель: пусто → модель по умолчанию.
pub fn whisper_id(size: Option<&str>) -> &str {
    match size {
        Some(s) if !s.trim().is_empty() => s.trim(),
        _ => DEFAULT_WHISPER,
    }
}

/// Каталог моделей.
pub fn models_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("models")
}

/// Путь к файлу модели Whisper.
pub fn whisper_path(data_dir: &Path, id: &str) -> PathBuf {
    models_dir(data_dir).join(format!("ggml-{id}.bin"))
}

/// URL модели Whisper (официальные файлы whisper.cpp).
pub fn whisper_url(id: &str) -> String {
    format!("https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-{id}.bin")
}

/// Скачана ли модель Whisper полностью (не оборванный `.part`).
pub fn whisper_present(data_dir: &Path, id: &str) -> bool {
    std::fs::metadata(whisper_path(data_dir, id))
        .map(|m| m.len() > 1_000_000)
        .unwrap_or(false)
}

/// Проверка id модели, чтобы не удалить/скачать произвольный путь.
fn validate_model_id(id: &str) -> AppResult<()> {
    if id.is_empty()
        || !id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
        || id.contains("..")
    {
        return Err(AppError::InvalidInput(format!("bad model id: {id}")));
    }
    Ok(())
}

/// Скачивает `url` в `dst` через временный `.part` (атомарно), зовёт
/// `report(0.0..=1.0)` по мере загрузки.
pub fn download_to(url: &str, dst: &Path, report: &dyn Fn(f32)) -> AppResult<()> {
    if let Some(dir) = dst.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let resp = ureq::get(url)
        .call()
        .map_err(|e| AppError::Http(format!("download model: {e}")))?;
    let total: u64 = resp
        .header("Content-Length")
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    let tmp = dst.with_extension("part");
    {
        let mut reader = resp.into_reader();
        let mut file = std::fs::File::create(&tmp)?;
        let mut buf = vec![0u8; 256 * 1024];
        let mut got: u64 = 0;
        let mut last = -1.0f32;
        loop {
            let n = reader.read(&mut buf)?;
            if n == 0 {
                break;
            }
            file.write_all(&buf[..n])?;
            got += n as u64;
            if total > 0 {
                let f = got as f32 / total as f32;
                // Не чаще раза на 0.2% — события не заваливают интерфейс.
                if f - last >= 0.002 {
                    last = f;
                    report(f);
                }
            }
        }
        file.flush()?;
    }
    if total > 0 {
        let got = std::fs::metadata(&tmp)?.len();
        if got < total {
            let _ = std::fs::remove_file(&tmp);
            return Err(AppError::Http(format!(
                "download model: оборвалось ({got} из {total} байт)"
            )));
        }
    }
    std::fs::rename(&tmp, dst)?;
    Ok(())
}

/// Гарантирует модель Whisper на диске: если её нет — скачивает (прогресс
/// зовётся только при реальной загрузке). Возвращает путь.
pub fn ensure_whisper(data_dir: &Path, id: &str, on_progress: &dyn Fn(f32)) -> AppResult<PathBuf> {
    validate_model_id(id)?;
    let path = whisper_path(data_dir, id);
    if whisper_present(data_dir, id) {
        return Ok(path);
    }
    download_to(&whisper_url(id), &path, on_progress)?;
    on_progress(1.0);
    Ok(path)
}

/// Удаляет файл модели Whisper (освободить место).
pub fn delete_whisper(data_dir: &Path, id: &str) -> AppResult<()> {
    validate_model_id(id)?;
    if is_parakeet(id) || is_tinyasr(id) {
        let dir = models_dir(data_dir).join(id);
        if dir.exists() {
            std::fs::remove_dir_all(dir)?;
        }
        return Ok(());
    }
    let path = whisper_path(data_dir, id);
    if path.exists() {
        std::fs::remove_file(path)?;
    }
    Ok(())
}

/// Статус одной модели для экрана «Модели».
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct ModelInfo {
    pub id: String,
    /// "whisper" | "parakeet" | "tinyasr" | "diarize".
    pub kind: String,
    pub installed: bool,
    /// Размер на диске (если скачана) или примерный размер загрузки, байт.
    pub bytes: u64,
}

/// Статус всех моделей: каталог Whisper + модели диаризации.
pub fn status(data_dir: &Path) -> Vec<ModelInfo> {
    let mut out: Vec<ModelInfo> = WHISPER_MODELS
        .iter()
        .map(|m| {
            let path = whisper_path(data_dir, m.id);
            let installed = whisper_present(data_dir, m.id);
            let bytes = if installed {
                std::fs::metadata(&path).map(|x| x.len()).unwrap_or(m.approx_bytes)
            } else {
                m.approx_bytes
            };
            ModelInfo { id: m.id.into(), kind: "whisper".into(), installed, bytes }
        })
        .collect();
    let pk = parakeet_present(data_dir);
    out.insert(
        0,
        ModelInfo {
            id: PARAKEET.into(),
            kind: "parakeet".into(),
            installed: pk,
            bytes: if pk {
                PARAKEET_FILES
                    .iter()
                    .chain([&PARAKEET_WEIGHTS])
                    .filter_map(|f| std::fs::metadata(parakeet_dir(data_dir).join(f)).ok())
                    .map(|m| m.len())
                    .sum()
            } else {
                490_000_000
            },
        },
    );
    out.insert(
        1,
        ModelInfo {
            id: TINYASR.into(),
            kind: "tinyasr".into(),
            installed: tinyasr_present(data_dir),
            // Скачанная занимает чуть больше: по сети файлы идут сжатыми.
            bytes: if tinyasr_present(data_dir) {
                TINYASR_FILES.iter().map(|(_, len)| len).sum()
            } else {
                35_300_000
            },
        },
    );
    let diar_installed = crate::diarize::models_present(data_dir);
    out.push(ModelInfo {
        id: "voices".into(),
        kind: "diarize".into(),
        installed: diar_installed,
        bytes: if diar_installed {
            crate::diarize::models_size(data_dir)
        } else {
            33_000_000
        },
    });
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_and_blank_map_to_turbo() {
        assert_eq!(whisper_id(None), DEFAULT_WHISPER);
        assert_eq!(whisper_id(Some("  ")), DEFAULT_WHISPER);
        assert_eq!(whisper_id(Some("medium")), "medium");
        assert!(WHISPER_MODELS.iter().any(|m| m.id == DEFAULT_WHISPER));
    }

    #[test]
    fn status_reports_installed_whisper() {
        let dir = tempfile::tempdir().unwrap();
        let st = status(dir.path());
        assert!(st.iter().all(|m| !m.installed));
        std::fs::create_dir_all(models_dir(dir.path())).unwrap();
        std::fs::write(whisper_path(dir.path(), "base"), vec![0u8; 1_000_001]).unwrap();
        let st = status(dir.path());
        let base = st.iter().find(|m| m.id == "base").unwrap();
        assert!(base.installed);
        assert_eq!(base.bytes, 1_000_001);
        assert!(st.iter().any(|m| m.kind == "diarize" && !m.installed));
        assert!(st.iter().any(|m| m.id == PARAKEET && !m.installed));
        // Parakeet: каталог с файлами → скачана; удаление убирает каталог.
        let pd = parakeet_dir(dir.path());
        std::fs::create_dir_all(&pd).unwrap();
        for f in PARAKEET_FILES {
            std::fs::write(pd.join(f), b"x").unwrap();
        }
        assert!(!parakeet_present(dir.path()), "маленький encoder — оборванная закачка");
        // Веса отдельным файлом (архив с 25.12.2026) — модель целая.
        let sized = |f: &str, len: u64| {
            std::fs::File::create(pd.join(f)).unwrap().set_len(len).unwrap();
        };
        sized("encoder.int8.onnx", 42_000_000);
        assert!(!parakeet_present(dir.path()), "encoder без своих весов");
        sized(PARAKEET_WEIGHTS, 110_000_000);
        assert!(parakeet_present(dir.path()));
        let pk = status(dir.path()).into_iter().find(|m| m.id == PARAKEET).unwrap();
        assert!(pk.installed && pk.bytes > 152_000_000, "веса входят в размер");
        // Прежний архив: веса внутри encoder, отдельного файла нет.
        std::fs::remove_file(pd.join(PARAKEET_WEIGHTS)).unwrap();
        sized("encoder.int8.onnx", 110_000_000);
        assert!(parakeet_present(dir.path()));
        delete_whisper(dir.path(), PARAKEET).unwrap();
        assert!(!pd.exists());
        // TinyASR: только файлы точного размера считаются скачанными.
        let td = tinyasr_dir(dir.path());
        std::fs::create_dir_all(&td).unwrap();
        for (f, len) in TINYASR_FILES {
            assert!(!tinyasr_present(dir.path()));
            std::fs::File::create(td.join(f)).unwrap().set_len(*len).unwrap();
        }
        let ta = |d: &Path| status(d).into_iter().find(|m| m.id == TINYASR).unwrap();
        assert!(ta(dir.path()).installed);
        std::fs::File::create(td.join("en-ru-uk.tzf")).unwrap().set_len(1_000).unwrap();
        assert!(!ta(dir.path()).installed, "оборванный файл");
        delete_whisper(dir.path(), TINYASR).unwrap();
        assert!(!td.exists());
        delete_whisper(dir.path(), "base").unwrap();
        assert!(!whisper_present(dir.path(), "base"));
    }

    #[test]
    fn picks_parakeet_by_default_and_whisper_for_other_languages() {
        assert_eq!(pick_model(None, Some("ru")), PARAKEET);
        assert_eq!(pick_model(Some(""), None), PARAKEET);
        assert_eq!(pick_model(Some(PARAKEET), Some("auto")), PARAKEET);
        assert_eq!(pick_model(Some(PARAKEET), Some("kk")), DEFAULT_WHISPER);
        assert_eq!(pick_model(Some("medium"), Some("kk")), "medium");
        assert_eq!(pick_model(Some(TINYASR), Some("ru")), TINYASR);
        assert_eq!(pick_model(Some(TINYASR), None), TINYASR);
        assert_eq!(pick_model(Some(TINYASR), Some("de")), DEFAULT_WHISPER);
    }

    #[test]
    fn rejects_bad_model_ids() {
        let dir = tempfile::tempdir().unwrap();
        assert!(delete_whisper(dir.path(), "../x").is_err());
        assert!(delete_whisper(dir.path(), "a/b").is_err());
        assert!(ensure_whisper(dir.path(), "", &|_| {}).is_err());
    }
}
