/** The sounds of Context Room, for the classic page and the new one (/?ui=juice).
 * The classic page reads the text between the two region marks in its own script (app.mjs). */
let contextRoomInteractionVariant = 0;
let contextRoomReverbImpulse = null;
// #region sounds
function contextRoomSoundTone(ac, output, at, options = {}) {
  const oscillator = ac.createOscillator();
  const envelope = ac.createGain();
  const start = at + Number(options.delay || 0);
  const duration = Math.max(0.025, Number(options.duration || 0.3));
  const attack = Math.max(0.0015, Number(options.attack || 0.008));
  const peak = Math.max(0.0002, Number(options.gain || 0.05));
  oscillator.type = options.type || "sine";
  oscillator.frequency.setValueAtTime(Number(options.frequency || 440), start);
  if (options.frequencyTo) oscillator.frequency.exponentialRampToValueAtTime(Number(options.frequencyTo), start + duration * 0.72);
  envelope.gain.setValueAtTime(0.0001, start);
  if (options.linearAttack) envelope.gain.linearRampToValueAtTime(peak, start + attack);
  else envelope.gain.exponentialRampToValueAtTime(peak, start + attack);
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(envelope);
  envelope.connect(output);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.03);
}

function contextRoomNoiseSource(ac, duration) {
  const length = Math.max(1, Math.floor(ac.sampleRate * duration));
  const buffer = ac.createBuffer(1, length, ac.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < samples.length; index += 1) samples[index] = Math.random() * 2 - 1;
  const source = ac.createBufferSource();
  source.buffer = buffer;
  return source;
}

function contextRoomSoundWhoosh(ac, output, at, options = {}) {
  const duration = Math.max(0.12, Number(options.duration || 0.3));
  const source = contextRoomNoiseSource(ac, duration + 0.04);
  const filter = ac.createBiquadFilter();
  const envelope = ac.createGain();
  const start = at + Number(options.delay || 0);
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(Number(options.frequency || 3600), start);
  filter.frequency.exponentialRampToValueAtTime(Number(options.frequencyTo || 900), start + duration);
  filter.Q.setValueAtTime(Number(options.q || 0.8), start);
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, Number(options.gain || 0.015)), start + 0.025);
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  source.connect(filter);
  filter.connect(envelope);
  envelope.connect(output);
  source.start(start);
  source.stop(start + duration + 0.03);
}

function contextRoomReverb(ac) {
  if (!contextRoomReverbImpulse) {
    const seconds = 0.68;
    const length = Math.floor(ac.sampleRate * seconds);
    contextRoomReverbImpulse = ac.createBuffer(2, length, ac.sampleRate);
    for (let channel = 0; channel < 2; channel += 1) {
      const samples = contextRoomReverbImpulse.getChannelData(channel);
      for (let index = 0; index < samples.length; index += 1) {
        samples[index] = (Math.random() * 2 - 1) * Math.pow(1 - index / samples.length, 3.8);
      }
    }
  }
  const convolver = ac.createConvolver();
  convolver.buffer = contextRoomReverbImpulse;
  return convolver;
}

function composeContextRoomSound(cue, ac, output, at) {
  if (cue === "interaction") {
    const cents = [0, 2, -2, 1][contextRoomInteractionVariant % 4];
    const pitch = 2 ** (cents / 1200);
    contextRoomInteractionVariant += 1;
    contextRoomSoundTone(ac, output, at, { frequency: 493.88 * pitch, frequencyTo: 392 * pitch, duration: 0.038, gain: 0.045, attack: 0.003, type: "sine", linearAttack: true });
    contextRoomSoundTone(ac, output, at, { frequency: 246.94 * pitch, frequencyTo: 196 * pitch, delay: 0.001, duration: 0.046, gain: 0.017, attack: 0.004, type: "sine", linearAttack: true });
    return true;
  }
  if (cue === "review-complete") {
    contextRoomSoundTone(ac, output, at, { frequency: 220, duration: 0.18, gain: 0.024, attack: 0.008, type: "sine" });
    contextRoomSoundTone(ac, output, at, { frequency: 293.66, delay: 0.055, duration: 0.34, gain: 0.03, attack: 0.028, type: "sine" });
    contextRoomSoundTone(ac, output, at, { frequency: 110, delay: 0.035, duration: 0.3, gain: 0.012, attack: 0.035, type: "sine" });
    return true;
  }
  if (cue === "all-clear") {
    [196, 246.94, 329.63].forEach((frequency, index) => {
      contextRoomSoundTone(ac, output, at, { frequency, delay: index * 0.075, duration: 0.34 - index * 0.025, gain: 0.026 - index * 0.003, attack: 0.012, type: "sine" });
    });
    contextRoomSoundTone(ac, output, at, { frequency: 98, delay: 0.12, duration: 0.48, gain: 0.011, attack: 0.09, type: "sine" });
    return true;
  }
  if (cue === "proposal-accepted") {
    contextRoomSoundWhoosh(ac, output, at, { frequency: 1400, frequencyTo: 420, duration: 0.24, gain: 0.007 });
    contextRoomSoundTone(ac, output, at, { frequency: 164.81, delay: 0.045, duration: 0.34, gain: 0.018, attack: 0.035, type: "sine" });
    contextRoomSoundTone(ac, output, at, { frequency: 246.94, delay: 0.11, duration: 0.42, gain: 0.025, attack: 0.04, type: "sine" });
    contextRoomSoundTone(ac, output, at, { frequency: 329.63, delay: 0.18, duration: 0.46, gain: 0.021, attack: 0.045, type: "sine" });
    return true;
  }
  if (cue === "attention") {
    contextRoomSoundTone(ac, output, at, { frequency: 196, frequencyTo: 164.81, duration: 0.18, gain: 0.025, attack: 0.01, type: "triangle" });
    contextRoomSoundTone(ac, output, at, { frequency: 123.47, delay: 0.08, duration: 0.28, gain: 0.024, attack: 0.018, type: "sine" });
    return true;
  }
  return false;
}

function routeContextRoomSound(cue, ac, sounds) {
  const master = ac.createGain();
  const tone = ac.createBiquadFilter();
  const start = ac.currentTime + 0.012;
  const masterGain = cue === "interaction" ? Math.min(1, sounds.volume * 1.35) : sounds.volume;
  master.gain.setValueAtTime(masterGain, ac.currentTime);
  tone.type = "lowpass";
  tone.frequency.setValueAtTime(cue === "interaction" ? 1600 : 2600, ac.currentTime);
  tone.Q.setValueAtTime(cue === "interaction" ? 0.2 : 0.3, ac.currentTime);
  master.connect(tone);
  if (cue === "interaction") {
    tone.connect(ac.destination);
    return composeContextRoomSound(cue, ac, master, start);
  }
  const dry = ac.createGain();
  const wet = ac.createGain();
  const reverb = contextRoomReverb(ac);
  dry.gain.setValueAtTime(0.94, ac.currentTime);
  wet.gain.setValueAtTime(0.11, ac.currentTime);
  tone.connect(dry);
  dry.connect(ac.destination);
  tone.connect(reverb);
  reverb.connect(wet);
  wet.connect(ac.destination);
  return composeContextRoomSound(cue, ac, master, start);
}
// #endregion

let audio = null;
/** Plays one cue; only after a gesture of the person: a browser refuses it otherwise. */
export function playCue(cue, volume) {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context || !(volume > 0)) return false;
  try { audio ||= new Context({ latencyHint: 'interactive' }); } catch { return false; }
  if (audio.state === 'suspended') void audio.resume().catch(() => {});
  return routeContextRoomSound(cue, audio, { volume: Math.min(1, volume) });
}
