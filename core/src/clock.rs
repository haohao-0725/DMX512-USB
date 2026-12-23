use std::sync::atomic::{AtomicU64, Ordering};

/// Monotonic millisecond clock abstraction injected from the host app.
pub trait Clock: Send + Sync {
    fn now_ms(&self) -> u64;
}

/// Deterministic clock for unit tests; never reads the system clock.
#[derive(Debug, Default)]
pub struct FakeClock {
    now_ms: AtomicU64,
}

impl FakeClock {
    pub const fn new(initial_ms: u64) -> Self {
        Self {
            now_ms: AtomicU64::new(initial_ms),
        }
    }

    pub fn set_ms(&self, now_ms: u64) {
        self.now_ms.store(now_ms, Ordering::Relaxed);
    }

    pub fn advance_ms(&self, delta_ms: u64) -> u64 {
        self.now_ms.fetch_add(delta_ms, Ordering::Relaxed) + delta_ms
    }
}

impl Clock for FakeClock {
    fn now_ms(&self) -> u64 {
        self.now_ms.load(Ordering::Relaxed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fake_clock_advances_deterministically() {
        let clock = FakeClock::new(100);
        assert_eq!(clock.now_ms(), 100);
        assert_eq!(clock.advance_ms(250), 350);
        assert_eq!(clock.now_ms(), 350);
        clock.set_ms(0);
        assert_eq!(clock.now_ms(), 0);
    }
}
