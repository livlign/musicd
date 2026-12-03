//! musicd desktop: the musicd page in its own window, hearing everything this
//! computer plays. The page calls `listen_system` and receives the speaker
//! output as raw interleaved stereo f32 PCM over a channel.
mod capture;

use tauri::ipc::{Channel, InvokeResponseBody};

#[tauri::command]
fn listen_system(sample_rate: u32, on_audio: Channel<InvokeResponseBody>) -> Result<(), String> {
    capture::start(sample_rate, move |pcm: &[f32]| {
        let mut bytes = Vec::with_capacity(pcm.len() * 4);
        for v in pcm {
            bytes.extend_from_slice(&v.to_le_bytes());
        }
        on_audio.send(InvokeResponseBody::Raw(bytes)).is_ok()
    })
}

/// Opens one of musicd's own web pages (the website, the GitHub repository) in
/// the default browser. Only those addresses are accepted.
#[tauri::command]
fn open_link(url: String) -> Result<(), String> {
    const ALLOWED: [&str; 2] = ["https://livlign.github.io/musicd/", "https://github.com/livlign/musicd"];
    if !ALLOWED.iter().any(|a| url.starts_with(a)) || url.chars().any(|c| c.is_whitespace() || c == '"') {
        return Err("not a musicd link".into());
    }
    #[cfg(target_os = "windows")]
    let result = std::process::Command::new("cmd").args(["/C", "start", "", &url]).spawn();
    #[cfg(target_os = "macos")]
    let result = std::process::Command::new("open").arg(&url).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = std::process::Command::new("xdg-open").arg(&url).spawn();
    result.map(|_| ()).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![listen_system, open_link])
        .run(tauri::generate_context!())
        .expect("error while running musicd");
}
