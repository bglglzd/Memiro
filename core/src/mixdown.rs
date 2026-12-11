//! Сводная запись разговора: «Я» (микрофон) + «Собеседник» (звук звонка) на
//! одной дорожке (`merged.wav` в папке встречи).
//!
//! Дорожки выравниваются по громкости речи (тихий микрофон не тонет под
//! громким звонком), складываются и проходят мягкий лимитер — без щелчков
//! перегруза. Файлы читаются потоково: двухчасовая запись не грузится в память.

use crate::error::{AppError, AppResult};
use std::path::Path;

/// Кадр оценки громкости — 50 мс при 16 кГц.
const FRAME: usize = 800;
/// Целевой уровень речи (RMS громких кадров) ≈ −20 dBFS.
const TARGET: f32 = 0.1;
/// Пределы усиления: тишину не раздуваем, громкое не душим до нуля.
const MIN_GAIN: f32 = 0.25;
const MAX_GAIN: f32 = 8.0;
/// Ниже этого уровня дорожка считается тишиной — её усиление 1.
const SILENT: f32 = 0.003;
/// Шум дорожки после усиления не выше этого уровня (≈ −40 dBFS): выключенный
/// микрофон с ровным шумом комнаты не превращается в шипение под звонком.
const NOISE_CEIL: f32 = 0.01;
/// Порог мягкого лимитера: до него сигнал не меняется.
const KNEE: f32 = 0.9;

fn audio_err(e: hound::Error) -> AppError {
    AppError::Audio(e.to_string())
}

/// Уровень речи дорожки по RMS кадров: 90-й перцентиль среди кадров громче
/// тишины (паузы не тянут оценку вниз, редкие щелчки — вверх).
pub fn speech_level(frame_rms: &[f32]) -> f32 {
    let mut loud: Vec<f32> = frame_rms.iter().copied().filter(|v| *v > SILENT).collect();
    if loud.is_empty() {
        return 0.0;
    }
    loud.sort_by(|a, b| a.total_cmp(b));
    loud[((loud.len() - 1) as f32 * 0.9) as usize]
}

/// Усиление, приводящее уровень речи к целевому.
pub fn gain_for(level: f32) -> f32 {
    if level <= SILENT {
        1.0
    } else {
        (TARGET / level).clamp(MIN_GAIN, MAX_GAIN)
    }
}

/// Усиление дорожки по её кадрам: к целевому уровню речи, но шум (10-й
/// перцентиль кадров) не поднимается выше `NOISE_CEIL`; ослаблять — всегда можно.
pub fn track_gain(frame_rms: &[f32]) -> f32 {
    let gain = gain_for(speech_level(frame_rms));
    let mut all = frame_rms.to_vec();
    all.sort_by(|a, b| a.total_cmp(b));
    let floor = all.get(all.len() / 10).copied().unwrap_or(0.0);
    if gain <= 1.0 || floor <= 0.0 {
        return gain;
    }
    gain.min((NOISE_CEIL / floor).max(1.0))
}

/// Мягкий лимитер: линейно до `KNEE`, выше — плавное насыщение к 1.0.
pub fn soft_limit(x: f32) -> f32 {
    let a = x.abs();
    if a <= KNEE {
        x
    } else {
        let head = 1.0 - KNEE;
        x.signum() * (KNEE + head * ((a - KNEE) / head).tanh())
    }
}

/// Смешивает два сигнала с заданными усилениями (короткий дополняется тишиной).
pub fn mix(a: &[f32], ga: f32, b: &[f32], gb: f32) -> Vec<f32> {
    let n = a.len().max(b.len());
    (0..n)
        .map(|i| {
            let x = a.get(i).copied().unwrap_or(0.0) * ga + b.get(i).copied().unwrap_or(0.0) * gb;
            soft_limit(x)
        })
        .collect()
}

/// Потоковое чтение WAV (16 бит или float) в f32 по блокам.
struct Source {
    reader: hound::WavReader<std::io::BufReader<std::fs::File>>,
    float: bool,
    channels: usize,
}

impl Source {
    fn open(path: &Path) -> AppResult<Self> {
        let reader = hound::WavReader::open(path).map_err(audio_err)?;
        let spec = reader.spec();
        if spec.sample_rate != 16_000 {
            return Err(AppError::Audio(format!(
                "{}: ожидалось 16 кГц, а не {}",
                path.display(),
                spec.sample_rate
            )));
        }
        Ok(Self {
            float: spec.sample_format == hound::SampleFormat::Float,
            channels: spec.channels.max(1) as usize,
            reader,
        })
    }

    /// Следующий блок (до `n` моно-сэмплов); пустой — конец файла.
    fn block(&mut self, n: usize, out: &mut Vec<f32>) -> AppResult<()> {
        out.clear();
        let ch = self.channels;
        let mut acc = 0.0f32;
        let mut k = 0usize;
        let mut push = |v: f32, out: &mut Vec<f32>| {
            acc += v;
            k += 1;
            if k == ch {
                out.push(acc / ch as f32);
                acc = 0.0;
                k = 0;
            }
        };
        if self.float {
            for s in self.reader.samples::<f32>() {
                push(s.map_err(audio_err)?, out);
                if out.len() >= n {
                    break;
                }
            }
        } else {
            for s in self.reader.samples::<i16>() {
                push(s.map_err(audio_err)? as f32 / 32768.0, out);
                if out.len() >= n {
                    break;
                }
            }
        }
        Ok(())
    }
}

/// RMS кадров всей дорожки (первый проход).
fn frame_levels(path: &Path) -> AppResult<Vec<f32>> {
    let mut src = Source::open(path)?;
    let mut buf = Vec::with_capacity(FRAME);
    let mut levels = Vec::new();
    loop {
        src.block(FRAME, &mut buf)?;
        if buf.is_empty() {
            break;
        }
        let e: f32 = buf.iter().map(|v| v * v).sum::<f32>() / buf.len() as f32;
        levels.push(e.sqrt());
    }
    Ok(levels)
}

/// Сводит дорожки в `dst` (16 кГц моно 16 бит). `b` может отсутствовать —
/// тогда это нормализованная копия `a`. Пишет во временный файл и
/// переименовывает: оборванная запись не оставит битый `merged.wav`.
pub fn mix_files(a: &Path, b: Option<&Path>, dst: &Path) -> AppResult<()> {
    let ga = track_gain(&frame_levels(a)?);
    let gb = match b {
        Some(p) => track_gain(&frame_levels(p)?),
        None => 0.0,
    };
    let tmp = dst.with_extension("wav.part");
    let spec = hound::WavSpec { channels: 1, sample_rate: 16_000, bits_per_sample: 16, sample_format: hound::SampleFormat::Int };
    let mut w = hound::WavWriter::create(&tmp, spec).map_err(audio_err)?;
    let mut sa = Source::open(a)?;
    let mut sb = match b {
        Some(p) => Some(Source::open(p)?),
        None => None,
    };
    let (mut ba, mut bb) = (Vec::new(), Vec::new());
    const BLOCK: usize = 16_000;
    loop {
        sa.block(BLOCK, &mut ba)?;
        match sb.as_mut() {
            Some(s) => s.block(BLOCK, &mut bb)?,
            None => bb.clear(),
        }
        if ba.is_empty() && bb.is_empty() {
            break;
        }
        for v in mix(&ba, ga, &bb, gb) {
            w.write_sample((v.clamp(-1.0, 1.0) * 32767.0) as i16).map_err(audio_err)?;
        }
    }
    w.finalize().map_err(audio_err)?;
    std::fs::rename(&tmp, dst)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(path: &Path, samples: &[f32]) {
        let spec = hound::WavSpec { channels: 1, sample_rate: 16_000, bits_per_sample: 16, sample_format: hound::SampleFormat::Int };
        let mut w = hound::WavWriter::create(path, spec).unwrap();
        for v in samples {
            w.write_sample((v * 32767.0) as i16).unwrap();
        }
        w.finalize().unwrap();
    }

    fn tone(secs: f32, amp: f32, hz: f32) -> Vec<f32> {
        (0..(secs * 16_000.0) as usize)
            .map(|i| amp * (i as f32 * hz * std::f32::consts::TAU / 16_000.0).sin())
            .collect()
    }

    fn read(path: &Path) -> Vec<f32> {
        hound::WavReader::open(path).unwrap().samples::<i16>().map(|s| s.unwrap() as f32 / 32768.0).collect()
    }

    #[test]
    fn limiter_is_transparent_below_knee_and_bounded_above() {
        assert_eq!(soft_limit(0.5), 0.5);
        assert_eq!(soft_limit(-0.9), -0.9);
        assert!(soft_limit(3.0) <= 1.0 && soft_limit(3.0) > 0.95);
        assert!(soft_limit(0.95) < 0.95 && soft_limit(0.95) > 0.9);
        assert!(soft_limit(-3.0) >= -1.0);
    }

    #[test]
    fn silent_track_keeps_unity_gain() {
        assert_eq!(gain_for(speech_level(&[0.0, 0.001, 0.002])), 1.0);
    }

    #[test]
    fn steady_noise_of_a_muted_mic_is_not_raised() {
        // Выключенный микрофон: ровный шум 0.006 — не ×8, шум ≤ NOISE_CEIL.
        let noise = vec![0.006f32; 1000];
        assert!(track_gain(&noise) * 0.006 <= NOISE_CEIL + 1e-6);
        // Тихая речь в тихой комнате поднимается как раньше.
        let mut speech = vec![0.0005f32; 600];
        speech.extend(vec![0.02f32; 400]);
        assert!(track_gain(&speech) > 4.0);
        // Громкое ослабляется и при шуме.
        assert!(track_gain(&vec![0.5f32; 100]) < 0.3);
    }

    #[test]
    fn quiet_speech_is_raised_and_loud_speech_lowered() {
        assert!(gain_for(0.02) > 4.0);
        assert!(gain_for(0.5) < 0.3);
    }

    #[test]
    fn mixes_tracks_of_different_length_and_level() {
        let dir = tempfile::tempdir().unwrap();
        let (a, b, dst) = (dir.path().join("mic.wav"), dir.path().join("system.wav"), dir.path().join("merged.wav"));
        // Тихий микрофон 2 с, громкий звонок 3 с.
        write(&a, &tone(2.0, 0.02, 220.0));
        write(&b, &tone(3.0, 0.6, 440.0));
        mix_files(&a, Some(&b), &dst).unwrap();
        let out = read(&dst);
        assert_eq!(out.len(), 48_000, "длина — по длинной дорожке");
        let rms = |s: &[f32]| (s.iter().map(|v| v * v).sum::<f32>() / s.len() as f32).sqrt();
        // Хвост — только звонок, приведённый к целевому уровню.
        let tail = rms(&out[36_000..]);
        assert!((tail - TARGET).abs() < 0.03, "уровень звонка {tail}");
        assert!(out.iter().all(|v| v.abs() < 1.0));
        assert!(!dir.path().join("merged.wav.part").exists());
    }

    #[test]
    fn single_track_is_normalised_copy() {
        let dir = tempfile::tempdir().unwrap();
        let (a, dst) = (dir.path().join("audio.wav"), dir.path().join("merged.wav"));
        write(&a, &tone(1.0, 0.05, 300.0));
        mix_files(&a, None, &dst).unwrap();
        assert_eq!(read(&dst).len(), 16_000);
    }
}
