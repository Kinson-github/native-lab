/**
 * NativeLab Audio Infrastructure
 * Web Audio API wrapper for high-quality microphone capture and analysis.
 */

export interface AudioSession {
  stream: MediaStream;
  context: AudioContext;
  analyser: AnalyserNode;
  source: MediaStreamAudioSourceNode;
  stop: () => void;
}

export interface AudioFrame {
  timeDomain: Float32Array;
  frequency: Float32Array;
  rms: number;
  pitch: number | null;
}

export async function createAudioSession(): Promise<AudioSession> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      sampleRate: 48000,
      channelCount: 1,
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });

  const context = new AudioContext({ sampleRate: 48000 });
  const source = context.createMediaStreamSource(stream);

  const analyser = context.createAnalyser();
  analyser.fftSize = 4096;
  analyser.smoothingTimeConstant = 0.3;

  source.connect(analyser);

  const stop = () => {
    stream.getTracks().forEach((t) => t.stop());
    source.disconnect();
    context.close();
  };

  return { stream, context, analyser, source, stop };
}

export function captureFrame(analyser: AnalyserNode): AudioFrame {
  const bufferLength = analyser.fftSize;
  const timeDomain = new Float32Array(bufferLength);
  const frequency = new Float32Array(analyser.frequencyBinCount);

  analyser.getFloatTimeDomainData(timeDomain);
  analyser.getFloatFrequencyData(frequency);

  // RMS energy
  let sumSq = 0;
  for (let i = 0; i < timeDomain.length; i++) {
    sumSq += timeDomain[i] * timeDomain[i];
  }
  const rms = Math.sqrt(sumSq / timeDomain.length);

  // Autocorrelation-based pitch detection (YIN-lite)
  const pitch = detectPitch(timeDomain, analyser.context.sampleRate);

  return { timeDomain, frequency, rms, pitch };
}

function detectPitch(buffer: Float32Array, sampleRate: number): number | null {
  const SIZE = buffer.length;
  const MAX_SAMPLES = Math.floor(SIZE / 2);
  const MIN_HZ = 50;
  const MAX_HZ = 600;

  let bestOffset = -1;
  let bestCorrelation = 0;
  let rms = 0;

  for (let i = 0; i < SIZE; i++) rms += buffer[i] * buffer[i];
  rms = Math.sqrt(rms / SIZE);

  if (rms < 0.01) return null;

  for (let offset = Math.floor(sampleRate / MAX_HZ); offset <= Math.floor(sampleRate / MIN_HZ); offset++) {
    let correlation = 0;
    for (let i = 0; i < MAX_SAMPLES; i++) {
      correlation += buffer[i] * buffer[i + offset];
    }
    correlation /= MAX_SAMPLES;
    if (correlation > bestCorrelation) {
      bestCorrelation = correlation;
      bestOffset = offset;
    }
  }

  if (bestOffset === -1 || bestCorrelation < 0.01) return null;
  return sampleRate / bestOffset;
}
