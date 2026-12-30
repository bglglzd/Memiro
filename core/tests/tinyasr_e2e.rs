//! Сквозная проверка TinyASR на настоящей модели (~35 МБ) и записи pyannote
//! sample. `#[ignore]` — в CI запускается явно (`-- --ignored`).
//! TINYASR_E2E_DIR — готовый каталог данных (models/…, sample.wav) без сети.
#![cfg(feature = "tinyasr")]

use uxo_core::tinyasr::TinyAsrTranscriber;

const SAMPLE: &str =
    "https://raw.githubusercontent.com/pyannote/pyannote-audio/develop/tutorials/assets/sample.wav";

#[test]
#[ignore = "качает модель и аудио"]
fn transcribes_english_sample() {
    let tmp = tempfile::tempdir().unwrap();
    let root = std::env::var_os("TINYASR_E2E_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| tmp.path().to_path_buf());
    let wav = root.join("sample.wav");
    if !wav.exists() {
        uxo_core::models::download_to(SAMPLE, &wav, &|_| {}).unwrap();
    }
    let asr = TinyAsrTranscriber::managed(&root, "en", &|_| {}).unwrap();
    let last = std::cell::Cell::new((0, 0));
    let segs = asr.transcribe_file(&wav, &|done, total| last.set((done, total))).unwrap();
    let text: String = segs.iter().map(|s| s.text.as_str()).collect::<Vec<_>>().join(" ");
    println!("{text}");
    assert!(text.contains("New Jersey"), "{text}");
    assert!(text.contains("Chicago"), "{text}");
    assert!(segs.windows(2).all(|w| w[0].start_secs <= w[1].start_secs));
    assert!(segs.last().unwrap().end_secs <= 30.5);
    assert_eq!(last.get(), (30, 30), "прогресс доходит до конца");
}

/// Русская синтетическая запись из репозитория: первый запуск качает модель,
/// второй берёт её с диска (загрузка не вызывается).
#[test]
#[ignore = "качает модель"]
fn transcribes_russian_fixture_and_reuses_the_model() {
    let tmp = tempfile::tempdir().unwrap();
    let root = std::env::var_os("TINYASR_E2E_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| tmp.path().to_path_buf());
    let wav = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/synthetic-ru.wav");
    TinyAsrTranscriber::managed(&root, "ru", &|_| {}).unwrap();
    let asr = TinyAsrTranscriber::managed(&root, "ru", &|_| panic!("модель уже на диске")).unwrap();
    let segs = asr.transcribe_file(&wav, &|_, _| {}).unwrap();
    let text = segs.iter().map(|s| s.text.as_str()).collect::<Vec<_>>().join(" ").to_lowercase();
    println!("{text}");
    assert!(hits(&text) >= 5, "{text}");

    // Та же запись, но в 50 раз тише (как издалека) и без паузы в начале.
    let quiet: Vec<f32> = hound::WavReader::open(&wav)
        .unwrap()
        .into_samples::<i16>()
        .map(|s| (s.unwrap() / 50) as f32 / 32768.0)
        .skip_while(|v| v.abs() < 0.001)
        .collect();
    let segs = asr.transcribe_samples(&quiet).unwrap();
    let text = segs.iter().map(|s| s.text.as_str()).collect::<Vec<_>>().join(" ").to_lowercase();
    println!("{text}");
    assert!(hits(&text) >= 5, "тихая запись: {text}");
    assert!(segs[0].start_secs < 0.5, "время без добавленной тишины: {}", segs[0].start_secs);
    assert!(segs.last().unwrap().end_secs <= quiet.len() as f64 / 16_000.0 + 0.2);
}

fn hits(text: &str) -> usize {
    ["запись", "проверяем", "импорт", "распознавание", "сохранение", "текста"]
        .iter()
        .filter(|w| text.contains(**w))
        .count()
}
