import vine from '@vinejs/vine'

const revision = vine.number({ strict: true }).withoutDecimals().min(0)

/*
 * O que o editor manda (#23). `revisao` é o `draft_revision` que o editor
 * leu (C19); os trechos são só os que mudaram, por posição. Um trecho vazio
 * chega como `null` (o bodyparser converte "" e só espaços) e é aceito: é
 * assim que o revisor tira um trecho do texto.
 */
export const saveDraftValidator = vine.create({
  revisao: revision,
  trechos: vine
    .array(
      vine.object({
        posicao: vine.number({ strict: true }).withoutDecimals().min(0),
        texto: vine.string().maxLength(20_000).nullable(),
      })
    )
    .minLength(1)
    .maxLength(2_000),
})

export const revisionValidator = vine.create({ revisao: revision })

/* Descartar (#50): sem destino, volta à última versão, como antes. */
export const discardValidator = vine.create({
  revisao: revision,
  destino: vine.enum(['versao', 'transcricao'] as const).optional(),
})

export const approveValidator = vine.create({
  revisao: revision,
  versao: vine.number({ strict: true }).withoutDecimals().min(1),
})
