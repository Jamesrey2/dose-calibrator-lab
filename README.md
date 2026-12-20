# Dose calibrator lab

A browser simulator for nuclear medicine technologists to practice with a dose calibrator on an isometric hot-lab bench. No install, no build step: open `index.html`.

**Live page:** https://jamesrey2.github.io/dose-calibrator-lab/

## What it does
- Two consoles modeled on the front-panel workflow of the Capintec CRC-25R (keypad and LCD) and CRC-55tR (touchscreen).
- Daily constancy, accuracy, linearity (decay and sleeve methods) and geometry QC with decaying reference sources and a QC logbook.
- Patient dose preparation against work orders, with dial setting (calibration number) editing.
- A cutaway of the ion chamber well: drag sources in, raise the dipper, and watch geometry effects (useful for Lu-177).
- Instructor fault injection (drift, saturation, offset, high voltage, contamination, bad cal number).
- Synthesized sound effects, with a mute button.

## Read this before sharing it
- **Training tool, not for clinical use.** Not affiliated with or endorsed by Capintec or Mirion.
- Calibration numbers come from the CRC-25R manual (Rev. L) and Mirion's 2018 update. **Lu-177 values are simulator-only.**
- Chamber dimensions, response curves, wall effects, drift and saturation are schematic, not manufacturer data.
- QC limits (+/-5% test, +/-10% repair) are placeholders. Your license, manufacturer manual and RSO govern.
- Not simulated: Mo-99 breakthrough assay, printer, USB, 55tR well-counter mode.

## Files
`engine.js` physics and QC math, `app.js` console and lab logic (no DOM), `ui.js` rendering, `sound.js` audio, `styles.css`, `index.html`.

## License
MIT, see LICENSE.
