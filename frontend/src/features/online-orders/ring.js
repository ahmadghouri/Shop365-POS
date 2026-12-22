/**
 * A short two-tone ring for a new online order, made with Web Audio (no sound file).
 * Browsers only play sound after the person has clicked the page once; until then it is
 * silent and the badge still shows.
 */
export function ringNewOrder() {
  const AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!AudioContextClass) return;
  try {
    const context = new AudioContextClass();
    [880, 660, 880].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.value = 0.2;
      oscillator.connect(gain).connect(context.destination);
      const start = context.currentTime + index * 0.25;
      oscillator.start(start);
      oscillator.stop(start + 0.2);
    });
    setTimeout(() => context.close(), 1500);
  } catch {
    // No sound on this computer; the badge still shows.
  }
}
