//! Сравнение движков на одних записях: расшифровывает список WAV 16 кГц моно
//! и печатает JSON-строки {"file","secs","took","text"}, последней — сводку
//! {"engine","load","audio","took","peak_rss_mb"}. WER считается отдельно.
//! Каждый движок — своим процессом: иначе память не разделить.
//!
//! `cargo run --release -p uxo-core --features parakeet,tinyasr --example asr_compare -- <parakeet|tinyasr> <data_dir> <список.txt>`

use std::path::Path;
use std::time::Instant;

use uxo_core::parakeet::ParakeetTranscriber;
use uxo_core::tinyasr::TinyAsrTranscriber;
use uxo_core::transcriber::Transcriber;

/// Пик памяти процесса, МБ (только Linux; иначе 0).
fn peak_rss_mb() -> u64 {
    std::fs::read_to_string("/proc/self/status")
        .unwrap_or_default()
        .lines()
        .find_map(|l| l.strip_prefix("VmHWM:")?.split_whitespace().next()?.parse::<u64>().ok())
        .unwrap_or(0)
        / 1024
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let (engine, data_dir) = (args[1].as_str(), Path::new(&args[2]));
    let list = std::fs::read_to_string(&args[3]).expect("list");
    let report = |f: f32| eprint!("\rdownload {:.0}%", f * 100.0);
    // Модель качается до замера: загрузка в память меряется без сети.
    let t0;
    let asr: Box<dyn Transcriber> = match engine {
        "parakeet" => {
            uxo_core::parakeet::ensure_model(data_dir, &report).expect("model");
            t0 = Instant::now();
            Box::new(ParakeetTranscriber::managed(data_dir, &|_| {}).expect("model"))
        }
        "tinyasr" => {
            uxo_core::tinyasr::ensure_model(data_dir, &report).expect("model");
            t0 = Instant::now();
            Box::new(TinyAsrTranscriber::managed(data_dir, "ru", &|_| {}).expect("model"))
        }
        other => panic!("неизвестный движок {other}"),
    };
    let load = t0.elapsed().as_secs_f64();
    let (mut audio, mut took) = (0f64, 0f64);
    for file in list.lines().filter(|l| !l.trim().is_empty()) {
        let secs = hound::WavReader::open(file).expect("wav").duration() as f64 / 16_000.0;
        let t = Instant::now();
        let segs = asr.transcribe(Path::new(file)).expect("asr");
        let dt = t.elapsed().as_secs_f64();
        audio += secs;
        took += dt;
        let text = segs.iter().map(|s| s.text.as_str()).collect::<Vec<_>>().join(" ");
        println!("{}", serde_json::json!({"file": file, "secs": secs, "took": dt, "text": text}));
    }
    println!(
        "{}",
        serde_json::json!({"engine": engine, "load": load, "audio": audio, "took": took, "peak_rss_mb": peak_rss_mb()})
    );
}
