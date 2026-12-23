use clap::{Parser, Subcommand};
use dmx_core::{DmxAddress, Universe, UNIVERSE_LEN};
use dmx_driver_api::{DmxOutput, DmxOutputProvider, DriverError};
use dmx_driver_cyl_6602::{Cyl6602Output, Cyl6602Provider};
use dmx_driver_simulator::{SimulatorOutput, SimulatorProvider};
use std::process::ExitCode;
use std::thread;
use std::time::{Duration, Instant};

#[derive(Parser)]
#[command(name = "dmx-cli", about = "DMX512-USB command-line tool")]
struct Cli {
    /// Use the in-memory simulator instead of CYL-6602 hardware.
    #[arg(long, global = true)]
    simulator: bool,

    /// Target DMX universe (1-based).
    #[arg(long, global = true, default_value_t = 1)]
    universe: u16,

    /// Output loop refresh rate in frames per second.
    #[arg(long, global = true, default_value_t = 40.0)]
    fps: f32,

    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// List connected DMX output devices.
    Devices,

    /// Set a single DMX channel (address 1..=512, value 0..=255).
    Set {
        address: u16,
        value: u8,
        #[arg(long, default_value_t = 1500)]
        hold_ms: u64,
    },

    /// Set a contiguous range of DMX channels starting at `start` (1..=512).
    Range {
        start: u16,
        values: Vec<u8>,
        #[arg(long, default_value_t = 1500)]
        hold_ms: u64,
    },

    /// Send blackout (all 512 channels = 0).
    Blackout,

    /// Run a simple chase across consecutive channels.
    Chase {
        #[arg(long, default_value_t = 1)]
        start: u16,
        #[arg(long, default_value_t = 8)]
        count: usize,
        #[arg(long, default_value_t = 16)]
        steps: usize,
        #[arg(long, default_value_t = 150)]
        step_ms: u64,
    },

    /// Benchmark full 512-byte frame throughput.
    Bench {
        #[arg(long, default_value_t = 100)]
        frames: usize,
    },
}

fn open_output(simulator: bool, force_full_frame: bool) -> Result<Box<dyn DmxOutput>, DriverError> {
    if simulator {
        let mut out = SimulatorOutput::default();
        out.open()?;
        return Ok(Box::new(out));
    }

    let provider = Cyl6602Provider;
    let devices = provider.scan()?;
    let info = devices
        .into_iter()
        .next()
        .ok_or_else(|| DriverError::DeviceNotFound("CYL-6602 (2008:1066)".to_string()))?;
    let mut out = Cyl6602Output::from_info(&info);
    out.set_force_full_frame(force_full_frame);
    out.open()?;
    Ok(Box::new(out))
}

fn run(cli: Cli) -> Result<(), String> {
    let frame_period = Duration::from_secs_f32((1.0 / cli.fps.max(1.0)).max(0.005));

    match cli.command {
        Command::Devices => {
            if cli.simulator {
                for dev in SimulatorProvider.scan().map_err(|e| e.to_string())? {
                    println!("{} | {} | kind={}", dev.id, dev.name, dev.kind);
                }
                return Ok(());
            }
            let devices = Cyl6602Provider.scan().map_err(|e| e.to_string())?;
            if devices.is_empty() {
                println!("No CYL-6602 device found (VID 0x2008, PID 0x1066).");
            } else {
                for dev in devices {
                    println!(
                        "{} | vid={:04x} pid={:04x} | manufacturer={} | product={} | serial={}",
                        dev.id,
                        dev.vid.unwrap_or_default(),
                        dev.pid.unwrap_or_default(),
                        dev.manufacturer.as_deref().unwrap_or("-"),
                        dev.product.as_deref().unwrap_or("-"),
                        dev.serial.as_deref().unwrap_or("-"),
                    );
                }
            }
            Ok(())
        }
        Command::Set {
            address,
            value,
            hold_ms,
        } => {
            let addr = DmxAddress::new(address).map_err(|e| e.to_string())?;
            let mut out = open_output(cli.simulator, false).map_err(|e| e.to_string())?;
            let mut universe = Universe::blackout();
            universe.set(addr, value);
            let deadline = Instant::now() + Duration::from_millis(hold_ms);
            out.write_universe(cli.universe, universe.as_bytes())
                .map_err(|e| e.to_string())?;
            while Instant::now() < deadline {
                thread::sleep(frame_period);
                out.write_universe(cli.universe, universe.as_bytes())
                    .map_err(|e| e.to_string())?;
            }
            println!("Set ch{addr} = {value} for {hold_ms} ms, sending blackout.");
            out.close().map_err(|e| e.to_string())?;
            Ok(())
        }
        Command::Range {
            start,
            values,
            hold_ms,
        } => {
            let start_addr = DmxAddress::new(start).map_err(|e| e.to_string())?;
            let mut universe = Universe::blackout();
            universe
                .set_range(start_addr, &values)
                .map_err(|e| e.to_string())?;
            let mut out = open_output(cli.simulator, false).map_err(|e| e.to_string())?;
            out.write_universe(cli.universe, universe.as_bytes())
                .map_err(|e| e.to_string())?;
            let deadline = Instant::now() + Duration::from_millis(hold_ms);
            while Instant::now() < deadline {
                thread::sleep(frame_period);
                out.write_universe(cli.universe, universe.as_bytes())
                    .map_err(|e| e.to_string())?;
            }
            println!(
                "Set ch{}..={} ({} channels) for {hold_ms} ms, sending blackout.",
                start_addr,
                start_addr.value() as usize + values.len() - 1,
                values.len()
            );
            out.close().map_err(|e| e.to_string())?;
            Ok(())
        }
        Command::Blackout => {
            let mut out = open_output(cli.simulator, true).map_err(|e| e.to_string())?;
            out.write_universe(cli.universe, &[0u8; UNIVERSE_LEN])
                .map_err(|e| e.to_string())?;
            out.close().map_err(|e| e.to_string())?;
            println!("Blackout sent.");
            Ok(())
        }
        Command::Chase {
            start,
            count,
            steps,
            step_ms,
        } => {
            if count == 0 {
                return Err("count must be >= 1".to_string());
            }
            let start_addr = DmxAddress::new(start).map_err(|e| e.to_string())?;
            if start_addr.index() + count > UNIVERSE_LEN {
                return Err("chase channel range exceeds 512".to_string());
            }
            let mut out = open_output(cli.simulator, false).map_err(|e| e.to_string())?;
            for step in 0..steps {
                let mut universe = Universe::blackout();
                let active_offset = (step % count) as u16;
                let active_addr = start_addr.offset(active_offset).map_err(|e| e.to_string())?;
                universe.set(active_addr, 255);
                out.write_universe(cli.universe, universe.as_bytes())
                    .map_err(|e| e.to_string())?;
                thread::sleep(Duration::from_millis(step_ms));
            }
            out.close().map_err(|e| e.to_string())?;
            println!("Chase complete ({steps} steps), blackout sent.");
            Ok(())
        }
        Command::Bench { frames } => {
            let mut out = open_output(cli.simulator, true).map_err(|e| e.to_string())?;
            let mut samples_ms = Vec::with_capacity(frames);
            for i in 0..frames {
                let mut frame = [0u8; UNIVERSE_LEN];
                frame[0] = (i % 256) as u8;
                frame[UNIVERSE_LEN - 1] = ((i * 3) % 256) as u8;
                let t0 = Instant::now();
                out.write_universe(cli.universe, &frame)
                    .map_err(|e| e.to_string())?;
                samples_ms.push(t0.elapsed().as_secs_f64() * 1000.0);
            }
            out.close().map_err(|e| e.to_string())?;

            if samples_ms.is_empty() {
                return Err("frames must be >= 1".to_string());
            }
            samples_ms.sort_by(|a, b| a.total_cmp(b));
            let avg = samples_ms.iter().sum::<f64>() / samples_ms.len() as f64;
            let min = samples_ms[0];
            let max = *samples_ms.last().unwrap();
            let p95 = samples_ms[((samples_ms.len() - 1) * 95) / 100];
            let fps = if avg > 0.0 { 1000.0 / avg } else { 0.0 };
            println!(
                "Bench {frames} x 512 B: avg={avg:.2} ms ({fps:.2} fps), min={min:.2} ms, p95={p95:.2} ms, max={max:.2} ms"
            );
            Ok(())
        }
    }
}

fn main() -> ExitCode {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();

    let cli = Cli::parse();
    match run(cli) {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("error: {err}");
            ExitCode::FAILURE
        }
    }
}
