import vine from '@vinejs/vine'

/*
 * O pedido de envio: nome, tamanho e data da reunião. Formato, limite de
 * tamanho e data no futuro são conferidos por `checkUpload`
 * (#services/uploads), que devolve o motivo da recusa para a tela.
 */
export const uploadValidator = vine.create({
  nome: vine.string().trim().minLength(1).maxLength(255),
  tamanho: vine.number({ strict: true }).withoutDecimals(),
  dataReuniao: vine.string().regex(/^\d{4}-\d{2}-\d{2}$/),
})
