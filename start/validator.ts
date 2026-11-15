/*
|--------------------------------------------------------------------------
| Validator file
|--------------------------------------------------------------------------
|
| The validator file is used for configuring global transforms for VineJS.
| The transform below converts all VineJS date outputs from JavaScript
| Date objects to Luxon DateTime instances, so that validated dates are
| ready to use with Lucid models and other parts of the app that expect
| Luxon DateTime.
|
*/

import { DateTime } from 'luxon'
import { VineDate } from '@vinejs/vine'

declare module '@vinejs/vine/types' {
  interface VineGlobalTransforms {
    date: DateTime
  }
}

VineDate.transform((value) => DateTime.fromJSDate(value))

/* Mensagens de validação em pt-BR (a interface é só em português). */
import vine, { SimpleMessagesProvider } from '@vinejs/vine'

vine.messagesProvider = new SimpleMessagesProvider(
  {
    required: 'Preencha este campo.',
    string: 'Preencha este campo.',
    minLength: 'Preencha este campo.',
    maxLength: 'Use no máximo {{ max }} caracteres.',
    email: 'Digite um e-mail válido.',
    enum: 'Escolha uma das opções.',
  },
  {}
)
