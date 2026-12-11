const ENGINE_LAYERS = [
  { hz: 42, harmonics: [0.54, 0.38, 0.18, 0.11, 0.035, 0.025] },
  { hz: 78, harmonics: [0.43, 0.34, 0.25, 0.17, 0.11, 0.06] },
  { hz: 126, harmonics: [0.35, 0.33, 0.29, 0.21, 0.16, 0.11, 0.07, 0.04] },
];

/** Short PCM loops are synthesized once when the first vehicle starts. */
export function synthesizeEngineLayers(ctx) {
  const length = 16000;
  return ENGINE_LAYERS.map(({ hz, harmonics }, layer) => {
    const buffer = ctx.createBuffer(1, length, length);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const time = i / length * Math.PI * 2;
      const phase = hz * time + 0.13 * Math.sin(3 * time);
      let tone = 0;
      for (let j = 0; j < harmonics.length; j++) tone += harmonics[j] * Math.sin((j + 1) * phase + j * 0.53);
      const throb = 0.83 + 0.1 * Math.sin(time * (7 + 3 * layer)) + 0.07 * Math.cos(time * 5);
      samples[i] = tone * throb * 0.6 + 0.055 * Math.sin(time * Math.floor(hz / 2));
    }
    return { buffer, hz };
  });
}

export function loopVoice(ctx, buffer, destination, type, frequency, resonance = 0.7, initialGain = 0) {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = frequency;
  filter.Q.value = resonance;
  const gain = ctx.createGain();
  gain.gain.value = initialGain;
  source.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  source.onended = () => {
    source.disconnect();
    filter.disconnect();
    gain.disconnect();
  };
  source.start();
  return { source, filter, gain };
}
