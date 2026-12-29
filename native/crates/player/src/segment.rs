use rodio::{source::SeekError, Source};
use std::time::Duration;

// Expose just one CUE interval to the sink, including when it seeks while paused.
pub struct Segment<S> {
    input: S,
    first: u64,
    frames: u64,
    remaining: u64,
}
impl<S: Source> Segment<S> {
    pub fn new(input: S, frame: u64, seconds: f64) -> Result<Self, SeekError> {
        let rate = input.sample_rate() as u64;
        let first = (frame * rate + 37) / 75;
        let frames = (seconds * rate as f64).round() as u64;
        let mut segment = Self {
            input,
            first,
            frames,
            remaining: 0,
        };
        segment.try_seek(Duration::ZERO)?;
        Ok(segment)
    }
}
impl<S: Source> Iterator for Segment<S> {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        if self.remaining == 0 {
            return None;
        }
        self.remaining -= 1;
        self.input.next()
    }
}
impl<S: Source> Source for Segment<S> {
    fn channels(&self) -> u16 {
        self.input.channels()
    }
    fn sample_rate(&self) -> u32 {
        self.input.sample_rate()
    }
    fn total_duration(&self) -> Option<Duration> {
        Some(Duration::from_secs_f64(
            self.frames as f64 / self.sample_rate() as f64,
        ))
    }
    fn current_span_len(&self) -> Option<usize> {
        let left = self.remaining.min(usize::MAX as u64) as usize;
        Some(self.input.current_span_len().unwrap_or(left).min(left))
    }
    fn try_seek(&mut self, pos: Duration) -> Result<(), SeekError> {
        let rate = self.sample_rate() as f64;
        let offset = ((pos.as_secs_f64() * rate).round() as u64).min(self.frames);
        if offset < self.frames {
            // Symphonia floors fractional ticks. Stay just inside the requested sample.
            self.input.try_seek(Duration::from_secs_f64(
                ((self.first + offset) as f64 + 0.25) / rate,
            ))?;
        }
        self.remaining = (self.frames - offset) * self.channels() as u64;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rodio::Decoder;
    use std::{fs::File, path::PathBuf};
    #[test]
    #[ignore = "requires RESONANCE_CUE"]
    fn cue_sample_boundaries() {
        let path =
            PathBuf::from(std::env::var_os("RESONANCE_CUE").unwrap()).join("迪克牛仔 - 咆哮.wav");
        let open = || Decoder::try_from(File::open(&path).unwrap()).unwrap();
        let mut whole = open();
        let bounds = [
            0u64, 20040, 41172, 66107, 88957, 108535, 131372, 153367, 179590, 198070, 219420,
        ];
        for pair in bounds.windows(2) {
            let frames = (pair[1] - pair[0]) * 588;
            let mut part = Segment::new(open(), pair[0], frames as f64 / 44100.).unwrap();
            assert_eq!(
                part.by_ref().take(8192).collect::<Vec<_>>(),
                whole.by_ref().take(8192).collect::<Vec<_>>(),
                "start at {}",
                pair[0]
            );
            let remaining = frames * 2 - 8192 - 1024;
            whole.nth(remaining as usize - 1).unwrap();
            part.try_seek(Duration::from_secs_f64((frames - 512) as f64 / 44100.))
                .unwrap();
            let end = part.take(2048).collect::<Vec<_>>();
            assert_eq!(end.len(), 1024);
            assert_eq!(
                end,
                whole.by_ref().take(1024).collect::<Vec<_>>(),
                "end at {}",
                pair[1]
            );
        }
        assert!(whole.next().is_none());
    }
}
