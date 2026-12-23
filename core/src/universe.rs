use crate::address::{CoreError, DmxAddress, UNIVERSE_LEN};

/// Fixed-size 512-byte DMX universe buffer. Default state is blackout (all zeros).
#[derive(Clone, PartialEq, Eq)]
pub struct Universe {
    slots: [u8; UNIVERSE_LEN],
}

impl Default for Universe {
    fn default() -> Self {
        Self::blackout()
    }
}

impl std::fmt::Debug for Universe {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Universe")
            .field("active_slots", &self.slots.iter().filter(|&&v| v != 0).count())
            .field("last_nonzero_len", &self.last_nonzero_len())
            .finish()
    }
}

impl Universe {
    pub const fn blackout() -> Self {
        Self {
            slots: [0u8; UNIVERSE_LEN],
        }
    }

    pub const fn from_bytes(slots: [u8; UNIVERSE_LEN]) -> Self {
        Self { slots }
    }

    pub fn clear(&mut self) {
        self.slots.fill(0);
    }

    pub fn get(&self, address: DmxAddress) -> u8 {
        self.slots[address.index()]
    }

    pub fn set(&mut self, address: DmxAddress, value: u8) {
        self.slots[address.index()] = value;
    }

    pub fn set_range(&mut self, start: DmxAddress, values: &[u8]) -> Result<(), CoreError> {
        let start_index = start.index();
        if start_index + values.len() > UNIVERSE_LEN {
            return Err(CoreError::RangeOutOfBounds {
                start: start.value(),
                len: values.len(),
            });
        }
        self.slots[start_index..start_index + values.len()].copy_from_slice(values);
        Ok(())
    }

    pub fn as_bytes(&self) -> &[u8; UNIVERSE_LEN] {
        &self.slots
    }

    pub fn as_bytes_mut(&mut self) -> &mut [u8; UNIVERSE_LEN] {
        &mut self.slots
    }

    /// Returns the shortest prefix length containing all non-zero channels (`0..=512`).
    pub fn last_nonzero_len(&self) -> usize {
        self.slots
            .iter()
            .rposition(|&v| v != 0)
            .map_or(0, |index| index + 1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_universe_is_blackout() {
        let u = Universe::default();
        assert_eq!(u.last_nonzero_len(), 0);
        assert!(u.as_bytes().iter().all(|&b| b == 0));
    }

    #[test]
    fn set_and_range_update_expected_indices() {
        let mut u = Universe::default();
        let addr = DmxAddress::new(33).unwrap();
        u.set(addr, 255);
        assert_eq!(u.as_bytes()[32], 255);
        assert_eq!(u.get(addr), 255);
        assert_eq!(u.last_nonzero_len(), 33);

        u.set_range(DmxAddress::new(510).unwrap(), &[10, 20, 30]).unwrap();
        assert_eq!(u.as_bytes()[509], 10);
        assert_eq!(u.as_bytes()[511], 30);
        assert!(u.set_range(DmxAddress::new(511).unwrap(), &[1, 2, 3]).is_err());
    }
}
