import { Capacitor, registerPlugin } from '@capacitor/core';

interface VoiceInputPlugin {
  listen(options: { language?: string; prompt?: string }): Promise<{ text: string }>;
}

const NativeVoiceInput = registerPlugin<VoiceInputPlugin>('VoiceInput');

interface BrowserSpeechRecognitionEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechCtor = new () => BrowserSpeechRecognition;

function getWebSpeechConstructor(): SpeechCtor | null {
  const win = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isVoiceInputSupported(): boolean {
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('VoiceInput')) {
    return true;
  }
  return getWebSpeechConstructor() !== null;
}

export async function captureSpanishVoiceText(): Promise<string> {
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('VoiceInput')) {
    const result = await NativeVoiceInput.listen({
      language: 'es-VE',
      prompt: 'Di tu gasto o ingreso (ej. Café $3.50)',
    });
    const text = result.text?.trim();
    if (!text) {
      throw new Error('No se escuchó ningún texto. Intenta hablar más cerca o escríbelo.');
    }
    return text;
  }

  const SpeechRecognitionCtor = getWebSpeechConstructor();
  if (!SpeechRecognitionCtor) {
    throw new Error(
      'El dictado por voz no está disponible en este navegador. Puedes escribirlo arriba.',
    );
  }

  return new Promise<string>((resolve, reject) => {
    const recognition = new SpeechRecognitionCtor();
    recognition.lang = 'es-VE';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    let resolved = false;

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? '';
      resolved = true;
      if (!transcript) {
        reject(new Error('No se entendió el audio. Intenta de nuevo o escríbelo.'));
      } else {
        resolve(transcript);
      }
    };

    recognition.onerror = (event) => {
      resolved = true;
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        reject(new Error('Permiso de micrófono denegado. Actívalo en los ajustes del teléfono.'));
      } else if (event.error === 'no-speech') {
        reject(new Error('No se detectó voz. Toca el micrófono e intenta de nuevo.'));
      } else {
        reject(new Error('No se pudo usar el micrófono ahora. Puedes escribir el gasto.'));
      }
    };

    recognition.onend = () => {
      if (!resolved) {
        reject(new Error('No se detectó voz. Intenta de nuevo o escríbelo.'));
      }
    };

    recognition.start();
  });
}
