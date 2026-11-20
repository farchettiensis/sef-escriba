import { REJECTIONS } from '#services/ffmpeg'
import { UNAVAILABLE } from '#services/audio_preparation'
import { NO_SPEECH } from '#services/transcription'

/*
|--------------------------------------------------------------------------
| Quando "tentar de novo" adianta (C22)
|--------------------------------------------------------------------------
|
| `failure_reason` guarda o texto que a pessoa lê, não um código. A decisão
| sai da fonte do texto: o arquivo que não serve (ffprobe, ffmpeg, original
| sumido ou trocado) e o áudio sem fala dão o mesmo resultado se repetidos.
| A transcrição guardada é reaproveitada, então "sem fala" também não muda.
| O resto (a Groq fora do ar ou recusando, o tempo esgotado, o preparo que
| desistiu) pode dar certo depois. Motivo desconhecido deixa tentar: o
| limite do dia segura.
|
*/

const FINAL = new Set<string>([
  ...Object.values(REJECTIONS),
  ...Object.values(UNAVAILABLE),
  NO_SPEECH,
])

export function retryHelps(reason: string | null): boolean {
  return reason === null || !FINAL.has(reason)
}
