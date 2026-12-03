//! Capturing what this computer's speakers play, per OS. Each `start` replaces
//! the previous capture and calls `sink` with interleaved stereo f32 chunks of
//! about 10 ms until `sink` returns false (the page went away).
use std::sync::atomic::{AtomicU64, Ordering};

/// Bumped by every `start`: an older capture thread sees the change and stops.
static GENERATION: AtomicU64 = AtomicU64::new(0);

#[cfg(target_os = "linux")]
pub fn start(rate: u32, mut sink: impl FnMut(&[f32]) -> bool + Send + 'static) -> Result<(), String> {
    use libpulse_binding::def::BufferAttr;
    use libpulse_binding::sample::{Format, Spec};
    use libpulse_binding::stream::Direction;
    use libpulse_simple_binding::Simple;

    let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let chunk_bytes = (rate as usize / 100) * 2 * 4; // 10 ms of stereo f32
    let (ready_tx, ready_rx) = std::sync::mpsc::channel::<Result<(), String>>();
    std::thread::spawn(move || {
        let spec = Spec { format: Format::F32le, channels: 2, rate };
        // Small fragments keep the delay between sound and picture short.
        let attr = BufferAttr {
            maxlength: u32::MAX,
            tlength: u32::MAX,
            prebuf: u32::MAX,
            minreq: u32::MAX,
            fragsize: chunk_bytes as u32,
        };
        // "@DEFAULT_MONITOR@": whatever the current output plays (speakers, HDMI,
        // Bluetooth headphones). Recording a monitor never opens a microphone.
        let stream = match Simple::new(
            None,
            "musicd",
            Direction::Record,
            Some("@DEFAULT_MONITOR@"),
            "this computer's sound",
            &spec,
            None,
            Some(&attr),
        ) {
            Ok(s) => s,
            Err(e) => {
                let _ = ready_tx.send(Err(format!("can't hear the speakers: {e}")));
                return;
            }
        };
        let _ = ready_tx.send(Ok(()));
        let mut bytes = vec![0u8; chunk_bytes];
        let mut pcm = vec![0f32; chunk_bytes / 4];
        // MUSICD_DEBUG=1: print the loudest sample heard each second.
        let debug = std::env::var_os("MUSICD_DEBUG").is_some();
        let (mut peak, mut chunks) = (0f32, 0u32);
        while GENERATION.load(Ordering::SeqCst) == generation {
            if stream.read(&mut bytes).is_err() {
                break;
            }
            for (v, b) in pcm.iter_mut().zip(bytes.chunks_exact(4)) {
                *v = f32::from_le_bytes([b[0], b[1], b[2], b[3]]);
            }
            if debug {
                peak = pcm.iter().fold(peak, |m, v| m.max(v.abs()));
                chunks += 1;
                if chunks == 100 {
                    eprintln!("musicd: speaker peak {peak:.3}");
                    (peak, chunks) = (0.0, 0);
                }
            }
            if !sink(&pcm) {
                break;
            }
        }
    });
    ready_rx.recv().map_err(|e| e.to_string())?
}

#[cfg(not(target_os = "linux"))]
pub fn start(_rate: u32, _sink: impl FnMut(&[f32]) -> bool + Send + 'static) -> Result<(), String> {
    let _ = GENERATION.fetch_add(1, Ordering::SeqCst);
    Err("hearing this computer's sound is not built for this system yet".into())
}
