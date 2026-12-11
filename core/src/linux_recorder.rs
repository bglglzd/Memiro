//! PipeWire capture uses the desktop session's default microphone and sink monitor.
use crate::error::{AppError, AppResult};
use crate::recorder::{Recorder, RecordingResult, TrackLevels};
use std::io::Read;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::{atomic::{AtomicU32, Ordering}, Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

struct Track {
    child: Child,
    writer: Option<JoinHandle<AppResult<u64>>>,
    peak: Arc<AtomicU32>,
}

impl Track {
    fn start(path: &Path, monitor: bool) -> AppResult<Self> {
        let wav = hound::WavWriter::create(path, hound::WavSpec {
            channels: 1, sample_rate: 16000, bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        }).map_err(|e| AppError::Audio(e.to_string()))?;
        let mut command = Command::new("pw-record");
        command.args(["--raw", "--rate", "16000", "--channels", "1", "--format", "s16"]);
        if monitor {
            command.args(["--target", "@DEFAULT_AUDIO_SINK@", "--properties",
                "{ stream.capture.sink = true node.name = memiro-system }"]);
        } else {
            command.args(["--properties", "{ node.name = memiro-microphone }"]);
        }
        let mut child = command.arg("-").stdout(Stdio::piped()).stderr(Stdio::null())
            .spawn().map_err(|e| AppError::Audio(format!("Cannot start PipeWire capture (pw-record): {e}")))?;
        let mut input = child.stdout.take().unwrap();
        let peak = Arc::new(AtomicU32::new(0));
        let meter = peak.clone();
        let writer = thread::spawn(move || {
            let mut wav = wav;
            let mut bytes = [0u8; 4096];
            let mut pending = None;
            let mut samples = 0u64;
            loop {
                let count = input.read(&mut bytes)?;
                if count == 0 { break; }
                for &byte in &bytes[..count] {
                    if let Some(low) = pending.take() {
                        let sample = i16::from_le_bytes([low, byte]);
                        wav.write_sample(sample).map_err(|e| AppError::Audio(e.to_string()))?;
                        meter.fetch_max(sample.unsigned_abs() as u32 * 1000 / 32768, Ordering::Relaxed);
                        samples += 1;
                    } else {
                        pending = Some(byte);
                    }
                }
            }
            wav.finalize().map_err(|e| AppError::Audio(e.to_string()))?;
            Ok(samples)
        });
        Ok(Self { child, writer: Some(writer), peak })
    }

    fn finish(&mut self) -> AppResult<u64> {
        let _ = self.child.kill();
        let _ = self.child.wait();
        self.writer.take().unwrap().join()
            .map_err(|_| AppError::Audio("Capture writer stopped unexpectedly".into()))?
    }
}

impl Drop for Track {
    fn drop(&mut self) {
        if self.writer.is_some() { let _ = self.finish(); }
    }
}

pub struct LinuxRecorder {
    tracks: Mutex<Option<(Track, Track)>>,
}

impl LinuxRecorder {
    pub fn new() -> Self { Self { tracks: Mutex::new(None) } }
}

impl Recorder for LinuxRecorder {
    fn start(&self, mic_path: &Path, system_path: &Path) -> AppResult<()> {
        let mut state = self.tracks.lock().unwrap();
        if state.is_some() { return Err(AppError::InvalidState("already recording".into())); }
        let mut mic = Track::start(mic_path, false)?;
        let mut system = Track::start(system_path, true)?;
        thread::sleep(Duration::from_millis(300));
        if mic.child.try_wait()?.is_some() || system.child.try_wait()?.is_some() {
            return Err(AppError::Audio("PipeWire capture failed. Check microphone and output device availability.".into()));
        }
        *state = Some((mic, system));
        Ok(())
    }

    fn stop(&self) -> AppResult<RecordingResult> {
        let mut state = self.tracks.lock().unwrap();
        let (mut mic, mut system) = state.take()
            .ok_or_else(|| AppError::InvalidState("not recording".into()))?;
        let mic_samples = mic.finish();
        let system_samples = system.finish();
        // Сбой одной дорожки не должен терять другую: встреча сохраняется
        // с тем, что записалось, ошибка — только если не записалось ничего.
        let samples = match (mic_samples, system_samples) {
            (Ok(m), Ok(s)) => m.max(s),
            (Ok(m), Err(e)) => { eprintln!("system track failed: {e}"); m }
            (Err(e), Ok(s)) => { eprintln!("mic track failed: {e}"); s }
            (Err(e), Err(_)) => return Err(e),
        };
        if samples == 0 { return Err(AppError::Audio("PipeWire returned no audio samples".into())); }
        Ok(RecordingResult { duration_secs: samples / 16000 })
    }

    fn is_recording(&self) -> bool { self.tracks.lock().unwrap().is_some() }

    fn levels(&self) -> TrackLevels {
        let state = self.tracks.lock().unwrap();
        match state.as_ref() {
            Some((mic, system)) => TrackLevels {
                mic: mic.peak.swap(0, Ordering::Relaxed),
                system: system.peak.swap(0, Ordering::Relaxed),
            },
            None => TrackLevels::default(),
        }
    }

    fn warning(&self) -> Option<String> {
        let mut state = self.tracks.lock().unwrap();
        let (mic, system) = state.as_mut()?;
        if mic.child.try_wait().ok().flatten().is_some() || system.child.try_wait().ok().flatten().is_some() {
            Some("PipeWire capture stopped unexpectedly. Stop and restart the recording.".into())
        } else { None }
    }
}
