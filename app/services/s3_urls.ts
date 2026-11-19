import string from '@adonisjs/core/helpers/string'
import { PutObjectCommand, type PutObjectCommandInput, type S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

/*
 * O presigner do SDK assina o Content-Length do PUT, mas não o Content-Type:
 * sem `signableHeaders`, um envio com outro tipo passaria (C15). O flydrive
 * não repassa essa opção, então a URL de PUT do S3 sai daqui.
 */
export const s3UrlBuilder = {
  async generateSignedUploadURL(
    _key: string,
    options: PutObjectCommandInput,
    client: S3Client,
    expiresIn: number | string = '30 mins'
  ): Promise<string> {
    if (!options.ContentType || !options.ContentLength) {
      throw new Error('signed upload URL needs ContentType and ContentLength')
    }
    return getSignedUrl(client, new PutObjectCommand(options), {
      expiresIn: string.seconds.parse(expiresIn),
      signableHeaders: new Set(['content-type', 'content-length']),
    })
  },
}
