/**
 * Generative "cosmic soundscape" (Web Audio): D-Lydian drone pad, filtered cosmic wind and
 * randomly scheduled starlight chimes through a feedback delay. Extracted from ShowcaseHome.
 */
export interface SoundscapeHandle {
  /** Fades out over ~1.2s and closes the AudioContext. */
  stop: () => void;
}

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };

export function startAmbientSoundscape(): SoundscapeHandle | null {
  try {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const AudioContextClass = window.AudioContext || (window as WebkitWindow).webkitAudioContext!;
    const ctx = new AudioContextClass();

    // 1. Master Compression & Soft Limiter
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-24, ctx.currentTime);
    compressor.knee.setValueAtTime(30, ctx.currentTime);
    compressor.ratio.setValueAtTime(12, ctx.currentTime);
    compressor.attack.setValueAtTime(0.003, ctx.currentTime);
    compressor.release.setValueAtTime(0.25, ctx.currentTime);
    compressor.connect(ctx.destination);

    // 2. Master Gain with Smooth Cinematic Fade-In
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 2.0);
    masterGain.connect(compressor);

    // 3. Deep Space Spatial Delay / Reverb Network
    const delay = ctx.createDelay(2.0);
    delay.delayTime.setValueAtTime(0.52, ctx.currentTime);

    const delayFeedback = ctx.createGain();
    delayFeedback.gain.setValueAtTime(0.44, ctx.currentTime);

    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.setValueAtTime(1200, ctx.currentTime);

    delay.connect(delayFilter);
    delayFilter.connect(delayFeedback);
    delayFeedback.connect(delay);
    delayFilter.connect(masterGain);

    // 4. Warm Celestial Drone Pad (D Minor / D Lydian Shimmer)
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(260, ctx.currentTime);
    padFilter.Q.setValueAtTime(2.0, ctx.currentTime);
    padFilter.connect(masterGain);
    padFilter.connect(delay);

    // LFO: Slow cosmic breathing filter modulation (~12s cycle)
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.08, ctx.currentTime);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(160, ctx.currentTime);
    lfo.connect(lfoGain);
    lfoGain.connect(padFilter.frequency);
    lfo.start();

    // 4-voice polyphonic interstellar chord: D2 (73.4Hz), A2 (110Hz), E3 (164.8Hz), A3 (220Hz)
    const chordPitches = [73.42, 110.00, 164.81, 220.00];
    chordPitches.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      osc.detune.setValueAtTime((Math.random() - 0.5) * 8, ctx.currentTime);

      const voiceGain = ctx.createGain();
      voiceGain.gain.setValueAtTime(idx === 0 ? 0.32 : 0.16, ctx.currentTime);

      osc.connect(voiceGain);
      voiceGain.connect(padFilter);
      osc.start();
    });

    // 5. Interstellar Cosmic Wind (Pink-filtered noise shimmer)
    const bufLen = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const noiseOut = noiseBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      noiseOut[i] = (b0 + b1 + b2 + white * 0.05) * 0.08;
    }
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.setValueAtTime(750, ctx.currentTime);
    noiseFilter.Q.setValueAtTime(1.6, ctx.currentTime);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.012, ctx.currentTime);

    noiseSrc.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(masterGain);
    noiseSrc.start();

    // 6. Generative Pulsar / Starlight Crystal Chimes
    const playStarlightChime = () => {
      if (!ctx || ctx.state === 'closed') return;
      const now = ctx.currentTime;
      // Celestial D Lydian pentatonic scale
      const chimeFreqs = [293.66, 369.99, 440.00, 554.37, 587.33, 659.25, 880.00, 987.77, 1108.73];
      const freq = chimeFreqs[Math.floor(Math.random() * chimeFreqs.length)];

      const chimeOsc = ctx.createOscillator();
      chimeOsc.type = 'sine';
      chimeOsc.frequency.setValueAtTime(freq, now);

      const chimeGain = ctx.createGain();
      chimeGain.gain.setValueAtTime(0.0001, now);
      chimeGain.gain.linearRampToValueAtTime(0.028, now + 0.06);
      chimeGain.gain.exponentialRampToValueAtTime(0.0001, now + 4.2);

      chimeOsc.connect(chimeGain);
      chimeGain.connect(masterGain);
      chimeGain.connect(delay); // Drenched in deep space echo

      chimeOsc.start(now);
      chimeOsc.stop(now + 4.5);
    };

    // Schedule periodic celestial chimes every 2.6 - 4.8 seconds
    const triggerChimeLoop = () => {
      playStarlightChime();
      const nextInterval = 2600 + Math.random() * 2200;
      timer = setTimeout(triggerChimeLoop, nextInterval);
    };
    // Initial chime after 1.5s
    timer = setTimeout(triggerChimeLoop, 1500);


    return {
      stop: () => {
        if (timer) clearTimeout(timer);
        timer = null;
        if (ctx.state === 'closed') return;
        const now = ctx.currentTime;
        masterGain.gain.setValueAtTime(masterGain.gain.value, now);
        masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
        setTimeout(() => {
          ctx.close().catch(() => undefined);
        }, 1300);
      },
    };
  } catch (e) {
    console.error('Audio soundscape error', e);
    return null;
  }
}
