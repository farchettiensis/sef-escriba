import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import drive from '@adonisjs/drive/services/main'
import env from '#start/env'
import { AUDIO_FORMATS, convertedKey, type AudioExtension } from '#domain/audio_formats'
import audioStorage, { AudioStorage } from '#services/audio_storage'
import { TEMP_PREFIX, UNAVAILABLE, prepareAudio } from '#services/audio_preparation'
import { REJECTIONS } from '#services/ffmpeg'
import { confirmUpload, startUpload, today } from '#services/uploads'
import PrepareAudio, { GAVE_UP } from '#jobs/prepare_audio'
import { makeAdmin, makeUser } from '#tests/helpers'
import { manageMessage } from '#services/message_management'

/*
 * C15, C16, C18. O preparo de ponta a ponta, com o ffmpeg de verdade sobre um
 * áudio curto gerado aqui. Sem ffmpeg na máquina, os testes que o usam pulam;
 * no CI, ffmpeg ausente é falha.
 */

const HAS_FFMPEG = spawnSync('ffmpeg', ['-version']).status === 0
const NO_FFMPEG = !HAS_FFMPEG && !process.env.CI

const BASE = `http://${env.get('HOST')}:${env.get('PORT')}`

let fixtures: string

function ffmpeg(...args: string[]) {
  const result = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args])
  if (result.status !== 0) throw new Error(`ffmpeg: ${result.stderr}`)
}

async function fixture(name: string) {
  return readFile(join(fixtures, name))
}

/** O fluxo real: pede a URL, envia pela rota local, confirma. */
async function confirmed(bytes: Buffer, extension: AudioExtension = 'wav') {
  const user = await makeUser({ email: 'revisor@example.com', role: 'revisor', googleId: 'g-1' })
  const { message, url } = await startUpload(user, {
    filename: `mensagem.${extension}`,
    size: bytes.length,
    heldOn: today(),
    extension,
  })
  await put(url, bytes, AUDIO_FORMATS[extension])
  if (!(await confirmUpload(user, message))) throw new Error('upload was not confirmed')
  await message.refresh()
  return { message, url }
}

async function put(url: string, body: Buffer, type: string) {
  const response = await fetch(`${BASE}${url}`, {
    method: 'PUT',
    body,
    headers: { 'content-type': type },
  })
  if (response.status !== 200) throw new Error(`PUT ${response.status}`)
}

async function transcribeJobs() {
  const jobs = await db.from('queue_jobs')
  return jobs
    .map((job) => JSON.parse(job.data))
    .filter((data) => data.name === 'transcribe')
    .map((data) => data.payload.messageId)
}

async function leftovers() {
  const names = await readdir(tmpdir())
  return names.filter((name) => name.startsWith(TEMP_PREFIX))
}

test.group('preparo do áudio (C16)', (group) => {
  group.setup(async () => {
    fixtures = await mkdtemp(join(tmpdir(), 'fixtures-preparo-'))
    if (!HAS_FFMPEG) return
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=2',
      '-ac',
      '1',
      join(fixtures, 'a.wav')
    )
    ffmpeg('-i', join(fixtures, 'a.wav'), '-c:a', 'aac', join(fixtures, 'a.m4a'))
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=220:duration=2',
      '-ac',
      '1',
      join(fixtures, 'b.wav')
    )
  })
  group.teardown(async () => {
    await rm(fixtures, { recursive: true, force: true })
    await rm(app.tmpPath('storage'), { recursive: true, force: true })
  })

  test('o CI tem ffmpeg', ({ assert }) => {
    assert.isTrue(HAS_FFMPEG, 'instale o ffmpeg no CI')
  }).skip(!process.env.CI, 'só no CI')

  test('converte para Opus mono 16 kHz, grava a duração e apaga o temporário', async ({
    assert,
  }) => {
    const before = await leftovers()
    const { message } = await confirmed(await fixture('a.m4a'), 'm4a')
    const original = await drive.use().getBytes(message.originalKey)

    assert.equal(await prepareAudio(message.id), 'prepared')

    await message.refresh()
    assert.equal(message.status, 'processando')
    assert.equal(message.convertedKey, convertedKey(message.id))
    assert.closeTo(message.durationMs!, 2000, 100)

    const output = join(fixtures, 'saida.ogg')
    await writeFile(output, await drive.use().getBytes(message.convertedKey!))
    const probed = spawnSync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=format_name:stream=codec_name,channels:stream_tags=:format_tags=',
      '-of',
      'json',
      output,
    ])
    const info = JSON.parse(probed.stdout.toString())
    assert.equal(info.format.format_name, 'ogg')
    assert.deepEqual(info.streams, [{ codec_name: 'opus', channels: 1 }])

    /* O original não muda; o convertido é outro objeto. */
    assert.deepEqual(await drive.use().getBytes(message.originalKey), original)
    assert.deepEqual(await leftovers(), before)

    /* A transcrição entrou na fila junto com o convertido. */
    assert.deepEqual(await transcribeJobs(), [message.id])
  }).skip(NO_FFMPEG, 'sem ffmpeg')

  test('arquivo que não é áudio vira falhou com motivo legível, sem convertido', async ({
    assert,
  }) => {
    const before = await leftovers()
    const { message } = await confirmed(
      Buffer.from('#EXTM3U\n#EXTINF:1,\nfile:/etc/passwd\n'),
      'mp3'
    )

    assert.equal(await prepareAudio(message.id), 'failed')

    await message.refresh()
    assert.equal(message.status, 'falhou')
    assert.equal(message.failureReason, REJECTIONS.notAudio)
    assert.isNull(message.convertedKey)
    assert.isFalse(await drive.use().exists(convertedKey(message.id)))
    assert.deepEqual(await leftovers(), before)
  }).skip(NO_FFMPEG, 'sem ffmpeg')

  test('regravado depois da confirmação, o job recusa (C15)', async ({ assert }) => {
    const first = await fixture('a.wav')
    const second = await fixture('b.wav')
    assert.equal(first.length, second.length)
    const { message, url } = await confirmed(first)

    /* A URL de PUT ainda vale: mesmo tipo, mesmo tamanho, outro conteúdo. */
    await new Promise((resolve) => setTimeout(resolve, 10))
    await put(url, second, AUDIO_FORMATS.wav)

    assert.equal(await prepareAudio(message.id), 'failed')
    await message.refresh()
    assert.equal(message.status, 'falhou')
    assert.equal(message.failureReason, UNAVAILABLE.changed)
    assert.isNull(message.convertedKey)
  }).skip(NO_FFMPEG, 'sem ffmpeg')

  test('original sumido vira falhou', async ({ assert }) => {
    const { message } = await confirmed(Buffer.from('qualquer coisa'))
    await drive.use().delete(message.originalKey)

    assert.equal(await prepareAudio(message.id), 'failed')
    await message.refresh()
    assert.equal(message.status, 'falhou')
    assert.equal(message.failureReason, UNAVAILABLE.missing)
  })

  test('sem ETag guardado não abre o arquivo', async ({ assert }) => {
    const { message } = await confirmed(Buffer.from('qualquer coisa'))
    await db.from('messages').where('id', message.id).update({ original_etag: null })

    assert.equal(await prepareAudio(message.id), 'failed')
    await message.refresh()
    assert.equal(message.failureReason, UNAVAILABLE.unverified)
  })

  test('pega enviada, ou a própria em processando sem convertido; o resto não (C18)', async ({
    assert,
  }) => {
    const { message } = await confirmed(Buffer.from('qualquer coisa'))
    const set = (changes: Record<string, unknown>) =>
      db.from('messages').where('id', message.id).update(changes)

    /* Nova tentativa, ou job recuperado depois de o worker cair: segue e recusa o arquivo. */
    await set({ status: 'processando' })
    assert.equal(await prepareAudio(message.id), 'failed')

    await set({ status: 'processando', converted_key: convertedKey(message.id) })
    assert.equal(await prepareAudio(message.id), 'skipped')
    await set({ status: 'pronta' })
    assert.equal(await prepareAudio(message.id), 'skipped')
    await set({ status: 'enviada', converted_key: null, deleted_at: new Date() })
    assert.equal(await prepareAudio(message.id), 'skipped')
    assert.equal(await prepareAudio('00000000-0000-4000-8000-000000000000'), 'skipped')
  }).skip(NO_FFMPEG, 'sem ffmpeg')

  test('erro passageiro sobe para a fila, e o temporário some do mesmo jeito', async ({
    assert,
  }) => {
    const before = await leftovers()
    const { message } = await confirmed(Buffer.from('qualquer coisa'))
    const flaky = new AudioStorage(() => drive.use())
    flaky.downloadOriginal = async () => {
      throw new Error('S3 fora do ar')
    }

    await assert.rejects(() => prepareAudio(message.id, { storage: flaky }), 'S3 fora do ar')
    await message.refresh()
    assert.equal(message.status, 'processando')
    assert.deepEqual(await leftovers(), before)
  })

  test('exclusão definitiva durante o preparo não recria o convertido (C24)', async ({
    assert,
  }) => {
    const { message } = await confirmed(await fixture('a.wav'))
    const admin = await makeAdmin()
    const late = new AudioStorage(() => drive.use())
    late.downloadOriginal = async (...args) => {
      await audioStorage.downloadOriginal(...args)
      await manageMessage(admin, message.id, 'excluir')
      await manageMessage(admin, message.id, 'excluir_de_vez')
    }
    assert.equal(await prepareAudio(message.id, { storage: late }), 'skipped')
    assert.isFalse(await drive.use().exists(convertedKey(message.id)))
    assert.deepEqual(await transcribeJobs(), [])
  }).skip(NO_FFMPEG, 'sem ffmpeg')

  test('mensagem que saiu de processando durante o job não recebe o convertido (C18)', async ({
    assert,
  }) => {
    const { message } = await confirmed(await fixture('a.wav'))
    const late = new AudioStorage(() => drive.use())
    late.downloadOriginal = async (...args) => {
      await audioStorage.downloadOriginal(...args)
      /* A varredura venceu o job enquanto ele convertia. */
      await db.from('messages').where('id', message.id).update({ status: 'falhou' })
    }

    assert.equal(await prepareAudio(message.id, { storage: late }), 'skipped')
    await message.refresh()
    assert.equal(message.status, 'falhou')
    assert.isNull(message.convertedKey)
    assert.isNull(message.durationMs)
    assert.deepEqual(await transcribeJobs(), [])
  }).skip(NO_FFMPEG, 'sem ffmpeg')
})

test.group('job prepare_audio', (group) => {
  group.teardown(() => rm(app.tmpPath('storage'), { recursive: true, force: true }))

  test('enfileirar de novo a mesma mensagem não cria outro job', async ({ assert }) => {
    const id = '11111111-1111-4111-8111-111111111111'
    await PrepareAudio.enqueue(id)
    await db.transaction((trx) => PrepareAudio.enqueue(id, trx))
    const jobs = await db.from('queue_jobs')
    assert.lengthOf(jobs, 1)
    assert.deepEqual(JSON.parse(jobs[0].data).payload, { messageId: id })
  })

  test('o job da transação desfeita não existe', async ({ assert }) => {
    await db
      .transaction(async (trx) => {
        await PrepareAudio.enqueue('22222222-2222-4222-8222-222222222222', trx)
        throw new Error('desfaz')
      })
      .catch(() => {})
    assert.lengthOf(await db.from('queue_jobs'), 0)
  })

  test('esgotadas as tentativas, a mensagem em processando vira falhou', async ({ assert }) => {
    const { message } = await confirmed(Buffer.from('qualquer coisa'))
    await db.from('messages').where('id', message.id).update({ status: 'processando' })

    const job = new PrepareAudio()
    job.$hydrate({ messageId: message.id }, {} as never)
    await job.failed()

    await message.refresh()
    assert.equal(message.status, 'falhou')
    assert.equal(message.failureReason, GAVE_UP)
  })
})
