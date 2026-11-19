#[cfg(target_os = "linux")]
use uxo_core::recorder::Recorder;
#[cfg(target_os = "linux")]
fn main() {
    let root = std::path::PathBuf::from(std::env::args().nth(1).expect("output directory"));
    std::fs::create_dir_all(&root).unwrap();
    let recorder = uxo_core::linux_recorder::LinuxRecorder::new();
    recorder.start(&root.join("mic.wav"), &root.join("system.wav")).unwrap();
    println!("recording");
    std::thread::sleep(std::time::Duration::from_secs(8));
    println!("{:?}", recorder.levels());
    println!("{:?}", recorder.stop().unwrap());
}

#[cfg(not(target_os = "linux"))]
fn main() {}
