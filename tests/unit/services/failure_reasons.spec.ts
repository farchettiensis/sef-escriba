import { test } from '@japa/runner'
import { REJECTIONS } from '#services/ffmpeg'
import { UNAVAILABLE } from '#services/audio_preparation'
import { GROQ_REASONS } from '#services/groq_client'
import { NO_SPEECH } from '#services/transcription'
import { TIMED_OUT } from '#services/sweep'
import { GAVE_UP as TRANSCRIBE_GAVE_UP } from '#jobs/transcribe'
import { GAVE_UP as PREPARE_GAVE_UP } from '#jobs/prepare_audio'
import { retryHelps } from '#services/failure_reasons'

/* C22: "tentar de novo" só aparece quando repetir pode dar outro resultado. */
test.group('motivos de falha', () => {
  test('o arquivo não serve: repetir não adianta', ({ assert }) => {
    for (const reason of [...Object.values(REJECTIONS), ...Object.values(UNAVAILABLE)]) {
      assert.isFalse(retryHelps(reason), reason)
    }
  })

  test('sem fala: a transcrição guardada é reaproveitada, e o resultado seria o mesmo', ({
    assert,
  }) => {
    assert.isFalse(retryHelps(NO_SPEECH))
  })

  test('serviço fora do ar, recusa da Groq, tempo esgotado: repetir pode resolver', ({
    assert,
  }) => {
    const reasons = [...Object.values(GROQ_REASONS), TRANSCRIBE_GAVE_UP, PREPARE_GAVE_UP, TIMED_OUT]
    for (const reason of reasons) assert.isTrue(retryHelps(reason), reason)
  })

  test('motivo desconhecido ou vazio: deixa tentar; o limite do dia segura', ({ assert }) => {
    assert.isTrue(retryHelps('Um motivo de uma versão antiga.'))
    assert.isTrue(retryHelps(null))
  })
})
