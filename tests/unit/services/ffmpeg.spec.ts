import { test } from '@japa/runner'
import {
  AudioRejected,
  MAX_DURATION_MS,
  REJECTIONS,
  convertArgs,
  judgeProbe,
  probeArgs,
} from '#services/ffmpeg'

/* C16: o que o ffprobe precisa dizer para o arquivo seguir, e com que argumentos os dois rodam. */

const probe = (formatName: unknown, duration: unknown, codecTypes: unknown[] = ['audio']) => ({
  format: { format_name: formatName, duration },
  streams: codecTypes.map((codecType) => ({ codec_type: codecType })),
})

function rejection(output: unknown): string {
  try {
    judgeProbe(output)
  } catch (error) {
    if (error instanceof AudioRejected) return error.reason
    throw error
  }
  throw new Error('expected a rejection')
}

test.group('judgeProbe', () => {
  test('formatos da lista seguem, com o demuxer para forçar e a duração', ({ assert }) => {
    assert.deepEqual(judgeProbe(probe('mp3', '61.5')), { demuxer: 'mp3', durationMs: 61500 })
    assert.deepEqual(judgeProbe(probe('mov,mp4,m4a,3gp,3g2,mj2', '2.0')), {
      demuxer: 'mov',
      durationMs: 2000,
    })
    assert.equal(judgeProbe(probe('ogg', '1')).demuxer, 'ogg')
    assert.equal(judgeProbe(probe('wav', '1')).demuxer, 'wav')
    assert.equal(judgeProbe(probe('aac', '1')).demuxer, 'aac')
    /* Um vídeo do celular com áudio segue; só o áudio é convertido. */
    assert.equal(
      judgeProbe(probe('mov,mp4,m4a,3gp,3g2,mj2', '1', ['video', 'audio'])).demuxer,
      'mov'
    )
  })

  test('formato fora da lista, sem áudio ou saída estranha: não é áudio', ({ assert }) => {
    for (const output of [
      probe('hls', '10'),
      probe('matroska,webm', '10'),
      probe('mp3', '10', ['video']),
      probe('mp3', '10', []),
      probe(['mp3'], '10'),
      {},
      null,
      'texto',
    ]) {
      assert.equal(rejection(output), REJECTIONS.notAudio)
    }
  })

  test('duração desconhecida ou acima de 90 minutos', ({ assert }) => {
    assert.equal(rejection(probe('aac', 'N/A')), REJECTIONS.unknownDuration)
    assert.equal(rejection(probe('aac', undefined)), REJECTIONS.unknownDuration)
    assert.equal(rejection(probe('aac', '0')), REJECTIONS.unknownDuration)
    assert.equal(rejection(probe('mp3', String(MAX_DURATION_MS / 1000 + 1))), REJECTIONS.tooLong)
    assert.equal(
      judgeProbe(probe('mp3', String(MAX_DURATION_MS / 1000))).durationMs,
      MAX_DURATION_MS
    )
  })

  test('o convertido tem o próprio limite, um pouco acima, para pegar o original que mentiu', ({
    assert,
  }) => {
    const limit = MAX_DURATION_MS + 500
    assert.equal(judgeProbe(probe('ogg', '5400.02'), limit).durationMs, 5400020)
    assert.throws(() => judgeProbe(probe('ogg', '5401'), limit), REJECTIONS.tooLong)
  })
})

test.group('argumentos', () => {
  test('ffprobe: só arquivo local e só os demuxers da lista', ({ assert }) => {
    const args = probeArgs('/tmp/escriba-x/original')
    assert.equal(args[args.indexOf('-protocol_whitelist') + 1], 'file')
    assert.equal(args[args.indexOf('-format_whitelist') + 1], 'mp3,mov,ogg,wav,aac')
    assert.equal(args.at(-1), 'file:/tmp/escriba-x/original')
  })

  test('ffmpeg: formato forçado, saída Opus mono 16 kHz 24 kbps, tempo e tamanho limitados', ({
    assert,
  }) => {
    const args = convertArgs('/tmp/x/original', '/tmp/x/convertido.ogg', 'mov')
    const pairs = new Map(args.slice(0, -1).map((value, index) => [value, args[index + 1]]))
    assert.equal(pairs.get('-protocol_whitelist'), 'file')
    assert.equal(pairs.get('-format_whitelist'), 'mov')
    assert.equal(pairs.get('-i'), 'file:/tmp/x/original')
    assert.isBelow(args.indexOf('-f'), args.indexOf('-i'))
    assert.equal(args[args.indexOf('-f') + 1], 'mov')
    assert.equal(pairs.get('-c:a'), 'libopus')
    assert.equal(pairs.get('-ac'), '1')
    assert.equal(pairs.get('-ar'), '16000')
    assert.equal(pairs.get('-b:a'), '24k')
    /* Corta 1 s além do limite: o original mais longo que o cabeçalho aparece no convertido. */
    assert.equal(pairs.get('-t'), '5401')
    assert.isDefined(pairs.get('-fs'))
    assert.equal(args.at(-1), 'file:/tmp/x/convertido.ogg')
  })

  test('ffmpeg recusa demuxer fora da lista', ({ assert }) => {
    assert.throws(() => convertArgs('/a', '/b', 'hls'))
    assert.throws(() => convertArgs('/a', '/b', 'concat'))
  })
})
