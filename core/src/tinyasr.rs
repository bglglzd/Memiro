//! Распознавание TinyASR (Telegram): маленькая модель на чистом Rust.
//!
//! Русский, английский и украинский с пунктуацией; ~35 МБ загрузки, без
//! ONNX Runtime и видеокарты. Модель распознаёт ровно один, заранее заданный
//! язык. Файлы качаются один раз с Hugging Face с закреплённой версии и
//! проверяются по SHA-256; дальше всё работает без сети.
//!
//! Движок сам находит речь (Silero VAD), режет запись по концам предложений
//! и отдаёт слова со временем — здесь они собираются в реплики.

use std::path::Path;

use sha2::{Digest, Sha256};
use tinyasr::{Models, Transcription, Word, DEFAULT_BEAM};

use crate::error::{AppError, AppResult};
use crate::models::{
    download_to, tinyasr_complete, tinyasr_dir, tinyasr_present, TINYASR_FILES, TINYASR_LANGS,
};
use crate::transcriber::Transcriber;
use crate::transcript::Segment;

/// Закреплённая версия моделей: новые файлы под тем же именем не подменят её.
const BASE: &str = "https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models";
/// SHA-256 сжатых файлов (`<имя>.gz`) в порядке [`TINYASR_FILES`] и доля
/// каждого в загрузке.
const PACKED: [(&str, f32); 2] = [
    ("5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53", 0.945),
    ("4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13", 0.055),
];

const SR: usize = 16_000;

fn err(e: impl std::fmt::Display) -> AppError {
    AppError::Audio(format!("tinyasr: {e}"))
}

fn sha256(path: &Path) -> AppResult<String> {
    let mut hasher = Sha256::new();
    std::io::copy(&mut std::fs::File::open(path)?, &mut hasher)?;
    Ok(hasher.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Проверяет сжатый файл по SHA-256 и распаковывает его в `dst`.
fn unpack_checked(gz: &Path, want: &str, dst: &Path) -> AppResult<()> {
    let got = sha256(gz)?;
    if got != want {
        return Err(AppError::Http(format!(
            "download tinyasr: файл повреждён или подменён (sha256 {got})"
        )));
    }
    let mut out = std::fs::File::create(dst)?;
    std::io::copy(&mut flate2::read::GzDecoder::new(std::fs::File::open(gz)?), &mut out)?;
    Ok(())
}

/// Гарантирует модель на диске: качает один раз, проверяет и только затем
/// ставит на место (временный каталог, затем переименование).
pub fn ensure_model(data_dir: &Path, on_progress: &dyn Fn(f32)) -> AppResult<()> {
    if tinyasr_present(data_dir) {
        return Ok(());
    }
    let dir = tinyasr_dir(data_dir);
    let tmp = dir.with_extension("part");
    let _ = std::fs::remove_dir_all(&tmp);
    std::fs::create_dir_all(&tmp)?;
    let fetch = || -> AppResult<()> {
        let mut before = 0.0f32;
        for ((name, _), (sha, share)) in TINYASR_FILES.iter().zip(PACKED) {
            let gz = tmp.join(format!("{name}.gz"));
            download_to(&format!("{BASE}/{name}.gz"), &gz, &|f| on_progress(before + f * share))?;
            unpack_checked(&gz, sha, &tmp.join(name))?;
            std::fs::remove_file(&gz)?;
            before += share;
        }
        if !tinyasr_complete(&tmp) {
            return Err(AppError::Http("download tinyasr: файлы неполные".into()));
        }
        Ok(())
    };
    if let Err(e) = fetch() {
        let _ = std::fs::remove_dir_all(&tmp);
        return Err(e);
    }
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::rename(&tmp, &dir)?;
    on_progress(1.0);
    Ok(())
}

/// Язык распознавания: первый знакомый модели из языков разговора, иначе
/// заданный, иначе русский (сама модель язык не определяет).
pub fn pick_language(language: Option<&str>, allowed: &[String]) -> &'static str {
    allowed
        .iter()
        .map(String::as_str)
        .chain(language)
        .find_map(|l| {
            let l = l.trim().to_lowercase();
            TINYASR_LANGS.iter().find(|k| **k == l).copied()
        })
        .unwrap_or("ru")
}

/// Тишина до и после записи, отсчётов (0,5 с): иначе движок теряет слово,
/// с которого запись начинается без паузы.
const EDGE: usize = SR / 2;

/// Во сколько раз усилить запись с таким пиком. Тихую речь (дальний микрофон)
/// движок принимает за тишину; обычную громкость не трогаем.
fn quiet_gain(peak: f32) -> f32 {
    if peak > 0.0 && peak < 0.25 {
        (0.7 / peak).min(30.0)
    } else {
        1.0
    }
}

pub struct TinyAsrTranscriber {
    models: Models,
    lang: &'static str,
}

impl TinyAsrTranscriber {
    /// Гарантирует модель (скачивание — только в первый раз) и грузит её.
    pub fn managed(data_dir: &Path, lang: &'static str, on_download: &dyn Fn(f32)) -> AppResult<Self> {
        ensure_model(data_dir, on_download)?;
        let dir = tinyasr_dir(data_dir);
        let mut models =
            Models::load_file(dir.join(TINYASR_FILES[0].0), dir.join(TINYASR_FILES[1].0)).map_err(err)?;
        models.set_threads(
            std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).clamp(1, 8),
        );
        Ok(Self { models, lang })
    }

    /// Расшифровка файла (16 кГц моно) с прогрессом (готово секунд, всего).
    /// Файл читается по частям: память не растёт с длиной записи.
    pub fn transcribe_file(
        &self,
        wav_path: &Path,
        on_progress: &dyn Fn(usize, usize),
    ) -> AppResult<Vec<Segment>> {
        let open = || hound::WavReader::open(wav_path).map_err(|e| AppError::Audio(e.to_string()));
        let mut peak = 0f32;
        for s in open()?.into_samples::<i16>() {
            let v = s.map_err(|e| AppError::Audio(e.to_string()))?;
            peak = peak.max((v as f32 / 32768.0).abs());
        }
        let reader = open()?;
        let total = reader.duration() as usize;
        let samples = reader
            .into_samples::<i16>()
            .map(|s| s.map(|v| v as f32 / 32768.0).map_err(|e| AppError::Audio(e.to_string())));
        self.run(samples, total, quiet_gain(peak), on_progress)
    }

    /// Расшифровка отрывка (16 кГц моно f32) в реплики со временем от его начала.
    pub fn transcribe_samples(&self, samples: &[f32]) -> AppResult<Vec<Segment>> {
        let peak = samples.iter().fold(0f32, |p, v| p.max(v.abs()));
        self.run(samples.iter().map(|v| Ok(*v)), samples.len(), quiet_gain(peak), &|_, _| {})
    }

    fn run(
        &self,
        samples: impl Iterator<Item = AppResult<f32>>,
        total: usize,
        gain: f32,
        on_progress: &dyn Fn(usize, usize),
    ) -> AppResult<Vec<Segment>> {
        let mut t = Transcription::new(&self.models, self.lang, DEFAULT_BEAM).map_err(err)?;
        let total_secs = total.div_ceil(SR);
        let edge = || std::iter::repeat_n(0f32, EDGE).map(Ok);
        let mut samples = edge().chain(samples.map(|s| s.map(|v| v * gain))).chain(edge());
        let mut words: Vec<Word> = Vec::new();
        let mut done = 0usize;
        loop {
            let chunk: Vec<f32> = samples.by_ref().take(SR * 10).collect::<AppResult<_>>()?;
            let last = chunk.is_empty();
            if last {
                t.finish();
            } else {
                t.push(&chunk);
            }
            while let Some(piece) = t.next() {
                words.extend(piece);
                let now = (t.position() as usize).min(total_secs);
                if now > done {
                    done = now;
                    on_progress(done, total_secs);
                }
            }
            if last {
                break;
            }
        }
        if total_secs > 0 {
            on_progress(total_secs, total_secs);
        }
        // Время слов — от начала записи, без добавленной тишины.
        let shift = EDGE as f32 / SR as f32;
        for w in &mut words {
            w.start = (w.start - shift).max(0.0);
            w.end = (w.end - shift).max(w.start);
        }
        Ok(words_to_segments(&words, total as f64 / SR as f64))
    }
}

impl Transcriber for TinyAsrTranscriber {
    fn transcribe(&self, wav_path: &Path) -> AppResult<Vec<Segment>> {
        self.transcribe_file(wav_path, &|_, _| {})
    }
}

/// Слова → реплики по тем же правилам, что у Parakeet: разрыв на конце
/// предложения, на паузе > 1 с или если реплика длиннее 20 с.
fn words_to_segments(words: &[Word], audio_secs: f64) -> Vec<Segment> {
    let mut segs: Vec<Segment> = Vec::new();
    for w in words {
        let (start, end) = (w.start as f64, (w.end as f64).min(audio_secs));
        if let Some(s) = segs.last_mut() {
            let sentence_end = s.text.ends_with(['.', '?', '!', '…']);
            let split = start - s.end_secs > 1.0
                || (sentence_end && start - s.start_secs >= 1.5)
                || start - s.start_secs > 20.0;
            if w.join || !split {
                if !w.join {
                    s.text.push(' ');
                }
                s.text.push_str(&w.text);
                s.end_secs = end.max(s.end_secs);
                continue;
            }
        }
        segs.push(Segment { start_secs: start, end_secs: end.max(start + 0.2), text: w.text.clone() });
    }
    segs
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn w(start: f32, end: f32, text: &str) -> Word {
        Word { text: text.into(), start, end, join: false }
    }

    #[test]
    fn words_join_into_sentences_and_split_on_pause() {
        let words = [
            w(0.0, 0.5, "Привет."),
            w(1.9, 2.1, "Как"),
            w(2.1, 2.4, "дела?"),
            w(5.0, 7.0, "Норм"),
            Word { join: true, ..w(7.0, 7.1, "ально") },
        ];
        let s = words_to_segments(&words, 6.0);
        let texts: Vec<&str> = s.iter().map(|x| x.text.as_str()).collect();
        assert_eq!(texts, ["Привет.", "Как дела?", "Нормально"]);
        assert_eq!(s[1].start_secs as f32, 1.9);
        assert!(s[2].end_secs <= 6.0);
        assert!(words_to_segments(&[], 1.0).is_empty());
    }

    #[test]
    fn only_quiet_recordings_are_amplified() {
        assert_eq!(quiet_gain(0.0), 1.0);
        assert_eq!(quiet_gain(0.25), 1.0);
        assert_eq!(quiet_gain(0.9), 1.0);
        assert!((quiet_gain(0.1) - 7.0).abs() < 1e-4);
        assert_eq!(quiet_gain(0.001), 30.0);
    }

    #[test]
    fn language_is_always_one_the_model_knows() {
        let v = |x: &[&str]| x.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(pick_language(Some("ru"), &v(&["ru"])), "ru");
        assert_eq!(pick_language(None, &v(&["de", "EN"])), "en");
        assert_eq!(pick_language(Some("uk"), &[]), "uk");
        assert_eq!(pick_language(Some("auto"), &[]), "ru");
    }

    #[test]
    fn damaged_download_is_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let (gz, out) = (dir.path().join("m.gz"), dir.path().join("m"));
        let mut enc = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        enc.write_all(b"model").unwrap();
        let bytes = enc.finish().unwrap();
        std::fs::write(&gz, &bytes).unwrap();
        let sha = sha256(&gz).unwrap();
        unpack_checked(&gz, &sha, &out).unwrap();
        assert_eq!(std::fs::read(&out).unwrap(), b"model");
        std::fs::remove_file(&out).unwrap();
        std::fs::write(&gz, [&bytes[..], b"x"].concat()).unwrap();
        assert!(unpack_checked(&gz, &sha, &out).is_err());
        assert!(!out.exists(), "повреждённый файл не распаковывается");
    }
}
