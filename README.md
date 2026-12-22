# Dose calibrator lab

A browser simulator for nuclear medicine technologists to practice with a dose calibrator on an isometric hot-lab bench. No install, no build step: open `index.html`.

**Live page:** https://jamesrey2.github.io/dose-calibrator-lab/

## What it does
- Two consoles modeled on the front-panel workflow of the Capintec CRC-25R (keypad and LCD) and CRC-55tR (touchscreen).
- Daily constancy, accuracy, linearity (decay and sleeve methods) and geometry QC with decaying reference sources and a QC logbook.
- A guided morning shift (practice, or an assessment with one hidden equipment problem) with a score out of 100 and a printable day sheet.
- Generator elution with yield from Mo-99/Tc-99m ingrowth, and the Mo-99 breakthrough test (limit 0.15 uCi/mCi).
- Patient dose preparation: decay math, draw, assay, label, give, residual and net dose, within +/-10%. Doses cannot be released until that console passes daily QC.
- Liner change, well cleaning and tag-out when a test fails.
- Dial setting (calibration number) editing.
- A cutaway of the ion chamber well: drag sources in, raise the dipper, and watch geometry effects (useful for Lu-177).
- Instructor fault injection (drift, saturation, offset, high voltage, contamination, bad cal number).
- Synthesized sound effects, with a mute button.

## Read this before sharing it
- **Training tool, not for clinical use.** Not affiliated with or endorsed by Capintec or Mirion.
- Calibration numbers come from the CRC-25R manual (Rev. L) and Mirion's 2018 update. **Lu-177 values are simulator-only.**
- Chamber dimensions, response curves, wall effects, drift and saturation are schematic, not manufacturer data.
- QC limits (+/-5% test, +/-10% repair) are placeholders. Your license, manufacturer manual and RSO govern.
- Not simulated: the CAP-MAC factor, ticket printer, USB, 55tR well-counter mode.
- The lab autosaves in the browser. Nothing leaves the page.

## Files
`engine.js` physics and QC math, `app.js` console and lab logic (no DOM), `ui.js` rendering, `shiftui.js` morning shift and day sheet, `survey.js`, `room.js` and `room3d.js` survey meters and room, `wellcounter.js` and `wcui.js` well counter, `sound.js` audio, `styles.css`, `index.html`.

## Tests
`node --test tests/lab.test.js` (Node 20 or later, no packages).

## License
MIT, see LICENSE.
