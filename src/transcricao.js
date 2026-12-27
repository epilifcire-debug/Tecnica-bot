import { config } from './config.js';

const URL_GROQ = 'https://api.groq.com/openai/v1/audio/transcriptions';

// Áudio (em memória) → texto em português. Uma nova tentativa se a primeira falhar por rede ou 5xx.
export async function transcrever(audio, { mimetype = 'audio/ogg', fetchFn = fetch } = {}) {
  if (!config.groqKey) throw new Error('transcricao_sem_chave');
  const ext = /mpeg|mp3/.test(mimetype) ? 'mp3' : /mp4|m4a|aac/.test(mimetype) ? 'm4a' : /wav/.test(mimetype) ? 'wav' : /webm/.test(mimetype) ? 'webm' : 'ogg';
  for (let tentativa = 1; ; tentativa += 1) {
    const form = new FormData();
    form.append('file', new Blob([audio], { type: mimetype.split(';')[0] }), `audio.${ext}`);
    form.append('model', 'whisper-large-v3-turbo');
    form.append('language', 'pt');
    form.append('response_format', 'text');
    try {
      const r = await fetchFn(URL_GROQ, { method: 'POST', headers: { authorization: `Bearer ${config.groqKey}` }, body: form, signal: AbortSignal.timeout(30_000) });
      if (r.ok) return (await r.text()).trim();
      if (r.status < 500 || tentativa >= 2) throw Object.assign(new Error(`transcricao_http_${r.status}`), { definitivo: true });
    } catch (e) {
      if (e.definitivo || tentativa >= 2) throw e;
    }
  }
}
