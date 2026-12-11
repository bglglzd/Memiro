//! Замер скорости Whisper на дорожках записи (CPU/GPU — по фичам сборки).
//! `cargo run --release -p uxo-core --features gpu --example whisper_bench -- <data_dir> <wav>...`

use std::path::Path;
use uxo_core::transcriber::Transcriber;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let data_dir = Path::new(&args[1]);
    let t0 = std::time::Instant::now();
    let asr = uxo_core::whisper::WhisperTranscriber::managed(data_dir, Some("large-v3-turbo-q8_0"), Some("ru".into()), &|_| {})
        .expect("model");
    println!("загрузка модели: {:.1} c", t0.elapsed().as_secs_f32());
    for src in &args[2..] {
        let secs = uxo_core::audio::wav_duration_secs(Path::new(src)).unwrap_or(0);
        let t = std::time::Instant::now();
        let segs = asr.transcribe(Path::new(src)).expect("asr");
        let took = t.elapsed().as_secs_f32();
        println!("== {src}: {secs} c аудио → {took:.1} c, {} реплик (×{:.0} быстрее реального времени)", segs.len(), secs as f32 / took.max(0.01));
        let words: usize = segs.iter().map(|s| s.text.split_whitespace().count()).sum();
        let speech: f64 = segs.iter().map(|s| s.end_secs - s.start_secs).sum();
        println!("   слов: {words}, речь в репликах: {speech:.0} c");
        if std::env::var("BENCH_DUMP").is_ok() {
            for s in &segs {
                println!("  [{:7.2}-{:7.2}] {}", s.start_secs, s.end_secs, s.text);
            }
        }
    }
}
